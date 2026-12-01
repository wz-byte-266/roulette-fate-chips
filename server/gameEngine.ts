import {
  ALL_ROLES,
  createDeck,
  createInitialSkills,
  DEFAULT_SETTINGS,
  getLimitedSkillKeysForRole,
  INITIAL_CHIPS,
  MAX_ROUNDS,
  ROLE_METAS,
  shuffleArray,
  SKILL_LABELS,
} from './constants.js';
import {
  CardDef,
  GameState,
  LogEntry,
  PlayerState,
  PrivateBill,
  RoundActions,
  SkillKey,
} from './types.js';

export interface EngineOutput {
  state: GameState;
  logs: LogEntry[];
  bills: Record<string, PrivateBill>; // playerId -> bill
}

function makeLog(
  round: number,
  type: LogEntry['type'],
  text: string
): LogEntry {
  return {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
    round,
    type,
    text,
  };
}

export function createEmptyRoundActions(): RoundActions {
  return {
    stealTargetId: null,
    guardTargetId: null,
    peekedThisRound: false,
    probedTargetIds: [],
    bids: {},
    bidSubmitted: {},
    highRollerBoost: false,
    arbitratorCut: false,
    arbitratorNegateAuto: false,
    speculatorSiphon: false,
    adversaryMarksToSpend: 0,
  };
}

export function createInitialGameState(
  roomCode: string,
  hostId: string
): GameState {
  return {
    roomCode,
    hostId,
    phase: 'lobby',
    round: 0,
    maxRounds: MAX_ROUNDS,
    paused: false,
    phaseEndsAt: null,
    remainingSecondsWhenPaused: null,
    settings: { ...DEFAULT_SETTINGS },
    players: [],
    spectators: [],
    deck: [],
    currentCard: null,
    discardedCards: [],
    roundActions: createEmptyRoundActions(),
    pendingDecision: null,
    winnerIds: [],
    lastRoundSummary: null,
  };
}

export function startGame(state: GameState): EngineOutput {
  if (state.players.length !== 7) {
    throw new Error('需要凑齐 7 名玩家才能开始游戏');
  }

  const roles = shuffleArray(ALL_ROLES);
  const deck = createDeck();

  const players: PlayerState[] = state.players.map((p, idx) => ({
    ...p,
    seat: idx + 1,
    role: roles[idx],
    chips: INITIAL_CHIPS,
    alive: true,
    eliminatedRound: null,
    skills: createInitialSkills(),
    marks: 0,
    lastStealTargetId: null,
    lastGuardTargetId: null,
  }));

  const nextState: GameState = {
    ...state,
    players,
    deck,
    currentCard: null,
    discardedCards: [],
    round: 0,
    phase: 'lobby',
    paused: false,
    pendingDecision: null,
    winnerIds: [],
    lastRoundSummary: null,
  };

  const out = advanceToNextRound(nextState);
  out.logs.unshift(
    makeLog(1, 'system', '🎲 游戏正式开始！7 名玩家已随机分配隐藏身份，全员初始筹码 20 枚。')
  );
  return out;
}

export function advanceToNextRound(state: GameState): EngineOutput {
  const logs: LogEntry[] = [];
  const nextRound = state.round + 1;

  // Check if game should end
  const alivePlayers = state.players.filter((p) => p.alive);
  if (alivePlayers.length <= 1 || nextRound > state.maxRounds || state.deck.length === 0) {
    return finishGame(state, logs);
  }

  const [drawnCard, ...remainingDeck] = state.deck;
  const nextState: GameState = {
    ...state,
    round: nextRound,
    phase: 'intel',
    paused: false,
    deck: remainingDeck,
    currentCard: drawnCard,
    roundActions: createEmptyRoundActions(),
    pendingDecision: null,
    phaseEndsAt: Date.now() + state.settings.intelDurationSec * 1000,
    remainingSecondsWhenPaused: null,
  };

  logs.push(
    makeLog(
      nextRound,
      'system',
      `⏳ 第 ${nextRound}/${state.maxRounds} 轮开始！进入【情报与密谈阶段】（${state.settings.intelDurationSec}秒）。`
    )
  );

  return { state: nextState, logs, bills: {} };
}

