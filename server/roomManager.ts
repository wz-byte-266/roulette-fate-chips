import { Server } from 'socket.io';
import {
  decideBotBidWithLLM,
  decideBotIntelActionsWithLLM,
  decideBotSpecialChoice,
  decideBotSpecialChoiceWithLLM,
} from './botAI.js';
import { BotConfigStore, normalizeBaseUrl } from './botConfigStore.js';
import { testBotLLMConnection } from './llmClient.js';
import {
  ALL_ROLES,
  createInitialSkills,
  INITIAL_CHIPS,
  MAX_PLAYERS,
  ROLE_METAS,
  SKILL_LABELS,
} from './constants.js';
import {
  advanceToNextRound,
  beginSettlement,
  BidSubmissionOptions,
  createEmptyRoundActions,
  createInitialGameState,
  finishGame,
  resolveSpecialDecision,
  setGuardTarget,
  setStealTarget,
  SpecialDecisionPayload,
  startGame,
  submitBid,
  hasBidSkill,
  usePeekSkill,
  useProbeSkill,
} from './gameEngine.js';
import {
  BotLLMConfig,
  CardDef,
  GameState,
  IntelSecret,
  LogEntry,
  PlayerState,
  PrivateBill,
  PrivateMessage,
  RoomSettings,
  SkillKey,
  ViewMode,
} from './types.js';

interface RoomRuntime {
  state: GameState;
  logs: LogEntry[];
  privateMessages: Map<string, PrivateMessage[]>;
  whisperCooldowns: Map<string, number>;
  intelSecrets: Map<string, IntelSecret>;
  bills: Map<string, PrivateBill[]>;
  phaseTimer: NodeJS.Timeout | null;
  botTimers: NodeJS.Timeout[];
}

export const MAIN_ROOM_CODE = 'MAIN';
export const HOST_PASSWORD = process.env.HOST_PASSWORD || '888888';

export class RoomManager {
  private rooms = new Map<string, RoomRuntime>();
  private botConfigStore = new BotConfigStore();
  private socketToUser = new Map<
    string,
    { roomCode: string; userId: string; mode: ViewMode }
  >();

  constructor(private io: Server) {
    this.getOrCreateMainRoom();
  }

  private getOrCreateMainRoom(): RoomRuntime {
    let room = this.rooms.get(MAIN_ROOM_CODE);
    if (!room) {
      const state = createInitialGameState(MAIN_ROOM_CODE, '');
      state.settings.hostPlays = false;
      room = {
        state,
        logs: [],
        privateMessages: new Map(),
        whisperCooldowns: new Map(),
        intelSecrets: new Map(),
        bills: new Map(),
        phaseTimer: null,
        botTimers: [],
      };
      this.addLog(room, 'system', `🎰 《轮盘·命运筹码》主大厅已开启，等待玩家与主持人入场。`);
      this.rooms.set(MAIN_ROOM_CODE, room);
    }
    return room;
  }

  private clearTimers(room: RoomRuntime) {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    for (const t of room.botTimers) {
      clearTimeout(t);
    }
    room.botTimers = [];
  }

  private addLog(room: RoomRuntime, type: LogEntry['type'], text: string) {
    room.logs.push({
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      round: room.state.round,
      type,
      text,
    });
    if (room.logs.length > 200) {
      room.logs = room.logs.slice(-200);
    }
  }

  private reconnectPlayer(
    room: RoomRuntime,
    roomCode: string,
    socketId: string,
    player: PlayerState
  ): { roomCode: string; userId: string; mode: ViewMode } {
    if (player.socketId && player.socketId !== socketId) {
      this.socketToUser.delete(player.socketId);
    }
    player.socketId = socketId;
    player.connected = true;
    const actualMode: ViewMode =
      player.id === room.state.hostId && !room.state.settings.hostPlays
        ? 'host'
        : 'player';
    this.socketToUser.set(socketId, {
      roomCode,
      userId: player.id,
      mode: actualMode,
    });
    this.broadcastRoomState(roomCode);
    return { roomCode, userId: player.id, mode: actualMode };
  }

  private reconnectSpectator(
    roomCode: string,
    socketId: string,
    spec: { id: string; socketId: string | null; nickname: string; connected: boolean }
  ): { roomCode: string; userId: string; mode: ViewMode } {
    if (spec.socketId && spec.socketId !== socketId) {
      this.socketToUser.delete(spec.socketId);
    }
    spec.socketId = socketId;
    spec.connected = true;
    this.socketToUser.set(socketId, {
      roomCode,
      userId: spec.id,
      mode: 'spectator',
    });
    this.broadcastRoomState(roomCode);
    return { roomCode, userId: spec.id, mode: 'spectator' };
  }

