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
} from './constants.js';
import {
  AdversaryMarkMode,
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
    highRollerAllIn: false,
    arbitratorCut: false,
    speculatorSiphon: false,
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
    extraSkillUses: 0,
    marks: roles[idx] === 'adversary' ? 5 : 0,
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
    round: nextRound,
    phase: 'bidding',
    paused: false,
    deck: remainingDeck,
    currentCard: drawnCard,
    roundActions: {
      ...createEmptyRoundActions(),
      bids,
      bidSubmitted,
    },
    pendingDecision: null,
    phaseEndsAt: null,
    remainingSecondsWhenPaused: null,
  };

  logs.push(
    makeLog(
      nextRound,
      'system',
      `⏳ 第 ${nextRound}/${state.maxRounds} 轮开始！请自由密谈、发动技能并提交暗拍出价（由主持人手动推进结算）。`
    )
  );

  return { state: nextState, logs, bills: {} };
}

export function enterBiddingPhase(state: GameState): EngineOutput {
  if (state.phase === 'bidding') {
    return { state, logs: [], bills: {} };
  }
  const bids: Record<string, number> = {};
  const bidSubmitted: Record<string, boolean> = {};
  for (const p of state.players) {
    if (p.alive) {
      bids[p.id] = state.roundActions.bids[p.id] ?? 0;
      bidSubmitted[p.id] = state.roundActions.bidSubmitted[p.id] ?? false;
    }
  }
  return {
    state: {
      ...state,
      phase: 'bidding',
      paused: false,
      roundActions: {
        ...state.roundActions,
        bids,
        bidSubmitted,
      },
      phaseEndsAt: null,
      remainingSecondsWhenPaused: null,
    },
    logs: [],
    bills: {},
  };
}

const BID_SKILLS = {
  highRollerAllIn: 'high_roller_all_in',
  arbitratorCut: 'arbitrator_cut',
  speculatorSiphon: 'speculator_siphon',
} as const;
type BidSkill = keyof typeof BID_SKILLS;
const bidSkillKeys = Object.keys(BID_SKILLS) as BidSkill[];
const BID_SKILL_ROLES = {
  highRollerAllIn: 'high_roller',
  arbitratorCut: 'arbitrator',
  speculatorSiphon: 'speculator',
} as const;

export function hasBidSkill(actions: RoundActions, player: PlayerState, key: BidSkill): boolean {
  return actions.bidSkillPlayers?.[key]?.includes(player.id) ??
    (actions[key] && player.role === BID_SKILL_ROLES[key]);
}

function nativeSkillUses(player: PlayerState, key: SkillKey): number {
  return getLimitedSkillKeysForRole(player.role).includes(key) ? player.skills[key] : 0;
}

function reservedSkillUses(actions: RoundActions, player: PlayerState): number {
  return bidSkillKeys.filter((key) =>
    hasBidSkill(actions, player, key) && nativeSkillUses(player, BID_SKILLS[key]) <= 0
  ).length;
}

function canUseSkill(player: PlayerState, key: SkillKey, reserved = 0): boolean {
  return nativeSkillUses(player, key) > 0 || (player.extraSkillUses ?? 0) > reserved;
}

function spendSkill(player: PlayerState, key: SkillKey): void {
  if (nativeSkillUses(player, key) > 0) {
    player.skills[key] -= 1;
  } else {
    player.extraSkillUses = (player.extraSkillUses ?? 0) - 1;
  }
}

export function usePeekSkill(
  state: GameState,
  playerId: string
): { state: GameState; card: CardDef } {
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段发动【洞悉】');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive) {
    throw new Error('仅存活的玩家可发动【洞悉】');
  }
  if (state.roundActions.peekedBy?.includes(playerId)) {
    throw new Error('本轮已发动过【洞悉】');
  }
  if (!canUseSkill(player, 'clairvoyant_peek', reservedSkillUses(state.roundActions, player))) {
    throw new Error('【洞悉】剩余次数不足');
  }
  if (!state.currentCard) throw new Error('当前无馈赠卡');

  const updated = { ...player, skills: { ...player.skills } };
  spendSkill(updated, 'clairvoyant_peek');
  const players = state.players.map((p) => p.id === playerId ? updated : p);

  return {
    state: {
      ...state,
      players,
      roundActions: {
        ...state.roundActions,
        peekedThisRound: state.roundActions.peekedThisRound || player.role === 'clairvoyant',
        peekedBy: [...(state.roundActions.peekedBy ?? []), playerId],
      },
    },
    card: state.currentCard,
  };
}