export function enterBiddingPhase(state: GameState): EngineOutput {
  if (state.phase !== 'intel') {
    return { state, logs: [], bills: {} };
  }

  const bids: Record<string, number> = {};
  const bidSubmitted: Record<string, boolean> = {};
  for (const p of state.players) {
    if (p.alive) {
      bids[p.id] = 0;
      bidSubmitted[p.id] = false;
    }
  }

  const nextState: GameState = {
    ...state,
    phase: 'bidding',
    paused: false,
    roundActions: {
      ...state.roundActions,
      bids,
      bidSubmitted,
    },
    phaseEndsAt: Date.now() + state.settings.biddingDurationSec * 1000,
    remainingSecondsWhenPaused: null,
  };

  const lockNote = state.settings.lockPrivateChatInBidding ? '（私聊已锁定）' : '';
  const logs = [
    makeLog(
      state.round,
      'system',
      `🤫 进入【静默出价阶段】（${state.settings.biddingDurationSec}秒）${lockNote}，请所有存活玩家提交暗拍出价！`
    ),
  ];

  return { state: nextState, logs, bills: {} };
}

export function usePeekSkill(
  state: GameState,
  playerId: string
): { state: GameState; card: CardDef } {
  if (state.phase !== 'intel') throw new Error('只能在情报阶段发动【洞悉】');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'clairvoyant') {
    throw new Error('仅存活的窥命师可发动【洞悉】');
  }
  if (state.roundActions.peekedThisRound) {
    throw new Error('本轮已发动过【洞悉】');
  }
  if (player.skills.clairvoyant_peek <= 0) {
    throw new Error('【洞悉】剩余次数不足');
  }
  if (!state.currentCard) throw new Error('当前无馈赠卡');

  const players = state.players.map((p) =>
    p.id === playerId
      ? {
          ...p,
          skills: {
            ...p.skills,
            clairvoyant_peek: p.skills.clairvoyant_peek - 1,
          },
        }
      : p
  );

  return {
    state: {
      ...state,
      players,
      roundActions: {
        ...state.roundActions,
        peekedThisRound: true,
      },
    },
    card: state.currentCard,
  };
}

export function useProbeSkill(
  state: GameState,
  playerId: string,
  targetId: string
): { state: GameState; target: PlayerState } {
  if (state.phase !== 'intel') throw new Error('只能在情报阶段发动【探底】');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'clairvoyant') {
    throw new Error('仅存活的窥命师可发动【探底】');
  }
  if (player.skills.clairvoyant_probe <= 0) {
    throw new Error('【探底】剩余次数不足');
  }
  if (state.roundActions.probedTargetIds.includes(targetId)) {
    throw new Error('本轮已探底过该玩家');
  }
  const target = state.players.find((p) => p.id === targetId && p.alive);
  if (!target || target.id === playerId) {
    throw new Error('请选择一名存活的其他玩家');
  }

  const players = state.players.map((p) =>
    p.id === playerId
      ? {
          ...p,
          skills: {
            ...p.skills,
            clairvoyant_probe: p.skills.clairvoyant_probe - 1,
          },
        }
      : p
  );

  return {
    state: {
      ...state,
      players,
      roundActions: {
        ...state.roundActions,
        probedTargetIds: [...state.roundActions.probedTargetIds, targetId],
      },
    },
    target,
  };
}

export function setStealTarget(
  state: GameState,
  playerId: string,
  targetId: string | null
): GameState {
  if (state.phase !== 'intel') throw new Error('只能在情报阶段指定【偷盗】目标');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'speculator') {
    throw new Error('仅存活的投机者可指定【偷盗】目标');
  }
  if (targetId !== null) {
    if (player.skills.speculator_steal <= 0) {
      throw new Error('【偷盗】剩余次数不足');
    }
    if (targetId === playerId) {
      throw new Error('不能偷盗自己');
    }
    if (targetId === player.lastStealTargetId) {
      throw new Error('不可连续两轮对同一人发动【偷盗】');
    }
    const target = state.players.find((p) => p.id === targetId && p.alive);
    if (!target) throw new Error('目标玩家不存在或已淘汰');
  }

  return {
    ...state,
    roundActions: {
      ...state.roundActions,
      stealTargetId: targetId,
    },
  };
}