  public joinMainRoom(
    socketId: string,
    nickname: string,
    mode: ViewMode,
    hostPassword?: string,
    existingUserId?: string
  ): { roomCode: string; userId: string; mode: ViewMode } {
    const roomCode = MAIN_ROOM_CODE;
    const room = this.getOrCreateMainRoom();
    const cleanName = nickname.trim() || '匿名玩家';

    // Reconnect check by existingUserId
    if (existingUserId) {
      const existingPlayer = room.state.players.find((p) => p.id === existingUserId);
      if (existingPlayer) {
        return this.reconnectPlayer(room, roomCode, socketId, existingPlayer);
      }
      if (existingUserId === room.state.hostId && !room.state.settings.hostPlays) {
        this.socketToUser.set(socketId, {
          roomCode,
          userId: existingUserId,
          mode: 'host',
        });
        this.broadcastRoomState(roomCode);
        return { roomCode, userId: existingUserId, mode: 'host' };
      }
      const existingSpec = room.state.spectators.find((s) => s.id === existingUserId);
      if (existingSpec) {
        return this.reconnectSpectator(roomCode, socketId, existingSpec);
      }
    }

    const userId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (mode === 'host') {
      if ((hostPassword ?? '').trim() !== HOST_PASSWORD) {
        throw new Error('主持人密码错误，请核对后重试');
      }
      // Clear previous host flag on players if handing over host
      for (const p of room.state.players) {
        p.isHost = false;
      }
      room.state.hostId = userId;
      if (room.state.phase === 'lobby') {
        room.state.settings.hostPlays = false;
      }
      this.socketToUser.set(socketId, { roomCode, userId, mode: 'host' });
      this.addLog(room, 'system', `👑 主持人 ${cleanName} 已验证密码并进入控制台`);
      this.broadcastRoomState(roomCode);
      return { roomCode, userId, mode: 'host' };
    }

    if (mode === 'spectator') {
      const sameNameSpec = room.state.spectators.find((s) => s.nickname === cleanName);
      if (sameNameSpec) {
        if (!sameNameSpec.connected) {
          return this.reconnectSpectator(roomCode, socketId, sameNameSpec);
        }
        throw new Error('该昵称已在观战席在线，请更换昵称');
      }
      room.state.spectators.push({
        id: userId,
        socketId,
        nickname: cleanName,
        connected: true,
      });
      this.socketToUser.set(socketId, { roomCode, userId, mode: 'spectator' });
      this.addLog(room, 'system', `👁️ ${cleanName} 进入了观战席`);
      this.broadcastRoomState(roomCode);
      return { roomCode, userId, mode: 'spectator' };
    }

    // Joining as player: check if same nickname already exists (disconnected -> reconnect, online -> reject)
    const sameNamePlayer = room.state.players.find(
      (p) => !p.isBot && p.nickname === cleanName
    );
    if (sameNamePlayer) {
      if (!sameNamePlayer.connected) {
        return this.reconnectPlayer(room, roomCode, socketId, sameNamePlayer);
      }
      throw new Error('该昵称已在线，请勿重复登录或更换其他昵称');
    }

    if (room.state.phase !== 'lobby') {
      throw new Error('游戏已经开始，请以观战模式加入');
    }
    if (room.state.players.length >= MAX_PLAYERS) {
      throw new Error('牌桌人数已满（7/7），请以观战模式加入');
    }

    const nextSeat = this.findNextAvailableSeat(room.state.players);
    room.state.players.push(
      this.makeHumanPlayer(userId, socketId, cleanName, nextSeat, false)
    );
    this.socketToUser.set(socketId, { roomCode, userId, mode: 'player' });
    this.addLog(room, 'system', `🪑 ${nextSeat}号(${cleanName}) 加入了牌桌`);
    this.broadcastRoomState(roomCode);
    return { roomCode, userId, mode: 'player' };
  }

  private findNextAvailableSeat(players: PlayerState[]): number {
    const used = new Set(players.map((p) => p.seat));
    for (let s = 1; s <= MAX_PLAYERS; s++) {
      if (!used.has(s)) return s;
    }
    return players.length + 1;
  }

  private makeHumanPlayer(
    id: string,
    socketId: string | null,
    nickname: string,
    seat: number,
    isHost: boolean
  ): PlayerState {
    return {
      id,
      socketId,
      nickname,
      seat,
      isBot: false,
      isHost,
      connected: true,
      role: null,
      chips: INITIAL_CHIPS,
      alive: true,
      eliminatedRound: null,
      skills: createInitialSkills(),
      marks: 0,
      lastStealTargetId: null,
      lastGuardTargetId: null,
    };
  }

  public handleDisconnect(socketId: string) {
    const info = this.socketToUser.get(socketId);
    if (!info) return;
    this.socketToUser.delete(socketId);
    const room = this.rooms.get(info.roomCode);
    if (!room) return;

    const p = room.state.players.find((pl) => pl.id === info.userId);
    if (p && p.socketId === socketId) {
      p.connected = false;
      p.socketId = null;
    }
    const spec = room.state.spectators.find((s) => s.id === info.userId);
    if (spec && spec.socketId === socketId) {
      spec.connected = false;
      spec.socketId = null;
    }
    this.broadcastRoomState(info.roomCode);
  }

  public getUserContext(socketId: string) {
    const info = this.socketToUser.get(socketId);
    if (!info) throw new Error('未加入任何房间');
    const room = this.rooms.get(info.roomCode);
    if (!room) throw new Error('房间已关闭');
    return { ...info, room };
  }

  // ==================== 房主功能 ====================

  public updateSettings(
    socketId: string,
    patch: Partial<RoomSettings>,
    _hostNickname?: string
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可修改设置');

    if (patch.hostPlays === true) {
      throw new Error('主持人不可参与游戏，仅支持上帝视角主持');
    }

    room.state.settings = {
      ...room.state.settings,
      ...patch,
      hostPlays: false,
    };
    this.broadcastRoomState(roomCode);
  }