export function useProbeSkill(
  state: GameState,
  playerId: string,
  targetId: string
): { state: GameState; target: PlayerState; gain: number } {
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段发动【探底】');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive) {
    throw new Error('仅存活的玩家可发动【探底】');
  }
  if (!canUseSkill(player, 'clairvoyant_probe', reservedSkillUses(state.roundActions, player))) {
    throw new Error('【探底】剩余次数不足');
  }
  const probedTargets = state.roundActions.probedBy?.[playerId] ?? [];
  if (probedTargets.includes(targetId)) {
    throw new Error('本轮已探底过该玩家');
  }
  const target = state.players.find((p) => p.id === targetId && p.alive);
  if (!target || target.id === playerId) {
    throw new Error('请选择一名存活的其他玩家');
  }

  const gain = Math.floor(target.chips * 0.2);

  const updated = { ...player, chips: player.chips + gain, skills: { ...player.skills } };
  spendSkill(updated, 'clairvoyant_probe');
  const players = state.players.map((p) => p.id === playerId ? updated : p);

  return {
    state: {
      ...state,
      players,
      roundActions: {
        ...state.roundActions,
        probedTargetIds: player.role === 'clairvoyant' ? [...probedTargets, targetId] : state.roundActions.probedTargetIds,
        probedBy: { ...state.roundActions.probedBy, [playerId]: [...probedTargets, targetId] },
      },
    },
    target,
    gain,
  };
}

