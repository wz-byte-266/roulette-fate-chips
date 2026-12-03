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

export function usePeekSkill(
  state: GameState,
  playerId: string
): { state: GameState; card: CardDef } {
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段发动【洞悉】');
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
): { state: GameState; target: PlayerState; gain: number } {
  if (state.phase !== 'bidding') throw new Error('只能在行动出价阶段发动【探底】');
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

  const gain = Math.floor(target.chips * 0.2);

  const players = state.players.map((p) =>
    p.id === playerId
      ? {
          ...p,
          chips: p.chips + gain,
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

  const wantsAllIn =
    player.role === 'high_roller' &&
    Boolean(options.highRollerAllIn) &&
    player.skills.high_roller_all_in > 0 &&
    player.chips > 0;

  let cleanAmount = wantsAllIn ? player.chips : Math.floor(Number(amount));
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

  if (player.role === 'high_roller' && options.highRollerAllIn !== undefined) {
    nextActions.highRollerAllIn = wantsAllIn;
  }
  if (player.role === 'arbitrator' && options.arbitratorCut !== undefined) {
    nextActions.arbitratorCut =
      options.arbitratorCut && player.skills.arbitrator_cut > 0;
  }
  if (player.role === 'speculator' && options.speculatorSiphon !== undefined) {
    nextActions.speculatorSiphon =
      options.speculatorSiphon && player.skills.speculator_siphon > 0;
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
  if (highRoller && actions.highRollerAllIn && highRoller.skills.high_roller_all_in > 0 && (actions.bids[highRoller.id] ?? 0) > 0) {
    highRoller.skills.high_roller_all_in -= 1;
    billLines[highRoller.id].push(`发动【梭哈】All-in（剩余 ${highRoller.skills.high_roller_all_in} 次）`);
  } else {
    actions.highRollerAllIn = false;
  }

  const arbitrator = players.find((p) => p.role === 'arbitrator' && p.alive);
  if (arbitrator && actions.arbitratorCut && arbitrator.skills.arbitrator_cut > 0) {
    arbitrator.skills.arbitrator_cut -= 1;
    billLines[arbitrator.id].push(`发动【平裁】（剩余 ${arbitrator.skills.arbitrator_cut} 次）`);
  } else {
    actions.arbitratorCut = false;
  }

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

  const speculator = players.find((p) => p.role === 'speculator' && p.alive);
  if (speculator && actions.speculatorSiphon && speculator.skills.speculator_siphon > 0) {
    speculator.skills.speculator_siphon -= 1;
    billLines[speculator.id].push(`发动【截利】（剩余 ${speculator.skills.speculator_siphon} 次）`);
  } else {
    actions.speculatorSiphon = false;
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
    if (w.role === 'high_roller' && actions.highRollerAllIn) {
      w.chips += highestBid;
      billLines[w.id].push(`【梭哈】拿下本轮馈赠！不扣除出价筹码（返还 ${highestBid} 枚）`);
    }
  }

  // 检查是否需要获胜者弹窗决策
  if (card.type === 'EXTRA_SKILL') {
    const skillWinners = winners.filter(
      (w) => getLimitedSkillKeysForRole(w.role).length > 0
    );
    if (skillWinners.length > 0) {
      const [firstWinner, ...restSkillWinners] = skillWinners;
      return {
        state: {
          ...intermediateState,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: null,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: firstWinner.id,
            type: 'EXTRA_SKILL',
            card,
            remainingSettlementData: {
              winnerIds,
              highestBid,
              stolenOccurredOnAdversary,
              pendingWinnerQueue: restSkillWinners.map((w) => w.id),
              extraSkillChoices: {},
            },
          },
        },
        logs: [
          ...logs,
          makeLog(
            state.round,
            'battle',
            `🎯 本轮特殊卡【${card.label}】已被以 ${highestBid} 筹码拍得，正在等待获胜者选择强化技能...`
          ),
        ],
        bills: buildBillsRecord(players, startChipsMap, billLines, state.round),
      };
    }
  }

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

  if (
    card.category === 'negative' &&
    arbitrator &&
    winnerIds.includes(arbitrator.id) &&
    arbitrator.skills.arbitrator_transfer > 0 &&
    players.some((p) => p.alive && p.id !== arbitrator.id)
  ) {
    return {
      state: {
        ...intermediateState,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: null,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: arbitrator.id,
          type: 'ARBITRATOR_TRANSFER',
          card,
          remainingSettlementData: {
            winnerIds,
            highestBid,
            stolenOccurredOnAdversary,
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
            extraSkillChoices: opts.extraSkillChoices,
            plunderTargets: opts.plunderTargets,
            arbitratorTransferredPlunders: opts.arbitratorTransferredPlunders,
            negativeTransferTargetId: opts.negativeTransferTargetId,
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
  skillKey?: SkillKey;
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
      actualTarget.role === 'arbitrator' &&
      actualTarget.skills.arbitrator_transfer > 0 &&
      !data.arbitratorTransferUsed &&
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
            `⚖️ 制衡者成为【${pending.card.label}】目标，正在决定是否发动【转移】...`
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

    if (pending.card.type === 'PLUNDER_50') {
      const nextPlunderTargets = { ...(data.plunderTargets ?? {}) };
      const nextTransferred = { ...(data.arbitratorTransferredPlunders ?? {}) };
      if (ownerWinnerId) {
        if (transferTarget) {
          nextPlunderTargets[ownerWinnerId] = transferTarget.id;
          nextTransferred[ownerWinnerId] = true;
        } else if (plunderTargetId) {
          nextPlunderTargets[ownerWinnerId] = plunderTargetId;
        }
      }
      const nextTransferUsed = data.arbitratorTransferUsed || Boolean(transferTarget);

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
                arbitratorTransferUsed: nextTransferUsed,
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

    return maybePromptAdversaryOrFinalize(
      { ...state, pendingDecision: null },
      winnerIds,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      { negativeTransferTargetId: transferTarget?.id }
    );
  }

  if (pending.type === 'EXTRA_SKILL') {
    const nextChoices = { ...(data.extraSkillChoices ?? {}) };
    if (payload.skillKey) {
      nextChoices[playerId] = payload.skillKey;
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
            type: 'EXTRA_SKILL',
            card: pending.card,
            remainingSettlementData: {
              ...data,
              extraSkillChoices: nextChoices,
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
      { extraSkillChoices: nextChoices }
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
      extraSkillChoices: data.extraSkillChoices,
      plunderTargets: data.plunderTargets,
      arbitratorTransferredPlunders: data.arbitratorTransferredPlunders,
      negativeTransferTargetId: data.negativeTransferTargetId,
      adversaryMarkMode: payload.adversaryMarkMode ?? 'none',
    }
  );
}

interface SettlementOptions {
  extraSkillChoices?: Record<string, SkillKey>;
  plunderTargetId?: string;
  plunderTargets?: Record<string, string>;
  arbitratorTransferredPlunders?: Record<string, boolean>;
  negativeTransferTargetId?: string;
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
  const arbitrator = players.find((p) => p.role === 'arbitrator' && p.alive);
  const adversary = players.find((p) => p.role === 'adversary' && p.alive);
  const speculator = players.find((p) => p.role === 'speculator' && p.alive);
  const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
  const markMode = opts.adversaryMarkMode ?? 'none';

  let totalGiftGainForShare = 0;

  if (winners.length > 0) {
    const tieNote =
      winners.length > 1 ? `（${winners.length} 人最高出价相同，共同获得本轮奖励）` : '';

    if (card.category === 'positive_add' || card.category === 'positive_mul') {
      let anyArbitratorCut = false;
      let anySpeculatorSiphon = false;
      let anyEnforcerBonus = false;

      for (const winner of winners) {
        let addFactor = 1;
        if (winner.role === 'high_roller') {
          if (actions.highRollerAllIn) {
            addFactor += 1.0;
            billLines[winner.id].push(`【梭哈】生效！本轮馈赠收益额外 +100%（翻倍）`);
          } else if (highestBid >= 10) {
            addFactor += 0.6;
            billLines[winner.id].push(`【狂赌】生效！单轮出价 ≥ 10，正向收益额外 +60%`);
          }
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
          } else if (markMode === 'refund_bid' && adversary.marks >= 1 && highestBid > 0) {
            adversary.marks -= 1;
            adversary.chips += highestBid;
            billLines[adversary.id].push(`消耗 1 枚【印记】，挽回本轮出价损失 +${highestBid} 筹码`);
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

        if (actions.arbitratorCut && arbitrator && winner.id !== arbitrator.id && giftGain > 0) {
          const cutAmt = Math.min(winner.chips, Math.floor(giftGain * 0.3));
          winner.chips -= cutAmt;
          billLines[winner.id].push(`被制衡者【平裁】强制扣除 30% 收益（-${cutAmt} 筹码）`);
          billLines[arbitrator.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
          anyArbitratorCut = true;
        }

        if (speculator && actions.speculatorSiphon) {
          const siphonAmt = Math.min(winner.chips, Math.floor(giftEffectChips * 0.3));
          if (speculator.id !== winner.id && siphonAmt > 0) {
            winner.chips -= siphonAmt;
            speculator.chips += siphonAmt;
            billLines[winner.id].push(`被投机者【截利】偷走 ${siphonAmt} 筹码`);
            billLines[speculator.id].push(`【截利】生效！从获胜者处偷取 ${siphonAmt} 筹码`);
            anySpeculatorSiphon = true;
          } else if (speculator.id === winner.id) {
            billLines[speculator.id].push(`【截利】生效，但获胜者为自己，筹码未发生转移`);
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
      if (anyArbitratorCut) {
        logs.push(
          makeLog(state.round, 'battle', `⚖️ [平裁] 制衡者发动【平裁】，本轮收益者被强制扣除 30% 收益！`)
        );
      }
      if (anySpeculatorSiphon) {
        logs.push(
          makeLog(state.round, 'battle', `🦊 [截利] 投机者发动【截利】，从本轮馈赠中偷取了筹码！`)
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
        if (
          winner.role === 'arbitrator' &&
          opts.negativeTransferTargetId &&
          winner.skills.arbitrator_transfer > 0
        ) {
          const t = players.find(
            (p) => p.id === opts.negativeTransferTargetId && p.alive && p.id !== winner.id
          );
          if (t) {
            winner.skills.arbitrator_transfer -= 1;
            victim = t;
            billLines[winner.id].push(
              `拍得负面卡【${card.label}】，发动【转移】将其转移给 ${t.seat}号(${t.nickname})！`
            );
            billLines[t.id].push(`⚠️ 被制衡者【转移】负面馈赠【${card.label}】！`);
            transferredTargets.push(t);
          }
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
            `⚖️ [转移] 制衡者发动【转移】，将负面效果转嫁给 ${targetNames} 玩家！`
          )
        );
      }
    } else if (card.type === 'EXTRA_SKILL') {
      for (const winner of winners) {
        const available = getLimitedSkillKeysForRole(winner.role);
        const chosenKey = opts.extraSkillChoices?.[winner.id];
        const chosen =
          chosenKey && available.includes(chosenKey) ? chosenKey : available[0];
        if (chosen) {
          winner.skills[chosen] += 1;
          billLines[winner.id].push(
            `拍得【${card.label}】，技能【${SKILL_LABELS[chosen]}】次数 +1`
          );
        } else {
          billLines[winner.id].push(`拍得【${card.label}】（当前角色无限次技能可增加）`);
        }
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
          if (
            opts.arbitratorTransferredPlunders?.[winner.id] &&
            arbitrator &&
            arbitrator.skills.arbitrator_transfer > 0
          ) {
            arbitrator.skills.arbitrator_transfer -= 1;
            billLines[arbitrator.id].push(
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

          if (actions.arbitratorCut && arbitrator && winner.id !== arbitrator.id && plundered > 0) {
            const cutAmt = Math.min(winner.chips, Math.floor(plundered * 0.3));
            winner.chips -= cutAmt;
            billLines[winner.id].push(`被制衡者【平裁】强制扣除 30% 掠夺收益（-${cutAmt} 筹码）`);
            billLines[arbitrator.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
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
            `⚖️ [转移] 制衡者发动【转移】，将【${card.label}】目标转移给 ${targetNames} 玩家！`
          )
        );
      }
    }
  }

  // 4b. 逆命者未拍得时的【消耗印记】结算（挽回出价 or 获得他人20%收益）
  if (adversary && !winnerIds.includes(adversary.id)) {
    const advBid = actions.bids[adversary.id] ?? 0;
    if (markMode === 'refund_bid' && adversary.marks >= 1 && advBid > 0) {
      adversary.marks -= 1;
      adversary.chips += advBid;
      billLines[adversary.id].push(
        `消耗 1 枚【印记】，挽回本轮出价损失 +${advBid} 筹码（剩余 ${adversary.marks} 枚）`
      );
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🔥 逆命者消耗 1 枚印记，挽回了本轮出价损失！`
        )
      );
    } else if (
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