  public fillBots(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可填充 AI 机器人');
    if (room.state.phase !== 'lobby') throw new Error('游戏已开始');

    const botNames = ['暗夜幽灵', '黄金赌徒', '命运之眼', '铁面判官', '幻影窃贼', '逆袭者', '冷血保安'];
    let added = 0;
    while (room.state.players.length < MAX_PLAYERS) {
      const seat = this.findNextAvailableSeat(room.state.players);
      const botId = `bot_${Date.now()}_${seat}_${Math.random().toString(36).slice(2, 5)}`;
      const name = `🤖 ${botNames[(seat - 1) % botNames.length]}`;
      room.state.players.push({
        ...this.makeHumanPlayer(botId, null, name, seat, false),
        isBot: true,
        connected: true,
      });
      added++;
    }
    room.state.players.sort((a, b) => a.seat - b.seat);
    if (added > 0) {
      this.addLog(room, 'system', `🤖 房主一键填充了 ${added} 名 AI 机器人，当前已满 7 人！`);
    }
    this.broadcastRoomState(roomCode);
  }

  public removeBots(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可操作');
    if (room.state.phase !== 'lobby') throw new Error('游戏已开始');
    room.state.players = room.state.players.filter((p) => !p.isBot);
    this.addLog(room, 'system', `🧹 房主清空了所有 AI 机器人`);
    this.broadcastRoomState(roomCode);
  }

  public updateBotConfig(
    socketId: string,
    botId: string,
    patch: Partial<BotLLMConfig>
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可配置 AI 机器人');
    const bot = room.state.players.find((p) => p.id === botId && p.isBot);
    if (!bot) throw new Error('未找到对应的 AI 机器人');
    this.botConfigStore.updateConfig(bot.id, bot.seat, patch);
    this.broadcastRoomState(roomCode);
  }

  public updateGlobalBotPrompt(socketId: string, prompt: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可配置 AI 身份说明');
    this.botConfigStore.setGlobalIdentityPrompt(prompt);
    this.broadcastRoomState(roomCode);
  }

  public async testBotConfig(
    socketId: string,
    botId: string,
    overridePatch?: Partial<BotLLMConfig>
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可测试 AI 机器人');
    const bot = room.state.players.find((p) => p.id === botId && p.isBot);
    if (!bot) throw new Error('未找到对应的 AI 机器人');

    const base = this.botConfigStore.getConfig(bot.id, bot.seat);
    const candidate: BotLLMConfig = {
      enabled: overridePatch?.enabled ?? base.enabled,
      baseUrl: overridePatch?.baseUrl
        ? normalizeBaseUrl(overridePatch.baseUrl)
        : base.baseUrl,
      apiKey:
        overridePatch?.apiKey !== undefined
          ? overridePatch.apiKey.trim()
          : base.apiKey,
      model: overridePatch?.model?.trim() || base.model,
      persona:
        overridePatch?.persona !== undefined
          ? overridePatch.persona.trim()
          : base.persona,
      temperature:
        typeof overridePatch?.temperature === 'number'
          ? overridePatch.temperature
          : base.temperature,
    };

    try {
      const res = await testBotLLMConnection(candidate);
      this.botConfigStore.recordTelemetry(bot.id, null, res.latencyMs);
      this.broadcastRoomState(roomCode);
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接失败';
      this.botConfigStore.recordTelemetry(bot.id, msg, null);
      this.broadcastRoomState(roomCode);
      throw err;
    }
  }

  public hostRemoveUser(socketId: string, targetId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可管理用户');
    if (targetId === room.state.hostId) throw new Error('无法移除房主自己');

    const playerIdx = room.state.players.findIndex((p) => p.id === targetId);
    if (playerIdx !== -1) {
      if (room.state.phase !== 'lobby' && room.state.phase !== 'finished') {
        throw new Error('游戏进行中不可移除参战玩家，请先重置回大厅或等待本局结束');
      }
      const [removed] = room.state.players.splice(playerIdx, 1);
      if (removed.socketId) {
        this.socketToUser.delete(removed.socketId);
        this.io.to(removed.socketId).emit('room:kicked', {
          reason: '你已被房主移出房间',
        });
      }
      this.addLog(
        room,
        'host_audit',
        `🚪 房主移除了玩家 ${removed.seat}号(${removed.nickname})`
      );
      this.broadcastRoomState(roomCode);
      return;
    }

    const specIdx = room.state.spectators.findIndex((s) => s.id === targetId);
    if (specIdx !== -1) {
      const [removed] = room.state.spectators.splice(specIdx, 1);
      if (removed.socketId) {
        this.socketToUser.delete(removed.socketId);
        this.io.to(removed.socketId).emit('room:kicked', {
          reason: '你已被房主移出房间',
        });
      }
      this.addLog(room, 'host_audit', `🚪 房主移除了观战者 ${removed.nickname}`);
      this.broadcastRoomState(roomCode);
      return;
    }

    throw new Error('未找到目标用户');
  }