export function setStealTarget(
  state: GameState,
  playerId: string,
  targetId: string | null
): GameState {
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段指定【偷盗】目标');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'speculator') {
    throw new Error('仅存活的投机者可指定【偷盗】目标');
  }
  if (targetId !== null) {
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
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段指定【看管】目标');
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !player.alive || player.role !== 'enforcer') {
    throw new Error('仅存活的执筹官可指定【看管】目标');
  }
  if (targetId !== null) {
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
  highRollerAllIn?: boolean;
  arbitratorCut?: boolean;
  speculatorSiphon?: boolean;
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

  const nextActions: RoundActions = {
    ...state.roundActions,
    bidSkillPlayers: { ...state.roundActions.bidSkillPlayers },
  };
  for (const key of bidSkillKeys) {
    const selected = options[key] ?? hasBidSkill(state.roundActions, player, key);
    const actors = state.players.filter((p) =>
      p.id !== playerId && hasBidSkill(state.roundActions, p, key)
    ).map((p) => p.id);
    if (selected && canUseSkill(player, BID_SKILLS[key]) &&
        (key !== 'highRollerAllIn' || player.chips > 0)) {
      actors.push(playerId);
    }
    nextActions.bidSkillPlayers![key] = actors;
    nextActions[key] = actors.length > 0;
  }
  if (reservedSkillUses(nextActions, player) > (player.extraSkillUses ?? 0)) {
    throw new Error('额外技能机会不足，请减少勾选的技能');
  }

  const wantsAllIn = hasBidSkill(nextActions, player, 'highRollerAllIn');
  const cleanAmount = wantsAllIn ? player.chips : Math.floor(Number(amount));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 0 || cleanAmount > player.chips) {
    throw new Error(`出价必须在 0 到 ${player.chips} 之间`);
  }

  nextActions.bids = { ...state.roundActions.bids, [playerId]: cleanAmount };
  nextActions.bidSubmitted = { ...state.roundActions.bidSubmitted, [playerId]: true };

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

  // 梭哈随出价生效。平裁、截利在实际影响收益后扣次。
  actions.bidSkillPlayers = {};
  for (const key of bidSkillKeys) {
    const skill = BID_SKILLS[key];
    const users = players.filter((p) =>
      p.alive && hasBidSkill(state.roundActions, p, key) && canUseSkill(p, skill) &&
      (key !== 'highRollerAllIn' || (actions.bids[p.id] ?? 0) > 0)
    );
    if (key === 'highRollerAllIn') {
      for (const player of users) {
        spendSkill(player, skill);
        billLines[player.id].push('发动【梭哈】');
      }
    }
    actions.bidSkillPlayers[key] = users.map((p) => p.id);
    actions[key] = users.length > 0;
  }

  const arbitrator = players.find((p) => p.role === 'arbitrator' && p.alive);
  // 制衡者被动【抽衡】：每轮出价结束后，收获其他玩家总出价筹码的 50%
  if (arbitrator) {
    const otherTotalBids = players
      .filter((p) => p.alive && p.id !== arbitrator.id)
      .reduce((sum, p) => sum + (actions.bids[p.id] ?? 0), 0);
    const drawGain = Math.floor(otherTotalBids * 0.5);
    if (drawGain > 0) {
      arbitrator.chips += drawGain;
      billLines[arbitrator.id].push(`【抽衡】触发：收获其他玩家总出价(${otherTotalBids})的 50%，获得 +${drawGain} 筹码`);
    }
  }

  const stolenOccurredOnAdversary = false;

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

  // 流拍判定（仅当无人出价时流拍；多人相同出价最高时，多人同时获得本轮奖励）
  if (topBidders.length === 0) {
    logs.push(
      makeLog(
        state.round,
        'battle',
        `💨 第 ${state.round} 轮流拍（无人出价）！本轮馈赠【${card.label}】作废。`
      )
    );
    return maybePromptAdversaryOrFinalize(
      intermediateState,
      [],
      0,
      stolenOccurredOnAdversary,
      logs,
      billLines,
      startChipsMap
    );
  }

  const winners = topBidders;
  const winnerIds = winners.map((w) => w.id);

  // 豪赌客【梭哈】获胜：不扣除你的筹码
  for (const w of winners) {
    if (hasBidSkill(actions, w, 'highRollerAllIn')) {
      w.chips += highestBid;
      billLines[w.id].push(`【梭哈】拿下本轮馈赠！不扣除出价筹码（返还 ${highestBid} 枚）`);
    }
  }

  // 检查是否需要获胜者弹窗决策
  if (card.type === 'PLUNDER_50') {
    const plunderWinners = winners.filter((w) =>
      players.some((p) => p.alive && p.id !== w.id)
    );
    if (plunderWinners.length > 0) {
      const [firstWinner, ...restPlunderWinners] = plunderWinners;
      return {
        state: {
          ...intermediateState,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: null,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: firstWinner.id,
            type: 'PLUNDER_50',
            card,
            remainingSettlementData: {
              winnerIds,
              highestBid,
              stolenOccurredOnAdversary,
              pendingWinnerQueue: restPlunderWinners.map((w) => w.id),
              plunderTargets: {},
              arbitratorTransferredPlunders: {},
            },
          },
        },
        logs: [
          ...logs,
          makeLog(
            state.round,
            'battle',
            `⚔️ 本轮特殊卡【${card.label}】已被以 ${highestBid} 筹码拍得，正在等待获胜者选择掠夺目标...`
          ),
        ],
        bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
      };
    }
  }

  const transferCandidates = card.category === 'negative' && players.filter((p) => p.alive).length > 1
    ? winners.filter((p) => canUseSkill(p, 'arbitrator_transfer'))
    : [];
  const [firstTransfer, ...otherTransfers] = transferCandidates;
  if (firstTransfer) {
    return {
      state: {
        ...intermediateState,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: null,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: firstTransfer.id,
          type: 'ARBITRATOR_TRANSFER',
          card,
          remainingSettlementData: {
            winnerIds,
            highestBid,
            stolenOccurredOnAdversary,
            pendingWinnerQueue: otherTransfers.map((p) => p.id),
          },
        },
      },
      logs,
      bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
    };
  }

  // 检查逆命者是否需要消耗印记弹窗，否则直接结算
  return maybePromptAdversaryOrFinalize(
    intermediateState,
    winnerIds,
    highestBid,
    stolenOccurredOnAdversary,
    logs,
    billLines,
    startChipsMap
  );
}

function canAdversaryUseMarks(
  state: GameState,
  winnerIds: string[]
): boolean {
  const adv = state.players.find((p) => p.role === 'adversary' && p.alive);
  if (!adv || adv.marks <= 0) return false;
  const card = state.currentCard!;
  const isPositive = card.category === 'positive_add' || card.category === 'positive_mul';
  const isWinner = winnerIds.includes(adv.id);
  const advBid = state.roundActions.bids[adv.id] ?? 0;

  if (isWinner) {
    return isPositive || advBid > 0;
  }
  return advBid > 0 || (winnerIds.length > 0 && isPositive && adv.marks >= 2);
}

function maybePromptAdversaryOrFinalize(
  state: GameState,
  winnerIds: string[],
  highestBid: number,
  stolenOccurredOnAdversary: boolean,
  logs: LogEntry[],
  billLines: Record<string, string[]>,
  startChipsMap: Record<string, number>,
  opts: SettlementOptions = {}
): EngineOutput {
  if (canAdversaryUseMarks(state, winnerIds)) {
    const adv = state.players.find((p) => p.role === 'adversary' && p.alive)!;
    return {
      state: {
        ...state,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: null,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: adv.id,
          type: 'ADVERSARY_MARKS',
          card: state.currentCard!,
          remainingSettlementData: {
            winnerIds,
            highestBid,
            stolenOccurredOnAdversary,
            plunderTargetId: opts.plunderTargetId,
            plunderTargets: opts.plunderTargets,
            arbitratorTransferredPlunders: opts.arbitratorTransferredPlunders,
            negativeTransferTargets: opts.negativeTransferTargets,
          },
        },
      },
      logs,
      bills: buildBillsRecord(state.players, startChipsMap, billLines, state.round),
    };
  }

  return finalizeSettlement(
    state,
    winnerIds,
    highestBid,
    stolenOccurredOnAdversary,
    logs,
    billLines,
    startChipsMap,
    opts
  );
}