export function setGuardTarget(
  state: GameState,
  playerId: string,
  targetId: string | null
): GameState {
  if (state.phase !== 'intel') throw new Error('只能在情报阶段指定【约束】目标');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'enforcer') {
    throw new Error('仅存活的执筹官可指定【约束】目标');
  }
  if (targetId !== null) {
    if (player.skills.enforcer_guard <= 0) {
      throw new Error('【约束】剩余次数不足');
    }
    if (targetId === player.lastGuardTargetId) {
      throw new Error('不可连续两轮看管同一人');
    }
    const target = state.players.find((p) => p.id === targetId && p.alive);
    if (!target) throw new Error('目标玩家不存在或已淘汰');
  }

  return {
    ...state,
    roundActions: {
      ...state.roundActions,
      guardTargetId: targetId,
    },
  };
}

export interface BidSubmissionOptions {
  highRollerBoost?: boolean;
  arbitratorCut?: boolean;
  arbitratorNegateAuto?: boolean;
  speculatorSiphon?: boolean;
  adversaryMarksToSpend?: number;
}

export function submitBid(
  state: GameState,
  playerId: string,
  amount: number,
  options: BidSubmissionOptions = {}
): { state: GameState; allAliveSubmitted: boolean } {
  if (state.phase !== 'bidding') throw new Error('当前不是出价阶段');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive) throw new Error('已淘汰玩家无法出价');

  const cleanAmount = Math.floor(Number(amount));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 0 || cleanAmount > player.chips) {
    throw new Error(`出价必须在 0 到 ${player.chips} 之间`);
  }

  const nextActions: RoundActions = {
    ...state.roundActions,
    bids: {
      ...state.roundActions.bids,
      [playerId]: cleanAmount,
    },
    bidSubmitted: {
      ...state.roundActions.bidSubmitted,
      [playerId]: true,
    },
  };

  if (player.role === 'high_roller' && options.highRollerBoost !== undefined) {
    nextActions.highRollerBoost =
      options.highRollerBoost && player.skills.high_roller_boost > 0;
  }
  if (player.role === 'arbitrator') {
    if (options.arbitratorCut !== undefined) {
      nextActions.arbitratorCut =
        options.arbitratorCut && player.skills.arbitrator_cut > 0;
    }
    if (options.arbitratorNegateAuto !== undefined) {
      nextActions.arbitratorNegateAuto =
        options.arbitratorNegateAuto && player.skills.arbitrator_negate > 0;
    }
  }
  if (player.role === 'speculator' && options.speculatorSiphon !== undefined) {
    nextActions.speculatorSiphon =
      options.speculatorSiphon && player.skills.speculator_siphon > 0;
  }
  if (player.role === 'adversary' && options.adversaryMarksToSpend !== undefined) {
    const req = Math.floor(Number(options.adversaryMarksToSpend));
    nextActions.adversaryMarksToSpend = Math.max(0, Math.min(player.marks, req));
  }

  const aliveIds = state.players.filter((p) => p.alive).map((p) => p.id);
  const allAliveSubmitted = aliveIds.every((id) => nextActions.bidSubmitted[id]);

  return {
    state: {
      ...state,
      roundActions: nextActions,
    },
    allAliveSubmitted,
  };
}

/**
 * 阶段 3 结算（步骤 1 & 2 + 胜出判定；若需弹窗选择则暂停在 special_choice，否则直接完成步骤 3-6）
 */