  public hostSwitchUserRole(
    socketId: string,
    targetId: string,
    targetMode: 'player' | 'spectator'
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可切换用户身份');
    if (room.state.phase !== 'lobby') {
      throw new Error('仅在大厅准备阶段可切换玩家/观众身份');
    }
    if (targetId === room.state.hostId) {
      throw new Error('无法切换房主自己的身份');
    }

    if (targetMode === 'spectator') {
      const playerIdx = room.state.players.findIndex((p) => p.id === targetId);
      if (playerIdx === -1) throw new Error('未找到该参战玩家');
      const player = room.state.players[playerIdx];
      if (player.isBot) throw new Error('AI 机器人无法转为观战席');

      room.state.players.splice(playerIdx, 1);
      room.state.spectators.push({
        id: player.id,
        socketId: player.socketId,
        nickname: player.nickname,
        connected: player.connected,
      });

      if (player.socketId && this.socketToUser.has(player.socketId)) {
        this.socketToUser.set(player.socketId, {
          roomCode,
          userId: player.id,
          mode: 'spectator',
        });
      }

      this.addLog(room, 'host_audit', `🔄 房主将玩家 ${player.nickname} 切换为观战席`);
      this.broadcastRoomState(roomCode);
      return;
    }

    const specIdx = room.state.spectators.findIndex((s) => s.id === targetId);
    if (specIdx === -1) throw new Error('未找到该观战者');
    if (room.state.players.length >= MAX_PLAYERS) {
      throw new Error('牌桌人数已满（7/7），请先移出玩家或清空机器人');
    }

    const [spec] = room.state.spectators.splice(specIdx, 1);
    const nextSeat = this.findNextAvailableSeat(room.state.players);
    room.state.players.push({
      ...this.makeHumanPlayer(spec.id, spec.socketId, spec.nickname, nextSeat, false),
      connected: spec.connected,
    });
    room.state.players.sort((a, b) => a.seat - b.seat);

    if (spec.socketId && this.socketToUser.has(spec.socketId)) {
      this.socketToUser.set(spec.socketId, {
        roomCode,
        userId: spec.id,
        mode: 'player',
      });
    }

    this.addLog(
      room,
      'host_audit',
      `🔄 房主将观战者 ${spec.nickname} 切换为 ${nextSeat}号 参战玩家`
    );
    this.broadcastRoomState(roomCode);
  }

  public hostStartGame(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可开始游戏');
    const out = startGame(room.state);
    room.state = out.state;
    room.logs = [...out.logs];
    room.privateMessages.clear();
    room.whisperCooldowns.clear();
    room.intelSecrets.clear();
    room.bills.clear();
    this.schedulePhaseLifecycle(roomCode);
    this.broadcastRoomState(roomCode);
  }

  public hostTogglePause(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可控制倒计时');
    if (room.state.phase === 'lobby' || room.state.phase === 'finished') return;

    if (!room.state.paused) {
      const rem = room.state.phaseEndsAt
        ? Math.max(1, Math.ceil((room.state.phaseEndsAt - Date.now()) / 1000))
        : 10;
      this.clearTimers(room);
      room.state.paused = true;
      room.state.remainingSecondsWhenPaused = rem;
      room.state.phaseEndsAt = null;
      this.addLog(room, 'host_audit', `⏸️ 房主暂停了倒计时（剩余 ${rem} 秒）`);
    } else {
      const rem = room.state.remainingSecondsWhenPaused ?? 15;
      room.state.paused = false;
      room.state.phaseEndsAt = Date.now() + rem * 1000;
      room.state.remainingSecondsWhenPaused = null;
      this.addLog(room, 'host_audit', `▶️ 房主恢复了倒计时（剩余 ${rem} 秒）`);
      this.scheduleTimerOnly(roomCode, rem * 1000);
    }
    this.broadcastRoomState(roomCode);
  }

  public hostExtendTime(socketId: string, seconds = 30) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可延长时间');
    if (room.state.phase === 'lobby' || room.state.phase === 'finished') return;