export interface SpecialDecisionPayload {
  targetId?: string;
  transferTargetId?: string | null;
  adversaryMarkMode?: AdversaryMarkMode;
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

  const data = pending.remainingSettlementData;
  const { winnerIds, highestBid, stolenOccurredOnAdversary, plunderTargetId } = data;
  const emptyBills = Object.fromEntries(state.players.map((p) => [p.id, [] as string[]]));
  const chipsMap = Object.fromEntries(state.players.map((p) => [p.id, p.chips]));

  if (pending.type === 'PLUNDER_50') {
    const chosenTarget = state.players.find(
      (p) => p.id === payload.targetId && p.alive && p.id !== playerId
    );
    const fallbackTarget = state.players.find((p) => p.alive && p.id !== playerId);
    const actualTarget = chosenTarget ?? fallbackTarget;

    if (
      actualTarget &&
      canUseSkill(actualTarget, 'arbitrator_transfer') &&
      !Object.values(data.arbitratorTransferredPlunders ?? {}).includes(actualTarget.id) &&
      state.players.some((p) => p.alive && p.id !== playerId && p.id !== actualTarget.id)
    ) {
      return {
        state: {
          ...state,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: null,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: actualTarget.id,
            type: 'ARBITRATOR_TRANSFER',
            card: pending.card,
            plunderOriginalTargetId: actualTarget.id,
            remainingSettlementData: {
              ...data,
              plunderTargetId: actualTarget.id,
              currentTargetWinnerId: playerId,
            },
          },
        },
        logs: [
          makeLog(
            state.round,
            'battle',
            `⚖️ 有玩家成为【${pending.card.label}】目标，正在决定是否发动【转移】...`
          ),
        ],
        bills: buildBillsRecord(state.players, chipsMap, emptyBills, state.round),
      };
    }