export function beginSettlement(state: GameState): EngineOutput {
  const logs: LogEntry[] = [];
  const billLines: Record<string, string[]> = {};
  const startChipsMap: Record<string, number> = {};

  let players = state.players.map((p) => ({
    ...p,
    skills: { ...p.skills },
  }));
  const actions = { ...state.roundActions };

  for (const p of players) {
    startChipsMap[p.id] = p.chips;
    billLines[p.id] = [];
  }

  // 1. 出价扣费（全支付暗拍，出价 > 0 立即扣除）
  for (const p of players) {
    if (!p.alive) continue;
    const bid = Math.max(0, Math.min(p.chips, Math.floor(actions.bids[p.id] ?? 0)));
    actions.bids[p.id] = bid;
    if (bid > 0) {
      p.chips -= bid;
      billLines[p.id].push(`暗拍出价 -${bid} 筹码（扣费后剩余 ${p.chips}）`);
    } else {
      billLines[p.id].push(`本轮弃权（出价 0）`);
    }
  }

  // 扣除出价阶段已勾选的主动技能次数
  const highRoller = players.find((p) => p.role === 'high_roller' && p.alive);
  if (highRoller && actions.highRollerBoost && highRoller.skills.high_roller_boost > 0) {
    highRoller.skills.high_roller_boost -= 1;
    billLines[highRoller.id].push(`发动【豪出】（剩余 ${highRoller.skills.high_roller_boost} 次）`);
  } else {
    actions.highRollerBoost = false;
  }

  const arbitrator = players.find((p) => p.role === 'arbitrator' && p.alive);
  if (arbitrator && actions.arbitratorCut && arbitrator.skills.arbitrator_cut > 0) {
    arbitrator.skills.arbitrator_cut -= 1;
    billLines[arbitrator.id].push(`发动【平裁】（剩余 ${arbitrator.skills.arbitrator_cut} 次）`);
  } else {
    actions.arbitratorCut = false;
  }

  const speculator = players.find((p) => p.role === 'speculator' && p.alive);
  if (speculator && actions.speculatorSiphon && speculator.skills.speculator_siphon > 0) {
    speculator.skills.speculator_siphon -= 1;
    billLines[speculator.id].push(`发动【截利】（剩余 ${speculator.skills.speculator_siphon} 次）`);
  } else {
    actions.speculatorSiphon = false;
  }

  // 2. 保安与小偷判定
  const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
  let activeGuardTargetId: string | null = null;
  if (enforcer && actions.guardTargetId && enforcer.skills.enforcer_guard > 0) {
    const targetExists = players.some((p) => p.id === actions.guardTargetId && p.alive);
    if (targetExists && actions.guardTargetId !== enforcer.lastGuardTargetId) {
      enforcer.skills.enforcer_guard -= 1;
      enforcer.lastGuardTargetId = actions.guardTargetId;
      activeGuardTargetId = actions.guardTargetId;
      const gTarget = players.find((p) => p.id === activeGuardTargetId)!;
      billLines[enforcer.id].push(
        `发动【约束】看管 ${gTarget.seat}号(${gTarget.nickname})（剩余 ${enforcer.skills.enforcer_guard} 次）`
      );
    } else {
      enforcer.lastGuardTargetId = null;
    }
  } else if (enforcer) {
    enforcer.lastGuardTargetId = null;
  }

  let stolenOccurredOnAdversary = false;
  if (speculator && actions.stealTargetId && speculator.skills.speculator_steal > 0) {
    const target = players.find((p) => p.id === actions.stealTargetId && p.alive);
    if (target && target.id !== speculator.id && target.id !== speculator.lastStealTargetId) {
      speculator.skills.speculator_steal -= 1;
      speculator.lastStealTargetId = target.id;

      if (activeGuardTargetId === target.id) {
        // 被执筹官抓获！
        const penalty = Math.min(speculator.chips, 8);
        speculator.chips -= penalty;
        billLines[speculator.id].push(
          `⚠️ 【偷盗】${target.seat}号 失败！被执筹官抓获，惩戒扣除 8 筹码`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🚨 [秩序铁律] 投机者试图偷盗 ${target.seat}号(${target.nickname})，被执筹官【约束】当场抓获！偷盗失败，投机者被罚扣 8 枚筹码！`
          )
        );
      } else {
        const stolen = Math.floor(target.chips * 0.1);
        target.chips -= stolen;
        speculator.chips += stolen;
        if (target.role === 'adversary' && stolen > 0) {
          stolenOccurredOnAdversary = true;
        }
        billLines[speculator.id].push(
          `发动【偷盗】成功从 ${target.seat}号 窃取 ${stolen} 筹码`
        );
        billLines[target.id].push(`遭遇暗影窃手【偷盗】，损失 ${stolen} 筹码`);
      }
    } else {
      speculator.lastStealTargetId = null;
    }
  } else if (speculator) {
    speculator.lastStealTargetId = null;
  }

  // 3. 找出最高出价者
  const aliveBidders = players.filter((p) => p.alive && (actions.bids[p.id] ?? 0) > 0);
  let highestBid = 0;
  let topBidders: PlayerState[] = [];
  for (const p of aliveBidders) {
    const b = actions.bids[p.id] ?? 0;
    if (b > highestBid) {
      highestBid = b;
      topBidders = [p];
    } else if (b === highestBid) {
      topBidders.push(p);
    }
  }

  const card = state.currentCard!;
  let intermediateState: GameState = {
    ...state,
    players,
    roundActions: actions,
  };

  // 流拍判定
  if (topBidders.length !== 1) {
    const reason =
      topBidders.length > 1
        ? `最高出价 ${highestBid} 出现 ${topBidders.length} 人平局`
        : '无人出价';
    logs.push(
      makeLog(
        state.round,
        'battle',
        `💨 第 ${state.round} 轮流拍（${reason}）！本轮馈赠【${card.label}】作废，所有出价筹码不予退还。`
      )
    );
    return finalizeSettlement(
      intermediateState,
      null,
      0,
      stolenOccurredOnAdversary,
      logs,
      billLines,
      startChipsMap
    );
  }

  const winner = topBidders[0];

  // 检查是否需要获胜者弹窗决策
  if (card.type === 'EXTRA_SKILL') {
    const availableSkills = getLimitedSkillKeysForRole(winner.role);
    if (availableSkills.length > 0) {
      return {
        state: {
          ...intermediateState,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: winner.id,
            type: 'EXTRA_SKILL',
            card,
            remainingSettlementData: {
              winnerId: winner.id,
              highestBid,
              stolenOccurredOnAdversary,
            },
          },
          // Store temporary bill context via lastRoundSummary? Better: pass cleanly or rebuild on resolve
        },
        logs: [
          ...logs,
          makeLog(
            state.round,
            'battle',
            `🎯 ${winner.seat}号(${winner.nickname}) 以最高价拍得特殊卡【${card.label}】，正在选择强化技能...`
          ),
        ],
        bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
      };
    }
  }

  if (card.type === 'PLUNDER_50') {
    const otherAlive = players.filter((p) => p.alive && p.id !== winner.id);
    if (otherAlive.length > 0) {
      return {
        state: {
          ...intermediateState,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: winner.id,
            type: 'PLUNDER_50',
            card,
            remainingSettlementData: {
              winnerId: winner.id,
              highestBid,
              stolenOccurredOnAdversary,
            },
          },
        },
        logs: [
          ...logs,
          makeLog(
            state.round,
            'battle',
            `⚔️ ${winner.seat}号(${winner.nickname}) 以最高价拍得特殊卡【${card.label}】，正在选择掠夺目标...`
          ),
        ],
        bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
      };
    }
  }

  if (
    card.category === 'negative' &&
    winner.role === 'arbitrator' &&
    winner.skills.arbitrator_negate > 0 &&
    !actions.arbitratorNegateAuto
  ) {
    return {
      state: {
        ...intermediateState,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: winner.id,
          type: 'ARBITRATOR_NEGATE',
          card,
          remainingSettlementData: {
            winnerId: winner.id,
            highestBid,
            stolenOccurredOnAdversary,
          },
        },
      },
      logs,
      bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
    };
  }

  if (
    (card.category === 'positive_add' || card.category === 'positive_mul') &&
    winner.role === 'adversary' &&
    winner.marks > 0 &&
    actions.adversaryMarksToSpend === 0
  ) {
    return {
      state: {
        ...intermediateState,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: winner.id,
          type: 'ADVERSARY_MARKS',
          card,
          remainingSettlementData: {
            winnerId: winner.id,
            highestBid,
            stolenOccurredOnAdversary,
          },
        },
      },
      logs,
      bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
    };
  }

  // 直接完成结算
  return finalizeSettlement(
    intermediateState,
    winner.id,
    highestBid,
    stolenOccurredOnAdversary,
    logs,
    billLines,
    startChipsMap,
    {
      negateNegative:
        card.category === 'negative' &&
        winner.role === 'arbitrator' &&
        actions.arbitratorNegateAuto &&
        winner.skills.arbitrator_negate > 0,
      adversaryMarksToSpend: actions.adversaryMarksToSpend,
    }
  );
}

export interface SpecialDecisionPayload {
  skillKey?: SkillKey;
  targetId?: string;
  negate?: boolean;
  marksToSpend?: number;
}

export function resolveSpecialDecision(
  state: GameState,
  playerId: string,
  payload: SpecialDecisionPayload
): EngineOutput {
  const pending = state.pendingDecision;
  if (state.phase !== 'special_choice' || !pending) {
    throw new Error('当前无需特殊决策');
  }
  if (pending.playerId !== playerId) {
    throw new Error('非当前决策玩家');
  }

  const { winnerId, highestBid, stolenOccurredOnAdversary } =
    pending.remainingSettlementData;

  return finalizeSettlement(
    { ...state, pendingDecision: null },
    winnerId,
    highestBid,
    stolenOccurredOnAdversary,
    [],
    Object.fromEntries(state.players.map((p) => [p.id, []])),
    Object.fromEntries(state.players.map((p) => [p.id, p.chips])),
    {
      extraSkillKey: pending.type === 'EXTRA_SKILL' ? payload.skillKey : undefined,
      plunderTargetId: pending.type === 'PLUNDER_50' ? payload.targetId : undefined,
      negateNegative:
        pending.type === 'ARBITRATOR_NEGATE' ? Boolean(payload.negate) : false,
      adversaryMarksToSpend:
        pending.type === 'ADVERSARY_MARKS'
          ? payload.marksToSpend ?? 0
          : state.roundActions.adversaryMarksToSpend,
    }
  );
}

interface SettlementOptions {
  extraSkillKey?: SkillKey;
  plunderTargetId?: string;
  negateNegative?: boolean;
  adversaryMarksToSpend?: number;
}

function finalizeSettlement(
  state: GameState,
  winnerId: string | null,
  highestBid: number,
  stolenOccurredOnAdversary: boolean,
  logs: LogEntry[],
  billLines: Record<string, string[]>,
  startChipsMap: Record<string, number>,
  opts: SettlementOptions = {}
): EngineOutput {
  const players = state.players.map((p) => ({
    ...p,
    skills: { ...p.skills },
  }));
  const card = state.currentCard!;
  const actions = state.roundActions;

  let winner = winnerId ? players.find((p) => p.id === winnerId) ?? null : null;
  let winnerTookNegative = false;

  if (winner) {
    const winnerLabel = state.settings.anonymousAuctionWinner
      ? '神秘拍得者'
      : `${winner.seat}号(${winner.nickname})`;

    if (card.category === 'positive_add' || card.category === 'positive_mul') {
      // 计算百分比修正系数
      let addFactor = 1;
      if (
        winner.role === 'high_roller' &&
        actions.highRollerBoost &&
        highestBid >= 10
      ) {
        addFactor += 0.5;
        billLines[winner.id].push(`【豪出】生效！馈赠效果 +50%`);
      }
      if (winner.role === 'adversary') {
        const spend = Math.max(
          0,
          Math.min(winner.marks, Math.floor(opts.adversaryMarksToSpend ?? 0))
        );
        if (spend > 0) {
          winner.marks -= spend;
          addFactor += 0.5 * spend;
          billLines[winner.id].push(
            `消耗 ${spend} 枚【厄难印记】，馈赠效果 +${spend * 50}%`
          );
        }
      }

      const cutFactor = actions.arbitratorCut ? 0.5 : 1;
      const totalFactor = addFactor * cutFactor;

      let giftGain = 0;
      let giftEffectChips = 0; // 用于【截利】计算

      if (card.category === 'positive_add') {
        giftGain = Math.floor((card.value ?? 0) * totalFactor);
        giftEffectChips = giftGain;
        winner.chips += giftGain;
      } else {
        // positive_mul
        const effMul = (card.value ?? 1) * totalFactor;
        const afterTotal = Math.floor(winner.chips * effMul);
        giftGain = Math.max(0, afterTotal - winner.chips);
        giftEffectChips = afterTotal;
        winner.chips = Math.max(winner.chips, afterTotal);
      }

      billLines[winner.id].push(
        `拍得【${card.label}】${actions.arbitratorCut ? '（被【平裁】削弱50%）' : ''}，获得 +${giftGain} 筹码`
      );
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🏆 ${winnerLabel} 以 ${highestBid} 筹码拍得【${card.label}】，实际收益 +${giftGain} 筹码！`
        )
      );

      // 4. 截利与筹衡结算
      const speculator = players.find((p) => p.role === 'speculator' && p.alive);
      if (speculator && actions.speculatorSiphon) {
        const siphonAmt = Math.min(winner.chips, Math.floor(giftEffectChips * 0.4));
        if (speculator.id !== winner.id) {
          winner.chips -= siphonAmt;
          speculator.chips += siphonAmt;
          billLines[winner.id].push(`被投机者【截利】抽走 ${siphonAmt} 筹码`);
          billLines[speculator.id].push(`【截利】生效！从获胜者处截获 ${siphonAmt} 筹码`);
          logs.push(
            makeLog(
              state.round,
              'battle',
              `🦊 [截利] 投机者成功从本轮馈赠中截走 ${siphonAmt} 筹码！`
            )
          );
        } else {
          billLines[speculator.id].push(`【截利】生效，但获胜者为自己，筹码未发生转移`);
        }
      }

      const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
      if (enforcer && card.category === 'positive_mul') {
        const bonus = Math.floor(giftGain * 0.15);
        enforcer.chips += bonus;
        billLines[enforcer.id].push(`【筹衡】触发！系统额外发放 +${bonus} 筹码`);
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🛡️ [筹衡] 执筹官因本轮倍率馈赠获得系统奖励 +${bonus} 筹码。`
          )
        );
      }
    } else if (card.category === 'negative') {
      if (
        winner.role === 'arbitrator' &&
        opts.negateNegative &&
        winner.skills.arbitrator_negate > 0
      ) {
        winner.skills.arbitrator_negate -= 1;
        billLines[winner.id].push(
          `拍得负面卡【${card.label}】，发动【抵消】完全免疫扣分！（剩余 ${winner.skills.arbitrator_negate} 次）`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `⚖️ ${winnerLabel} 以 ${highestBid} 筹码拍得【${card.label}】，但发动【抵消】完全免疫了扣分！`
          )
        );
      } else {
        winnerTookNegative = true;
        if (card.type === 'DIV_2') {
          const afterChips = Math.floor(winner.chips / 2);
          const loss = winner.chips - afterChips;
          winner.chips = afterChips;
          billLines[winner.id].push(
            `拍得负面卡【${card.label}】，筹码减半（扣除 ${loss} 筹码，剩余 ${afterChips}）`
          );
          logs.push(
            makeLog(
              state.round,
              'battle',
              `💥 ${winnerLabel} 以 ${highestBid} 筹码拍得负面馈赠【${card.label}】，筹码减半扣除 ${loss} 筹码！`
            )
          );
        } else {
          const loss = card.value ?? 0;
          winner.chips = Math.max(0, winner.chips - loss);
          billLines[winner.id].push(`拍得负面卡【${card.label}】，扣除 ${loss} 筹码`);
          logs.push(
            makeLog(
              state.round,
              'battle',
              `💥 ${winnerLabel} 以 ${highestBid} 筹码拍得负面馈赠【${card.label}】，扣除 ${loss} 筹码！`
            )
          );
        }
      }
    } else if (card.type === 'EXTRA_SKILL') {
      const available = getLimitedSkillKeysForRole(winner.role);
      const chosen =
        opts.extraSkillKey && available.includes(opts.extraSkillKey)
          ? opts.extraSkillKey
          : available[0];
      if (chosen) {
        winner.skills[chosen] += 1;
        billLines[winner.id].push(
          `拍得【${card.label}】，技能【${SKILL_LABELS[chosen]}】次数 +1`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `✨ ${winnerLabel} 以 ${highestBid} 筹码拍得【${card.label}】，强化了自身技能！`
          )
        );
      } else {
        billLines[winner.id].push(`拍得【${card.label}】（无限次主动技能可增加）`);
        logs.push(
          makeLog(
            state.round,
            'battle',
            `✨ ${winnerLabel} 以 ${highestBid} 筹码拍得【${card.label}】。`
          )
        );
      }
    } else if (card.type === 'PLUNDER_50') {
      const others = players.filter((p) => p.alive && p.id !== winner!.id);
      const target =
        others.find((p) => p.id === opts.plunderTargetId) ?? others[0];
      if (target) {
        const plundered = Math.floor(target.chips * 0.5);
        target.chips -= plundered;
        winner.chips += plundered;
        billLines[winner.id].push(
          `拍得【${card.label}】，从 ${target.seat}号(${target.nickname}) 掠夺 ${plundered} 筹码`
        );
        billLines[target.id].push(
          `被 ${winnerLabel} 发动【掠夺50%】，损失 ${plundered} 筹码`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🏴‍☠️ ${winnerLabel} 拍得【${card.label}】，从 ${target.seat}号(${target.nickname}) 掠夺了 ${plundered} 筹码！`
          )
        );
      }
    }
  }

  // 5. 收尾与破产判定
  // 5a. 逐利者【复利】
  const profiteer = players.find((p) => p.role === 'profiteer' && p.alive);
  if (profiteer && (actions.bids[profiteer.id] ?? 0) === 0) {
    profiteer.chips += 3;
    billLines[profiteer.id].push(`【复利】触发：本轮未出价，自动 +3 筹码`);
  }

  // 5b. 逆命者【厄积】
  const adversary = players.find((p) => p.role === 'adversary' && p.alive);
  if (adversary) {
    const bidAmt = actions.bids[adversary.id] ?? 0;
    const cond1 = bidAmt > 0 && (!winner || winner.id !== adversary.id);
    const cond2 = winner?.id === adversary.id && winnerTookNegative;
    const cond3 = stolenOccurredOnAdversary;
    if (cond1 || cond2 || cond3) {
      adversary.marks += 1;
      billLines[adversary.id].push(
        `【厄积】触发：获得 1 枚【厄难印记】（当前共 ${adversary.marks} 枚）`
      );
    }
  }

  // 5c. 破产淘汰 & 逐利者【清场收益】
  const newlyEliminated: PlayerState[] = [];
  for (const p of players) {
    if (p.alive && p.chips <= 0) {
      p.chips = 0;
      p.alive = false;
      p.eliminatedRound = state.round;
      newlyEliminated.push(p);
      billLines[p.id].push(`💀 筹码归零，破产淘汰！`);
    }
  }

  if (newlyEliminated.length > 0) {
    const names = newlyEliminated.map((p) => `${p.seat}号(${p.nickname})`).join('、');
    logs.push(
      makeLog(state.round, 'battle', `💀 破产淘汰警报：${names} 筹码耗尽，退出本局！`)
    );

    if (profiteer && profiteer.alive) {
      const otherElimCount = newlyEliminated.filter((e) => e.id !== profiteer.id).length;
      if (otherElimCount > 0) {
        const bounty = otherElimCount * 20;
        profiteer.chips += bounty;
        billLines[profiteer.id].push(
          `【清场收益】触发：${otherElimCount} 人淘汰，获得 +${bounty} 筹码`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `💰 [清场收益] 场上有人淘汰，逐利者获得 +${bounty} 筹码！`
          )
        );
      }
    }
  }

  const discardedCards = [...state.discardedCards, card];
  const aliveAfter = players.filter((p) => p.alive);
  const isGameOver = aliveAfter.length <= 1 || state.round >= state.maxRounds;

  const summary = `第 ${state.round} 轮馈赠：【${card.label}】${
    winner
      ? `｜拍得者：${
          state.settings.anonymousAuctionWinner
            ? '匿名玩家'
            : `${winner.seat}号(${winner.nickname})`
        }（出价 ${highestBid}）`
      : '｜流拍'
  }`;

  const nextState: GameState = {
    ...state,
    players,
    discardedCards,
    pendingDecision: null,
    lastRoundSummary: summary,
    phase: 'settlement',
    paused: false,
    phaseEndsAt: Date.now() + state.settings.settlementDurationSec * 1000,
    remainingSecondsWhenPaused: null,
  };

  const bills = buildBillsRecord(players, startChipsMap, billLines, state.round);

  if (isGameOver) {
    const fin = finishGame(nextState, logs);
    return { state: fin.state, logs: fin.logs, bills };
  }

  return { state: nextState, logs, bills };
}