    if (room.state.paused) {
      room.state.remainingSecondsWhenPaused =
        (room.state.remainingSecondsWhenPaused ?? 0) + seconds;
    } else if (room.state.phaseEndsAt) {
      const newEnd = room.state.phaseEndsAt + seconds * 1000;
      room.state.phaseEndsAt = newEnd;
      if (room.phaseTimer) clearTimeout(room.phaseTimer);
      this.scheduleTimerOnly(roomCode, Math.max(500, newEnd - Date.now()));
    }
    this.addLog(room, 'host_audit', `⏱️ 房主延长了当前阶段 ${seconds} 秒`);
    this.broadcastRoomState(roomCode);
  }

  public hostEndPhaseEarly(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可推进阶段');
    this.addLog(room, 'host_audit', `⏩ 主持人手动推进了当前阶段`);
    this.advancePhaseOnTimeout(roomCode);
  }

  public hostForceNextRound(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可强制推进下一轮');
    if (room.state.phase === 'lobby' || room.state.phase === 'finished') return;

    this.clearTimers(room);
    if (room.state.currentCard && !room.state.discardedCards.some((c) => c.id === room.state.currentCard!.id)) {
      room.state.discardedCards.push(room.state.currentCard);
    }
    this.addLog(room, 'host_audit', `⏭️ 房主强制推进至下一轮`);
    const out = advanceToNextRound(room.state);
    room.state = out.state;
    room.logs.push(...out.logs);
    room.intelSecrets.clear();
    this.schedulePhaseLifecycle(roomCode);
    this.broadcastRoomState(roomCode);
  }

  public hostAdjustPlayer(
    socketId: string,
    targetId: string,
    chipDelta: number,
    skillKey?: SkillKey,
    skillDelta?: number
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可微调玩家数据');
    const target = room.state.players.find((p) => p.id === targetId);
    if (!target) throw new Error('目标玩家不存在');

    const parts: string[] = [];
    if (chipDelta !== 0 && Number.isFinite(chipDelta)) {
      const oldChips = target.chips;
      target.chips = Math.max(0, target.chips + Math.floor(chipDelta));
      if (target.chips > 0 && !target.alive) {
        target.alive = true;
        target.eliminatedRound = null;
      } else if (target.chips <= 0 && target.alive) {
        target.alive = false;
        target.eliminatedRound = room.state.round;
      }
      parts.push(`筹码 ${oldChips}→${target.chips}`);
    }
    if (skillKey && skillDelta && Number.isFinite(skillDelta)) {
      const oldUses = target.skills[skillKey];
      target.skills[skillKey] = Math.max(0, oldUses + Math.floor(skillDelta));
      parts.push(`技能【${SKILL_LABELS[skillKey]}】${oldUses}→${target.skills[skillKey]}`);
    }
    if (parts.length > 0) {
      this.addLog(
        room,
        'host_audit',
        `🛠️ [房主微调] 对 ${target.seat}号(${target.nickname}) 调整：${parts.join('，')}`
      );
      this.broadcastRoomState(roomCode);
    }
  }

  public hostEndGame(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可直接结束游戏');
    if (room.state.phase === 'lobby' || room.state.phase === 'finished') {
      throw new Error('当前不在进行中的对局');
    }

    this.clearTimers(room);
    this.addLog(room, 'host_audit', `🏁 主持人直接结束了本局游戏，进入复盘模式！`);
    const out = finishGame(room.state, []);
    room.state = out.state;
    room.logs.push(...out.logs);
    this.broadcastRoomState(roomCode);
  }

  public hostResetToLobby(socketId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    if (room.state.hostId !== userId) throw new Error('仅房主可重置回大厅');

    this.clearTimers(room);
    room.state = {
      ...room.state,
      phase: 'lobby',
      round: 0,
      paused: false,
      phaseEndsAt: null,
      remainingSecondsWhenPaused: null,
      deck: [],
      currentCard: null,
      discardedCards: [],
      roundActions: createEmptyRoundActions(),
      pendingDecision: null,
      winnerIds: [],
      lastRoundSummary: null,
      players: room.state.players.map((p) => ({
        ...p,
        role: null,
        chips: INITIAL_CHIPS,
        alive: true,
        eliminatedRound: null,
        skills: createInitialSkills(),
        extraSkillUses: 0,
        marks: 0,
        lastStealTargetId: null,
        lastGuardTargetId: null,
      })),
    };
    room.logs = [];
    room.privateMessages.clear();
    room.whisperCooldowns.clear();
    room.intelSecrets.clear();
    room.bills.clear();
    this.addLog(room, 'system', `🔄 主持人已重置大厅，准备开启新一局游戏！`);
    this.broadcastRoomState(roomCode);
  }

  // ==================== 玩家操作 ====================

  public playerPeek(socketId: string): CardDef {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    const res = usePeekSkill(room.state, userId);
    room.state = res.state;
    const prev = room.intelSecrets.get(userId) ?? {
      round: room.state.round,
      probedPlayers: [],
    };
    prev.peekedCard = res.card;
    room.intelSecrets.set(userId, prev);
    this.broadcastRoomState(roomCode);
    return res.card;
  }

  public playerProbe(socketId: string, targetId: string) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    const res = useProbeSkill(room.state, userId, targetId);
    room.state = res.state;
    const prev = room.intelSecrets.get(userId) ?? {
      round: room.state.round,
      probedPlayers: [],
    };
    prev.probedPlayers.push({
      playerId: res.target.id,
      nickname: res.target.nickname,
      seat: res.target.seat,
      chips: res.target.chips,
    });
    room.intelSecrets.set(userId, prev);
    this.broadcastRoomState(roomCode);
    return res.target;
  }

  public playerSetSteal(socketId: string, targetId: string | null) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    room.state = setStealTarget(room.state, userId, targetId);
    this.broadcastRoomState(roomCode);
  }

  public playerSetGuard(socketId: string, targetId: string | null) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    room.state = setGuardTarget(room.state, userId, targetId);
    this.broadcastRoomState(roomCode);
  }

  public playerSubmitBid(
    socketId: string,
    amount: number,
    options: BidSubmissionOptions
  ) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    const res = submitBid(room.state, userId, amount, options);
    room.state = res.state;
    this.broadcastRoomState(roomCode);
  }

  public playerResolveSpecial(socketId: string, payload: SpecialDecisionPayload) {
    const { room, userId, roomCode } = this.getUserContext(socketId);
    this.clearTimers(room);
    const out = resolveSpecialDecision(room.state, userId, payload);
    this.applyEngineOutput(roomCode, out);
  }

  // ==================== 聊天与密谈 ====================

  public sendPublicChat(socketId: string, text: string) {
    const { room, userId, mode, roomCode } = this.getUserContext(socketId);
    const clean = text.trim().slice(0, 300);
    if (!clean) return;

    let senderLabel = '系统';
    if (mode === 'host') {
      senderLabel = '👑 房主';
    } else if (mode === 'spectator') {
      const s = room.state.spectators.find((sp) => sp.id === userId);
      senderLabel = `👁️ ${s?.nickname ?? '观战'}`;
    } else {
      const p = room.state.players.find((pl) => pl.id === userId);
      senderLabel = p ? `${p.seat}号(${p.nickname})` : '玩家';
    }

    this.addLog(room, 'public', `${senderLabel}：${clean}`);
    this.broadcastRoomState(roomCode);
  }

  public sendPrivateMessage(socketId: string, targetId: string, text: string) {
    const { room, userId, mode, roomCode } = this.getUserContext(socketId);
    if (mode !== 'player') throw new Error('仅参战玩家之间可发起 1v1 私聊');
    if (
      room.state.phase === 'bidding' &&
      room.state.settings.lockPrivateChatInBidding
    ) {
      throw new Error('静默出价阶段已锁定 1v1 私聊');
    }

    const fromPlayer = room.state.players.find((p) => p.id === userId);
    const toPlayer = room.state.players.find((p) => p.id === targetId);
    if (!fromPlayer || !toPlayer || fromPlayer.id === toPlayer.id) {
      throw new Error('私聊目标无效');
    }

    const clean = text.trim().slice(0, 300);
    if (!clean) return;

    const msg: PrivateMessage = {
      id: `pm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fromId: fromPlayer.id,
      fromName: fromPlayer.nickname,
      fromSeat: fromPlayer.seat,
      toId: toPlayer.id,
      toName: toPlayer.nickname,
      toSeat: toPlayer.seat,
      text: clean,
      timestamp: Date.now(),
    };

    const convKey = [fromPlayer.id, toPlayer.id].sort().join('|');
    const list = room.privateMessages.get(convKey) ?? [];
    list.push(msg);
    if (list.length > 100) list.shift();
    room.privateMessages.set(convKey, list);

    // 60 秒内同一对玩家只触发一次公屏密谈播报
    const now = Date.now();
    const lastNotice = room.whisperCooldowns.get(convKey) ?? 0;
    if (now - lastNotice >= 60_000) {
      room.whisperCooldowns.set(convKey, now);
      this.addLog(
        room,
        'whisper_notice',
        `[密谈] ${fromPlayer.seat}号(${fromPlayer.nickname}) 正在向 ${toPlayer.seat}号(${toPlayer.nickname}) 悄悄传话...`
      );
    }

    // 仅向双方及上帝视角（若开启）推送更新，严禁泄漏私聊内容给其他客户端
    this.broadcastRoomState(roomCode);
  }

  // ==================== 阶段流转与计时器 ====================

  private schedulePhaseLifecycle(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this.clearTimers(room);

    const { phase } = room.state;
    if (phase === 'lobby' || phase === 'finished') return;

    if (phase === 'bidding') {
      this.runBotRoundActions(roomCode);
    } else if (phase === 'special_choice' && room.state.pendingDecision) {
      const targetPlayer = room.state.players.find(
        (p) => p.id === room.state.pendingDecision!.playerId
      );
      if (targetPlayer?.isBot) {
        const expectedRound = room.state.round;
        const expectedType = room.state.pendingDecision.type;
        const t = setTimeout(async () => {
          const r = this.rooms.get(roomCode);
          if (
            !r ||
            r.state.phase !== 'special_choice' ||
            !r.state.pendingDecision ||
            r.state.round !== expectedRound ||
            r.state.pendingDecision.playerId !== targetPlayer.id ||
            r.state.pendingDecision.type !== expectedType
          ) {
            return;
          }
          const cfg = this.botConfigStore.getConfig(targetPlayer.id, targetPlayer.seat);
          const { decision, telemetry } = await decideBotSpecialChoiceWithLLM(
            r.state,
            targetPlayer,
            r.state.pendingDecision,
            cfg,
            r.logs,
            this.botConfigStore.getGlobalIdentityPrompt()
          );
          if (telemetry.usedLLM || telemetry.error) {
            this.botConfigStore.recordTelemetry(
              targetPlayer.id,
              telemetry.error,
              telemetry.latencyMs
            );
          }

          const r2 = this.rooms.get(roomCode);
          if (
            !r2 ||
            r2.state.phase !== 'special_choice' ||
            !r2.state.pendingDecision ||
            r2.state.round !== expectedRound ||
            r2.state.pendingDecision.playerId !== targetPlayer.id ||
            r2.state.pendingDecision.type !== expectedType
          ) {
            return;
          }
          const out = resolveSpecialDecision(r2.state, targetPlayer.id, decision);
          this.applyEngineOutput(roomCode, out);
        }, 900);
        room.botTimers.push(t);
      }
    }
  }

  private scheduleTimerOnly(_roomCode: string, _ms: number) {
    // 已取消时间限制，由主持人手动推进
  }

  private advancePhaseOnTimeout(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this.clearTimers(room);

    const { phase } = room.state;
    if (phase === 'bidding') {
      this.enterSettlementPhase(roomCode);
    } else if (phase === 'special_choice' && room.state.pendingDecision) {
      // 主持人跳过时自动做默认决策
      const pending = room.state.pendingDecision;
      const p = room.state.players.find((pl) => pl.id === pending.playerId);
      const fallback = p
        ? decideBotSpecialChoice(room.state, p, pending)
        : {};
      const out = resolveSpecialDecision(room.state, pending.playerId, fallback);
      this.applyEngineOutput(roomCode, out);
    } else if (phase === 'settlement') {
      const out = advanceToNextRound(room.state);
      room.state = out.state;
      room.logs.push(...out.logs);
      room.intelSecrets.clear();
      this.schedulePhaseLifecycle(roomCode);
      this.broadcastRoomState(roomCode);
    }
  }

  private enterSettlementPhase(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this.clearTimers(room);
    const out = beginSettlement(room.state);
    this.applyEngineOutput(roomCode, out);
  }

  private applyEngineOutput(
    roomCode: string,
    out: ReturnType<typeof beginSettlement>
  ) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    room.state = out.state;
    room.logs.push(...out.logs);
    for (const [pid, bill] of Object.entries(out.bills)) {
      if (bill.lines.length > 0) {
        const hist = room.bills.get(pid) ?? [];
        hist.push(bill);
        room.bills.set(pid, hist);
      }
    }
    this.schedulePhaseLifecycle(roomCode);
    this.broadcastRoomState(roomCode);
  }

  private runBotRoundActions(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const expectedRound = room.state.round;
    const bots = room.state.players.filter((p) => p.isBot && p.alive);
    bots.forEach((bot, idx) => {
      const t = setTimeout(async () => {
        const r = this.rooms.get(roomCode);
        if (!r || r.state.phase !== 'bidding' || r.state.round !== expectedRound) return;
        const freshBot = r.state.players.find((p) => p.id === bot.id);
        if (!freshBot || !freshBot.alive) return;

        const cfg = this.botConfigStore.getConfig(freshBot.id, freshBot.seat);
        const globalPrompt = this.botConfigStore.getGlobalIdentityPrompt();
        const intelRes = await decideBotIntelActionsWithLLM(
          r.state,
          freshBot,
          cfg,
          r.logs,
          globalPrompt
        );

        const rAfterIntel = this.rooms.get(roomCode);
        if (
          !rAfterIntel ||
          rAfterIntel.state.phase !== 'bidding' ||
          rAfterIntel.state.round !== expectedRound
        ) {
          return;
        }

        const dec = intelRes.decision;
        try {
          if (dec.shouldPeek) {
            const peekOut = usePeekSkill(rAfterIntel.state, freshBot.id);
            rAfterIntel.state = peekOut.state;
            const prev = rAfterIntel.intelSecrets.get(freshBot.id) ?? {
              round: rAfterIntel.state.round,
              probedPlayers: [],
            };
            prev.peekedCard = peekOut.card;
            rAfterIntel.intelSecrets.set(freshBot.id, prev);
          }
          if (dec.probeTargetId) {
            const probeOut = useProbeSkill(
              rAfterIntel.state,
              freshBot.id,
              dec.probeTargetId
            );
            rAfterIntel.state = probeOut.state;
            const prev = rAfterIntel.intelSecrets.get(freshBot.id) ?? {
              round: rAfterIntel.state.round,
              probedPlayers: [],
            };
            prev.probedPlayers.push({
              playerId: probeOut.target.id,
              nickname: probeOut.target.nickname,
              seat: probeOut.target.seat,
              chips: probeOut.target.chips,
            });
            rAfterIntel.intelSecrets.set(freshBot.id, prev);
          }
          if (dec.stealTargetId) {
            rAfterIntel.state = setStealTarget(
              rAfterIntel.state,
              freshBot.id,
              dec.stealTargetId
            );
          }
          if (dec.guardTargetId) {
            rAfterIntel.state = setGuardTarget(
              rAfterIntel.state,
              freshBot.id,
              dec.guardTargetId
            );
          }
        } catch {
          // ignore invalid bot edge cases
        }

        const latestBot = rAfterIntel.state.players.find((p) => p.id === bot.id);
        if (!latestBot || !latestBot.alive) return;

        const secret = rAfterIntel.intelSecrets.get(latestBot.id) ?? null;
        const bidRes = await decideBotBidWithLLM(
          rAfterIntel.state,
          latestBot,
          cfg,
          secret,
          rAfterIntel.logs,
          globalPrompt
        );

        const rAfterBid = this.rooms.get(roomCode);
        if (
          !rAfterBid ||
          rAfterBid.state.phase !== 'bidding' ||
          rAfterBid.state.round !== expectedRound
        ) {
          return;
        }

        const tel =
          bidRes.telemetry.usedLLM || bidRes.telemetry.error
            ? bidRes.telemetry
            : intelRes.telemetry;
        if (tel.usedLLM || tel.error) {
          this.botConfigStore.recordTelemetry(
            latestBot.id,
            tel.error,
            tel.latencyMs
          );
        }

        const res = submitBid(
          rAfterBid.state,
          latestBot.id,
          bidRes.decision.amount,
          bidRes.decision.options
        );
        rAfterBid.state = res.state;
        if (bidRes.decision.say) {
          this.addLog(
            rAfterBid,
            'public',
            `${latestBot.seat}号(${latestBot.nickname})：${bidRes.decision.say}`
          );
        }
        this.broadcastRoomState(roomCode);
      }, 600 + idx * 200);
      room.botTimers.push(t);
    });
  }

  // ==================== 权限隔离视图构造 ====================

  public broadcastRoomState(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    for (const [socketId, info] of this.socketToUser.entries()) {
      if (info.roomCode !== roomCode) continue;
      const view = this.buildClientView(room, info.userId, info.mode);
      this.io.to(socketId).emit('room:state', view);
    }
  }

  public buildClientView(
    room: RoomRuntime,
    viewerId: string,
    mode: ViewMode
  ) {
    const { state } = room;
    const isHost = viewerId === state.hostId;
    const isHostGod = isHost && !state.settings.hostPlays;
    const isSpectatorGod = mode === 'spectator' && state.settings.spectatorGodView;
    const isGameOver = state.phase === 'finished';
    const canSeeGod = isHostGod || isSpectatorGod || isGameOver;

    // 公开剩余卡池（未抽出的牌 + 若当前牌未公开则一并混入排序展示，防止通过顺序推算当前牌）
    const unrevealedCards: CardDef[] = [...state.deck];
    const canSeeCurrentCard =
      canSeeGod ||
      state.phase === 'settlement' ||
      state.phase === 'special_choice' ||
      Boolean(room.intelSecrets.get(viewerId)?.peekedCard);

    if (state.currentCard && !canSeeCurrentCard) {
      unrevealedCards.push(state.currentCard);
    }

    const remainingPool = unrevealedCards
      .map((c) => ({ type: c.type, label: c.label, shortLabel: c.shortLabel, category: c.category }))
      .sort((a, b) => a.type.localeCompare(b.type));

    const playersView = state.players.map((p) => {
      const isSelf = p.id === viewerId;
      const showPrivate = isSelf || canSeeGod;
      return {
        id: p.id,
        nickname: p.nickname,
        seat: p.seat,
        isBot: p.isBot,
        isHost: p.isHost,
        connected: p.connected,
        alive: p.alive,
        eliminatedRound: p.eliminatedRound,
        bidSubmitted: Boolean(state.roundActions.bidSubmitted[p.id]),
        // 严格权限隔离：非本人且无上帝视角时，以下字段全部为 null
        role: showPrivate ? p.role : null,
        roleMeta: showPrivate && p.role ? ROLE_METAS[p.role] : null,
        chips: showPrivate ? p.chips : null,
        skills: showPrivate ? p.skills : null,
        extraSkillUses: showPrivate ? (p.extraSkillUses ?? 0) : null,
        marks: showPrivate ? p.marks : null,
        submittedBid: showPrivate ? (state.roundActions.bids[p.id] ?? null) : null,
        lastStealTargetId: showPrivate ? p.lastStealTargetId : null,
        lastGuardTargetId: showPrivate ? p.lastGuardTargetId : null,
        llmStatus:
          p.isBot && isHost
            ? this.botConfigStore.getStatusView(p.id, p.seat)
            : null,
      };
    });

    // 私聊消息过滤：普通玩家只下发与 viewerId 有关的会话；上帝视角的主持人和观众可查看所有玩家间的私聊
    const privateThreads: Record<string, PrivateMessage[]> = {};
    for (const [convKey, msgs] of room.privateMessages.entries()) {
      const [idA, idB] = convKey.split('|');
      if (idA === viewerId || idB === viewerId) {
        const peerId = idA === viewerId ? idB : idA;
        privateThreads[peerId] = msgs;
      }
    }

    const allPrivateThreads = isHostGod || isSpectatorGod
      ? Array.from(room.privateMessages.entries()).map(([convKey, messages]) => {
          const [idA, idB] = convKey.split('|');
          const pA = state.players.find((p) => p.id === idA);
          const pB = state.players.find((p) => p.id === idB);
          const labelA = pA ? `${pA.seat}号(${pA.nickname})` : idA;
          const labelB = pB ? `${pB.seat}号(${pB.nickname})` : idB;
          return {
            convKey,
            title: `${labelA} ↔ ${labelB}`,
            messages,
          };
        })
      : null;

    // 房主控制台敏感状态（仅非参战房主或游戏结束可见全员行动目标）
    const hostActionsView = isHostGod
      ? {
          stealTargetId: state.roundActions.stealTargetId,
          guardTargetId: state.roundActions.guardTargetId,
          highRollerAllIn: state.roundActions.highRollerAllIn,
          arbitratorCut: state.roundActions.arbitratorCut,
          speculatorSiphon: state.roundActions.speculatorSiphon,
        }
      : null;

    // 自己的本轮出价期已选状态
    const selfPlayer = state.players.find((p) => p.id === viewerId) ?? null;
    const myRoundSelection = selfPlayer
      ? {
          stealTargetId:
            selfPlayer.role === 'speculator' ? state.roundActions.stealTargetId : null,
          guardTargetId:
            selfPlayer.role === 'enforcer' ? state.roundActions.guardTargetId : null,
          highRollerAllIn: hasBidSkill(state.roundActions, selfPlayer, 'highRollerAllIn'),
          arbitratorCut: hasBidSkill(state.roundActions, selfPlayer, 'arbitratorCut'),
          speculatorSiphon: hasBidSkill(state.roundActions, selfPlayer, 'speculatorSiphon'),
        }
      : null;

    // 仅向决策者本人下发 pendingDecision（或上帝视角查看状态）
    const pending = state.pendingDecision;
    const visiblePending = canSeeGod ? pending : pending?.playerId === viewerId
      ? {
          ...pending,
          remainingSettlementData: {
            winnerIds: pending.remainingSettlementData.winnerIds,
            currentTargetWinnerId: pending.remainingSettlementData.currentTargetWinnerId,
          },
        }
      : null;

    return {
      roomCode: state.roomCode,
      viewerId,
      mode,
      isHost,
      isGodView: canSeeGod,
      phase: state.phase,
      round: state.round,
      maxRounds: state.maxRounds,
      paused: state.paused,
      phaseEndsAt: state.phaseEndsAt,
      remainingSecondsWhenPaused: state.remainingSecondsWhenPaused,
      settings: state.settings,
      players: playersView,
      spectators: state.spectators.map((s) => ({
        id: s.id,
        nickname: s.nickname,
        connected: s.connected,
      })),
      remainingPool,
      currentCard: canSeeCurrentCard ? state.currentCard : null,
      discardedCards: state.discardedCards,
      logs: room.logs,
      privateThreads,
      allPrivateThreads,
      myIntelSecret: room.intelSecrets.get(viewerId) ?? null,
      myBills: room.bills.get(viewerId) ?? [],
      myRoundSelection,
      pendingDecision: visiblePending,
      pendingPlayerId: state.pendingDecision?.playerId ?? null,
      hostActionsView,
      botGlobalPrompt: isHost
        ? this.botConfigStore.getGlobalIdentityPrompt()
        : null,
      winnerIds: state.winnerIds,
      lastRoundSummary: state.lastRoundSummary,
    };
  }
}