    const nextPlunderTargets = { ...(data.plunderTargets ?? {}) };
    if (actualTarget) {
      nextPlunderTargets[playerId] = actualTarget.id;
    }
    const queue = data.pendingWinnerQueue ?? [];
    if (queue.length > 0) {
      const [nextWinnerId, ...restQueue] = queue;
      return {
        state: {
          ...state,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: null,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: nextWinnerId,
            type: 'PLUNDER_50',
            card: pending.card,
            remainingSettlementData: {
              ...data,
              plunderTargets: nextPlunderTargets,
              pendingWinnerQueue: restQueue,
            },
          },
        },
        logs: [],
        bills: buildBillsRecord(state.players, chipsMap, emptyBills, state.round),
      };
    }

    return maybePromptAdversaryOrFinalize(
      { ...state, pendingDecision: null },
      winnerIds,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      {
        plunderTargets: nextPlunderTargets,
        arbitratorTransferredPlunders: data.arbitratorTransferredPlunders,
      }
    );
  }

  if (pending.type === 'ARBITRATOR_TRANSFER') {
    const player = state.players.find((p) => p.id === playerId && p.alive);
    if (!player || !canUseSkill(player, 'arbitrator_transfer')) {
      throw new Error('【转移】剩余次数不足');
    }
    const ownerWinnerId = data.currentTargetWinnerId ?? winnerIds[0];
    const transferTarget = payload.transferTargetId
      ? state.players.find(
          (p) =>
            p.id === payload.transferTargetId &&
            p.alive &&
            p.id !== playerId &&
            (pending.card.type !== 'PLUNDER_50' || p.id !== ownerWinnerId)
        )
      : undefined;
    if (payload.transferTargetId && !transferTarget) throw new Error('请选择有效的转移目标');
    if (transferTarget) {
      const updated = { ...player, skills: { ...player.skills } };
      spendSkill(updated, 'arbitrator_transfer');
      state = { ...state, players: state.players.map((p) => p.id === playerId ? updated : p) };
    }

    if (pending.card.type === 'PLUNDER_50') {
      const nextPlunderTargets = { ...(data.plunderTargets ?? {}) };
      const nextTransferred = { ...(data.arbitratorTransferredPlunders ?? {}) };
      if (ownerWinnerId) {
        if (transferTarget) {
          nextPlunderTargets[ownerWinnerId] = transferTarget.id;
          nextTransferred[ownerWinnerId] = playerId;
        } else if (plunderTargetId) {
          nextPlunderTargets[ownerWinnerId] = plunderTargetId;
        }
      }

      const queue = data.pendingWinnerQueue ?? [];
      if (queue.length > 0) {
        const [nextWinnerId, ...restQueue] = queue;
        return {
          state: {
            ...state,
            phase: 'special_choice',
            paused: false,
            phaseEndsAt: null,
            remainingSecondsWhenPaused: null,
            pendingDecision: {
              playerId: nextWinnerId,
              type: 'PLUNDER_50',
              card: pending.card,
              remainingSettlementData: {
                ...data,
                plunderTargets: nextPlunderTargets,
                arbitratorTransferredPlunders: nextTransferred,
                pendingWinnerQueue: restQueue,
                currentTargetWinnerId: undefined,
                plunderTargetId: undefined,
              },
            },
          },
          logs: [],
          bills: buildBillsRecord(state.players, chipsMap, emptyBills, state.round),
        };
      }

      return maybePromptAdversaryOrFinalize(
        { ...state, pendingDecision: null },
        winnerIds,
        highestBid,
        stolenOccurredOnAdversary,
        [],
        emptyBills,
        chipsMap,
        {
          plunderTargets: nextPlunderTargets,
          arbitratorTransferredPlunders: nextTransferred,
        }
      );
    }

    const negativeTransferTargets = { ...data.negativeTransferTargets };
    if (transferTarget) negativeTransferTargets[playerId] = transferTarget.id;
    const [nextPlayerId, ...queue] = data.pendingWinnerQueue ?? [];
    if (nextPlayerId) {
      return {
        state: {
          ...state,
          pendingDecision: {
            ...pending,
            playerId: nextPlayerId,
            remainingSettlementData: { ...data, negativeTransferTargets, pendingWinnerQueue: queue },
          },
        },
        logs: [],
        bills: buildBillsRecord(state.players, chipsMap, emptyBills, state.round),
      };
    }

    return maybePromptAdversaryOrFinalize(
      { ...state, pendingDecision: null },
      winnerIds,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      { negativeTransferTargets }
    );
  }

  // ADVERSARY_MARKS
  return finalizeSettlement(
    { ...state, pendingDecision: null },
    winnerIds,
    highestBid,
    stolenOccurredOnAdversary,
    [],
    emptyBills,
    chipsMap,
    {
      plunderTargetId,
      plunderTargets: data.plunderTargets,
      arbitratorTransferredPlunders: data.arbitratorTransferredPlunders,
      negativeTransferTargets: data.negativeTransferTargets,
      adversaryMarkMode: payload.adversaryMarkMode ?? 'none',
    }
  );
}

interface SettlementOptions {
  plunderTargetId?: string;
  plunderTargets?: Record<string, string>;
  arbitratorTransferredPlunders?: Record<string, string>;
  negativeTransferTargets?: Record<string, string>;
  adversaryMarkMode?: AdversaryMarkMode;
}