function buildBillsRecord(
  players: PlayerState[],
  startChipsMap: Record<string, number>,
  billLines: Record<string, string[]>,
  round: number
): Record<string, PrivateBill> {
  const bills: Record<string, PrivateBill> = {};
  for (const p of players) {
    bills[p.id] = {
      round,
      lines: billLines[p.id] ?? [],
      startChips: startChipsMap[p.id] ?? p.chips,
      endChips: p.chips,
    };
  }
  return bills;
}

export function finishGame(state: GameState, existingLogs: LogEntry[] = []): EngineOutput {
  const alive = state.players.filter((p) => p.alive);
  const pool = alive.length > 0 ? alive : state.players;
  const maxChips = Math.max(...pool.map((p) => p.chips));
  const winners = pool.filter((p) => p.chips === maxChips);
  const winnerIds = winners.map((w) => w.id);

  const winnerText = winners
    .map((w) => `${w.seat}号(${w.nickname}·${w.role ? ROLE_METAS[w.role].name : ''})`)
    .join('、');

  const logs = [
    ...existingLogs,
    makeLog(
      state.round,
      'system',
      `👑 游戏结束！最终冠军：${winnerText}（筹码：${maxChips} 枚）！全员身份已揭晓。`
    ),
  ];

  return {
    state: {
      ...state,
      phase: 'finished',
      paused: false,
      phaseEndsAt: null,
      remainingSecondsWhenPaused: null,
      winnerIds,
    },
    logs,
    bills: {},
  };
}