function finalizeSettlement(
  state: GameState,
  winnerIds: string[],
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

  const winners = players.filter((p) => winnerIds.includes(p.id));
  const adversary = players.find((p) => p.role === 'adversary' && p.alive);
  const cutUsers = players.filter((p) => hasBidSkill(actions, p, 'arbitratorCut'));
  const speculator = players.find((p) => p.role === 'speculator' && p.alive);
  const siphonUsers = players.filter((p) => hasBidSkill(actions, p, 'speculatorSiphon'));
  const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
  const usedCut = new Set<string>();
  const usedSiphon = new Set<string>();
  const markMode = opts.adversaryMarkMode ?? 'none';

  const positiveGift = card.category === 'positive_add' || card.category === 'positive_mul';
  const refundsBeforeReward = adversary && positiveGift && winnerIds.includes(adversary.id);
  const advBid = adversary ? actions.bids[adversary.id] ?? 0 : 0;
  const refundAdversaryBid = () => {
    if (adversary && markMode === 'refund_bid' && adversary.marks >= 1 && advBid > 0) {
      adversary.marks -= 1;
      adversary.chips += advBid;
      billLines[adversary.id].push(`消耗 1 枚【印记】，挽回本轮出价损失 +${advBid} 筹码（剩余 ${adversary.marks} 枚）`);
      logs.push(makeLog(state.round, 'battle', '🔥 逆命者消耗 1 枚印记，挽回了本轮出价损失！'));
    }
  };

  if (refundsBeforeReward) refundAdversaryBid();

  let totalGiftGainForShare = 0;

  if (winners.length > 0) {
    const tieNote =
      winners.length > 1 ? `（${winners.length} 人最高出价相同，共同获得本轮奖励）` : '';

    if (positiveGift) {
      let anyEnforcerBonus = false;

      for (const winner of winners) {
        let addFactor = 1;
        if (hasBidSkill(actions, winner, 'highRollerAllIn')) {
          addFactor += 1.0;
          billLines[winner.id].push(`【梭哈】生效！本轮馈赠收益额外 +100%（翻倍）`);
        } else if (winner.role === 'high_roller' && highestBid >= 10) {
          addFactor += 0.6;
          billLines[winner.id].push(`【狂赌】生效！单轮出价 ≥ 10，正向收益额外 +60%`);
        }

        if (winner.role === 'adversary' && adversary) {
          if (markMode === 'boost_100' && adversary.marks >= 3) {
            adversary.marks -= 3;
            addFactor += 1.0;
            billLines[adversary.id].push(`消耗 3 枚【印记】，本次收益 +100%（翻倍）`);
          } else if (markMode === 'boost_50' && adversary.marks >= 1) {
            adversary.marks -= 1;
            addFactor += 0.5;
            billLines[adversary.id].push(`消耗 1 枚【印记】，本次馈赠收益 +50%`);
          }
        }

        let giftGain = 0;
        let giftEffectChips = 0;

        if (card.category === 'positive_add') {
          giftGain = Math.floor((card.value ?? 0) * addFactor);
          giftEffectChips = giftGain;
          winner.chips += giftGain;
        } else {
          const effMul = (card.value ?? 1) * addFactor;
          const afterTotal = Math.floor(winner.chips * effMul);
          giftGain = Math.max(0, afterTotal - winner.chips);
          giftEffectChips = afterTotal;
          winner.chips = Math.max(winner.chips, afterTotal);
        }

        totalGiftGainForShare += giftGain;
        billLines[winner.id].push(`拍得【${card.label}】，获得 +${giftGain} 筹码`);

        for (const cutter of cutUsers) {
          if (winner.id === cutter.id || giftGain <= 0) continue;
          const cutAmt = Math.min(winner.chips, Math.floor(giftGain * 0.3));
          if (cutAmt <= 0) continue;
          winner.chips -= cutAmt;
          billLines[winner.id].push(`被【平裁】强制扣除 30% 收益（-${cutAmt} 筹码）`);
          billLines[cutter.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
          usedCut.add(cutter.id);
        }

        for (const speculator of siphonUsers) {
          const siphonAmt = Math.min(winner.chips, Math.floor(giftEffectChips * 0.3));
          if (speculator.id !== winner.id && siphonAmt > 0) {
            winner.chips -= siphonAmt;
            speculator.chips += siphonAmt;
            billLines[winner.id].push(`被【截利】偷走 ${siphonAmt} 筹码`);
            billLines[speculator.id].push(`【截利】生效！从获胜者处偷取 ${siphonAmt} 筹码`);
            usedSiphon.add(speculator.id);
          }
        }

        if (enforcer && card.category === 'positive_mul') {
          const bonus = Math.floor(giftGain * 0.2);
          enforcer.chips += bonus;
          billLines[enforcer.id].push(`【筹衡】触发！系统额外发放 +${bonus} 筹码`);
          if (bonus > 0) anyEnforcerBonus = true;
        }
      }

      logs.push(
        makeLog(
          state.round,
          'battle',
          `🏆 本轮馈赠【${card.label}】被以 ${highestBid} 筹码拍走${tieNote}！`
        )
      );
      if (usedCut.size > 0) {
        logs.push(
          makeLog(state.round, 'battle', `⚖️ [平裁] 有玩家发动【平裁】，本轮收益者被强制扣除 30% 收益！`)
        );
      }
      if (usedSiphon.size > 0) {
        logs.push(
          makeLog(state.round, 'battle', `🦊 [截利] 有玩家发动【截利】，从本轮馈赠中偷取了筹码！`)
        );
      }
      if (anyEnforcerBonus) {
        logs.push(
          makeLog(state.round, 'battle', `🛡️ [筹衡] 执筹官因本轮倍率馈赠获得系统奖励！`)
        );
      }
    } else if (card.category === 'negative') {
      const transferredTargets: PlayerState[] = [];
      for (const winner of winners) {
        let victim = winner;
        const target = players.find((p) => p.id === opts.negativeTransferTargets?.[winner.id]);
        if (target) {
          victim = target;
          billLines[winner.id].push('发动【转移】，将负面馈赠转给 ' + target.seat + '号(' + target.nickname + ')');
          billLines[target.id].push('⚠️ 被【转移】负面馈赠');
          transferredTargets.push(target);
        }

        if (card.type === 'DIV_2') {
          const afterChips = Math.floor(victim.chips / 2);
          const loss = victim.chips - afterChips;
          victim.chips = afterChips;
          billLines[victim.id].push(
            `承受负面卡【${card.label}】，筹码减半（扣除 ${loss} 筹码，剩余 ${afterChips}）`
          );
        } else {
          const loss = card.value ?? 0;
          victim.chips = Math.max(0, victim.chips - loss);
          billLines[victim.id].push(`承受负面卡【${card.label}】，扣除 ${loss} 筹码`);
        }
      }

      logs.push(
        makeLog(
          state.round,
          'battle',
          `💥 本轮负面馈赠【${card.label}】被以 ${highestBid} 筹码拍走${tieNote}！`
        )
      );
      if (transferredTargets.length > 0) {
        const targetNames = transferredTargets.map((t) => `${t.seat}号`).join('、');
        logs.push(
          makeLog(
            state.round,
            'battle',
            `⚖️ [转移] 有玩家发动【转移】，将负面效果转嫁给 ${targetNames} 玩家！`
          )
        );
      }
    } else if (card.type === 'EXTRA_SKILL') {
      for (const winner of winners) {
        winner.extraSkillUses = (winner.extraSkillUses ?? 0) + 1;
        billLines[winner.id].push(`拍得【${card.label}】，获得 1 次可留待以后使用的额外技能机会`);
      }
      logs.push(
        makeLog(
          state.round,
          'battle',
          `✨ 本轮馈赠【${card.label}】被以 ${highestBid} 筹码拍走${tieNote}！`
        )
      );
    } else if (card.type === 'PLUNDER_50') {
      const transferredTargets: PlayerState[] = [];
      for (const winner of winners) {
        const others = players.filter((p) => p.alive && p.id !== winner.id);
        const chosenTargetId = opts.plunderTargets?.[winner.id] ?? opts.plunderTargetId;
        const target = others.find((p) => p.id === chosenTargetId) ?? others[0];
        if (target) {
          const transferPlayerId = opts.arbitratorTransferredPlunders?.[winner.id];
          if (transferPlayerId) {
            billLines[transferPlayerId].push(
              `发动【转移】将【${card.label}】转移给 ${target.seat}号(${target.nickname})！`
            );
            transferredTargets.push(target);
          }

          const plundered = Math.floor(target.chips * 0.5);
          target.chips -= plundered;
          winner.chips += plundered;
          billLines[winner.id].push(
            `拍得【${card.label}】，从 ${target.seat}号(${target.nickname}) 掠夺 ${plundered} 筹码`
          );
          billLines[target.id].push(
            `被发动【掠夺一半筹码】，损失 ${plundered} 筹码`
          );

          for (const cutter of cutUsers) {
            if (winner.id === cutter.id || plundered <= 0) continue;
            const cutAmt = Math.min(winner.chips, Math.floor(plundered * 0.3));
            if (cutAmt <= 0) continue;
            winner.chips -= cutAmt;
            billLines[winner.id].push(`被【平裁】强制扣除 30% 掠夺收益（-${cutAmt} 筹码）`);
            billLines[cutter.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
            usedCut.add(cutter.id);
          }
        }
      }
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🏴‍☠️ 本轮馈赠【${card.label}】被以 ${highestBid} 筹码拍走${tieNote}！`
        )
      );
      if (transferredTargets.length > 0) {
        const targetNames = transferredTargets.map((t) => `${t.seat}号`).join('、');
        logs.push(
          makeLog(
            state.round,
            'battle',
            `⚖️ [转移] 有玩家发动【转移】，将【${card.label}】目标转移给 ${targetNames} 玩家！`
          )
        );
      }
    }
  }

  if (!refundsBeforeReward) refundAdversaryBid();

  if (adversary && !winnerIds.includes(adversary.id)) {
    if (
      markMode === 'share_20' &&
      adversary.marks >= 2 &&
      winners.length > 0 &&
      totalGiftGainForShare > 0
    ) {
      adversary.marks -= 2;
      const share = Math.floor(totalGiftGainForShare * 0.2);
      adversary.chips += share;
      billLines[adversary.id].push(
        `消耗 2 枚【印记】，获得不属于自己馈赠的 20% 收益 +${share} 筹码（对方不扣除）`
      );
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🔥 逆命者消耗 2 枚印记，额外获得了本轮馈赠 20% 收益！`
        )
      );
    }
  }

  for (const player of cutUsers) {
    if (usedCut.has(player.id)) spendSkill(player, 'arbitrator_cut');
    else billLines[player.id].push('【平裁】本轮没有可扣除的收益，保留使用次数');
  }
  for (const player of siphonUsers) {
    if (usedSiphon.has(player.id)) spendSkill(player, 'speculator_siphon');
    else billLines[player.id].push('【截利】本轮没有可截取的收益，保留使用次数');
  }

  // 5. 收尾与破产判定
  // 5a. 逐利者【复利】(+5) & 【冷场红利】(+10 当轮无人出价)
  const profiteer = players.find((p) => p.role === 'profiteer' && p.alive);
  if (profiteer) {
    if ((actions.bids[profiteer.id] ?? 0) === 0) {
      profiteer.chips += 5;
      billLines[profiteer.id].push(`【复利】触发：未参与出价，额外获得 +5 筹码`);
    }
    const nobodyBid = players.every((p) => !p.alive || (actions.bids[p.id] ?? 0) === 0);
    if (nobodyBid) {
      profiteer.chips += 10;
      billLines[profiteer.id].push(`【冷场红利】触发：当轮无人出价，额外获得 +10 筹码`);
    }
  }

  // 5b. 执筹官【看管】与投机者【偷盗】最后结算（在拍品、逆命者印记挽回等所有筹码变动之后执行）
  let activeGuardTargetId: string | null = null;
  if (enforcer && actions.guardTargetId) {
    const targetExists = players.some((p) => p.id === actions.guardTargetId && p.alive);
    if (targetExists && actions.guardTargetId !== enforcer.lastGuardTargetId) {
      enforcer.lastGuardTargetId = actions.guardTargetId;
      activeGuardTargetId = actions.guardTargetId;
      const gTarget = players.find((p) => p.id === activeGuardTargetId)!;
      billLines[enforcer.id].push(
        `发动【看管】守护 ${gTarget.seat}号(${gTarget.nickname})`
      );
    } else {
      enforcer.lastGuardTargetId = null;
    }
  } else if (enforcer) {
    enforcer.lastGuardTargetId = null;
  }

  if (speculator && actions.stealTargetId) {
    const target = players.find((p) => p.id === actions.stealTargetId && p.alive);
    if (target && target.id !== speculator.id && target.id !== speculator.lastStealTargetId) {
      speculator.lastStealTargetId = target.id;

      if (activeGuardTargetId === target.id && enforcer) {
        // 被执筹官捕获！扣除 15 枚筹码给执筹官，不足 15 直接破产
        const penalty = Math.min(speculator.chips, 15);
        const bankruptByGuard = speculator.chips < 15;
        speculator.chips = bankruptByGuard ? 0 : speculator.chips - 15;
        enforcer.chips += penalty;
        billLines[speculator.id].push(
          bankruptByGuard
            ? `⚠️ 【偷盗】${target.seat}号 失败！被执筹官捕获，筹码不足 15 直接破产（交出 ${penalty} 筹码）`
            : `⚠️ 【偷盗】${target.seat}号 失败！被执筹官捕获，惩戒扣除 15 筹码给执筹官`
        );
        billLines[enforcer.id].push(
          `🚨 【看管】成功捕获偷盗者！获得罚金 +${penalty} 筹码`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🚨 [秩序铁律] 小偷（投机者）本轮作案时被执筹官【看管】当场捕获！偷盗失败，${
              bankruptByGuard ? '筹码不足 15 直接破产' : '被罚扣 15 枚筹码给执筹官'
            }！`
          )
        );
      } else {
        const stolen = Math.floor(target.chips * 0.1);
        target.chips -= stolen;
        speculator.chips += stolen;
        billLines[speculator.id].push(
          `发动【偷盗】成功从 ${target.seat}号 窃取 ${stolen} 筹码`
        );
        billLines[target.id].push(`遭遇暗影窃手【偷盗】，损失 ${stolen} 筹码`);
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🦊 [暗影窃手] 本轮有小偷作案成功，窃取了一名玩家 ${stolen} 筹码！`
          )
        );
      }
    } else {
      speculator.lastStealTargetId = null;
    }
  } else if (speculator) {
    speculator.lastStealTargetId = null;
  }

  // 5c. 破产淘汰 & 逐利者【破产红利】(+20)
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
    winners.length > 0
      ? `｜成交价：${highestBid} 筹码${winners.length > 1 ? `（${winners.length}人同享）` : ''}`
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
    phaseEndsAt: null,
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
