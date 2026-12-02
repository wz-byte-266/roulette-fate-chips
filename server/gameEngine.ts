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
): { state: GameState; target: PlayerState; gain: number } {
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
  if (state.phase !== 'intel') throw new Error('只能在情报阶段指定【偷盗】目标');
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
  if (state.phase !== 'intel') throw new Error('只能在情报阶段指定【看管】目标');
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

  // 2. 保安与小偷判定（每轮均可用，不可连续两轮对同一人发动）
  const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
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

  let stolenOccurredOnAdversary = false;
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
            `🚨 [秩序铁律] 投机者试图偷盗 ${target.seat}号(${target.nickname})，被执筹官【看管】当场捕获！偷盗失败，${
              bankruptByGuard ? '筹码不足 15 直接破产' : '被罚扣 15 枚筹码给执筹官'
            }！`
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
    return maybePromptAdversaryOrFinalize(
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

  // 豪赌客【梭哈】获胜：不扣除你的筹码
  if (winner.role === 'high_roller' && actions.highRollerAllIn) {
    winner.chips += highestBid;
    billLines[winner.id].push(`【梭哈】拿下本轮馈赠！不扣除出价筹码（返还 ${highestBid} 枚）`);
  }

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
    winner.skills.arbitrator_transfer > 0 &&
    players.some((p) => p.alive && p.id !== winner.id)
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
          type: 'ARBITRATOR_TRANSFER',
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

  // 检查逆命者是否需要消耗印记弹窗，否则直接结算
  return maybePromptAdversaryOrFinalize(
    intermediateState,
    winner.id,
    highestBid,
    stolenOccurredOnAdversary,
    logs,
    billLines,
    startChipsMap
  );
}

function canAdversaryUseMarks(
  state: GameState,
  winnerId: string | null
): boolean {
  const adv = state.players.find((p) => p.role === 'adversary' && p.alive);
  if (!adv || adv.marks <= 0) return false;
  const card = state.currentCard!;
  const isPositive = card.category === 'positive_add' || card.category === 'positive_mul';
  const isWinner = winnerId === adv.id;
  const advBid = state.roundActions.bids[adv.id] ?? 0;

  if (isWinner) {
    return isPositive || advBid > 0;
  }
  return advBid > 0 || (winnerId !== null && isPositive && adv.marks >= 2);
}

function maybePromptAdversaryOrFinalize(
  state: GameState,
  winnerId: string | null,
  highestBid: number,
  stolenOccurredOnAdversary: boolean,
  logs: LogEntry[],
  billLines: Record<string, string[]>,
  startChipsMap: Record<string, number>,
  opts: SettlementOptions = {}
): EngineOutput {
  if (canAdversaryUseMarks(state, winnerId)) {
    const adv = state.players.find((p) => p.role === 'adversary' && p.alive)!;
    return {
      state: {
        ...state,
        phase: 'special_choice',
        paused: false,
        phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
        remainingSecondsWhenPaused: null,
        pendingDecision: {
          playerId: adv.id,
          type: 'ADVERSARY_MARKS',
          card: state.currentCard!,
          remainingSettlementData: {
            winnerId,
            highestBid,
            stolenOccurredOnAdversary,
            plunderTargetId: opts.plunderTargetId,
          },
        },
      },
      logs,
      bills: buildBillsRecord(state.players, startChipsMap, billLines, state.round),
    };
  }

  return finalizeSettlement(
    state,
    winnerId,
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

  const { winnerId, highestBid, stolenOccurredOnAdversary, plunderTargetId } =
    pending.remainingSettlementData;
  const emptyBills = Object.fromEntries(state.players.map((p) => [p.id, [] as string[]]));
  const chipsMap = Object.fromEntries(state.players.map((p) => [p.id, p.chips]));

  if (pending.type === 'PLUNDER_50') {
    const chosenTarget = state.players.find(
      (p) => p.id === payload.targetId && p.alive && p.id !== winnerId
    );
    const fallbackTarget = state.players.find((p) => p.alive && p.id !== winnerId);
    const actualTarget = chosenTarget ?? fallbackTarget;

    if (
      actualTarget &&
      actualTarget.role === 'arbitrator' &&
      actualTarget.skills.arbitrator_transfer > 0 &&
      state.players.some((p) => p.alive && p.id !== winnerId && p.id !== actualTarget.id)
    ) {
      return {
        state: {
          ...state,
          phase: 'special_choice',
          paused: false,
          phaseEndsAt: Date.now() + state.settings.specialChoiceDurationSec * 1000,
          remainingSecondsWhenPaused: null,
          pendingDecision: {
            playerId: actualTarget.id,
            type: 'ARBITRATOR_TRANSFER',
            card: pending.card,
            plunderOriginalTargetId: actualTarget.id,
            remainingSettlementData: {
              winnerId,
              highestBid,
              stolenOccurredOnAdversary,
              plunderTargetId: actualTarget.id,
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

    return maybePromptAdversaryOrFinalize(
      { ...state, pendingDecision: null },
      winnerId,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      { plunderTargetId: actualTarget?.id }
    );
  }

  if (pending.type === 'ARBITRATOR_TRANSFER') {
    const transferTarget = payload.transferTargetId
      ? state.players.find(
          (p) =>
            p.id === payload.transferTargetId &&
            p.alive &&
            p.id !== playerId &&
            (pending.card.type !== 'PLUNDER_50' || p.id !== winnerId)
        )
      : undefined;

    const cleanState = { ...state, pendingDecision: null };
    if (pending.card.type === 'PLUNDER_50') {
      return maybePromptAdversaryOrFinalize(
        cleanState,
        winnerId,
        highestBid,
        stolenOccurredOnAdversary,
        [],
        emptyBills,
        chipsMap,
        {
          plunderTargetId: transferTarget ? transferTarget.id : plunderTargetId,
          arbitratorTransferredPlunder: Boolean(transferTarget),
        }
      );
    }

    return maybePromptAdversaryOrFinalize(
      cleanState,
      winnerId,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      { negativeTransferTargetId: transferTarget?.id }
    );
  }

  if (pending.type === 'EXTRA_SKILL') {
    return maybePromptAdversaryOrFinalize(
      { ...state, pendingDecision: null },
      winnerId,
      highestBid,
      stolenOccurredOnAdversary,
      [],
      emptyBills,
      chipsMap,
      { extraSkillKey: payload.skillKey }
    );
  }

  // ADVERSARY_MARKS
  return finalizeSettlement(
    { ...state, pendingDecision: null },
    winnerId,
    highestBid,
    stolenOccurredOnAdversary,
    [],
    emptyBills,
    chipsMap,
    {
      plunderTargetId,
      adversaryMarkMode: payload.adversaryMarkMode ?? 'none',
    }
  );
}

interface SettlementOptions {
  extraSkillKey?: SkillKey;
  plunderTargetId?: string;
  arbitratorTransferredPlunder?: boolean;
  negativeTransferTargetId?: string;
  adversaryMarkMode?: AdversaryMarkMode;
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
  const arbitrator = players.find((p) => p.role === 'arbitrator' && p.alive);
  const adversary = players.find((p) => p.role === 'adversary' && p.alive);
  const markMode = opts.adversaryMarkMode ?? 'none';

  let roundGiftGainForShare = 0;

  if (winner) {
    const winnerLabel = state.settings.anonymousAuctionWinner
      ? '神秘拍得者'
      : `${winner.seat}号(${winner.nickname})`;

    if (card.category === 'positive_add' || card.category === 'positive_mul') {
      // 计算百分比修正系数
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
      let giftEffectChips = 0; // 用于【截利】计算

      if (card.category === 'positive_add') {
        giftGain = Math.floor((card.value ?? 0) * addFactor);
        giftEffectChips = giftGain;
        winner.chips += giftGain;
      } else {
        // positive_mul
        const effMul = (card.value ?? 1) * addFactor;
        const afterTotal = Math.floor(winner.chips * effMul);
        giftGain = Math.max(0, afterTotal - winner.chips);
        giftEffectChips = afterTotal;
        winner.chips = Math.max(winner.chips, afterTotal);
      }

      roundGiftGainForShare = giftGain;

      billLines[winner.id].push(`拍得【${card.label}】，获得 +${giftGain} 筹码`);
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🏆 ${winnerLabel} 以 ${highestBid} 筹码拍得【${card.label}】，实际收益 +${giftGain} 筹码！`
        )
      );

      // 制衡者【平裁】：指定本轮收益者强制扣除 30%
      if (actions.arbitratorCut && arbitrator && winner.id !== arbitrator.id && giftGain > 0) {
        const cutAmt = Math.min(winner.chips, Math.floor(giftGain * 0.3));
        winner.chips -= cutAmt;
        billLines[winner.id].push(`被制衡者【平裁】强制扣除 30% 收益（-${cutAmt} 筹码）`);
        billLines[arbitrator.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
        logs.push(
          makeLog(
            state.round,
            'battle',
            `⚖️ [平裁] 制衡者对本轮收益者强制扣除 30%（-${cutAmt} 筹码）！`
          )
        );
      }

      // 4. 截利与筹衡结算
      const speculator = players.find((p) => p.role === 'speculator' && p.alive);
      if (speculator && actions.speculatorSiphon) {
        const siphonAmt = Math.min(winner.chips, Math.floor(giftEffectChips * 0.3));
        if (speculator.id !== winner.id) {
          winner.chips -= siphonAmt;
          speculator.chips += siphonAmt;
          billLines[winner.id].push(`被投机者【截利】偷走 ${siphonAmt} 筹码`);
          billLines[speculator.id].push(`【截利】生效！从获胜者处偷取 ${siphonAmt} 筹码`);
          logs.push(
            makeLog(
              state.round,
              'battle',
              `🦊 [截利] 投机者成功从本轮馈赠中偷取 ${siphonAmt} 筹码！`
            )
          );
        } else {
          billLines[speculator.id].push(`【截利】生效，但获胜者为自己，筹码未发生转移`);
        }
      }

      const enforcer = players.find((p) => p.role === 'enforcer' && p.alive);
      if (enforcer && card.category === 'positive_mul') {
        const bonus = Math.floor(giftGain * 0.2);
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
      let victim = winner;
      if (
        winner.role === 'arbitrator' &&
        opts.negativeTransferTargetId &&
        winner.skills.arbitrator_transfer > 0
      ) {
        const t = players.find(
          (p) => p.id === opts.negativeTransferTargetId && p.alive && p.id !== winner!.id
        );
        if (t) {
          winner.skills.arbitrator_transfer -= 1;
          victim = t;
          billLines[winner.id].push(
            `拍得负面卡【${card.label}】，发动【转移】将其转移给 ${t.seat}号(${t.nickname})！`
          );
          billLines[t.id].push(
            `⚠️ 被制衡者【转移】负面馈赠【${card.label}】！`
          );
          logs.push(
            makeLog(
              state.round,
              'battle',
              `⚖️ [转移] ${winnerLabel} 拍得【${card.label}】，发动【转移】将负面效果转嫁给 ${t.seat}号(${t.nickname})！`
            )
          );
        }
      }

      if (card.type === 'DIV_2') {
        const afterChips = Math.floor(victim.chips / 2);
        const loss = victim.chips - afterChips;
        victim.chips = afterChips;
        billLines[victim.id].push(
          `承受负面卡【${card.label}】，筹码减半（扣除 ${loss} 筹码，剩余 ${afterChips}）`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `💥 ${victim.seat}号(${victim.nickname}) 承受负面馈赠【${card.label}】，筹码减半扣除 ${loss} 筹码！`
          )
        );
      } else {
        const loss = card.value ?? 0;
        victim.chips = Math.max(0, victim.chips - loss);
        billLines[victim.id].push(`承受负面卡【${card.label}】，扣除 ${loss} 筹码`);
        logs.push(
          makeLog(
            state.round,
            'battle',
            `💥 ${victim.seat}号(${victim.nickname}) 承受负面馈赠【${card.label}】，扣除 ${loss} 筹码！`
          )
        );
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
        billLines[winner.id].push(`拍得【${card.label}】（当前角色无限次技能可增加）`);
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
        if (opts.arbitratorTransferredPlunder && arbitrator && arbitrator.skills.arbitrator_transfer > 0) {
          arbitrator.skills.arbitrator_transfer -= 1;
          billLines[arbitrator.id].push(
            `发动【转移】将【${card.label}】转移给 ${target.seat}号(${target.nickname})！`
          );
          logs.push(
            makeLog(
              state.round,
              'battle',
              `⚖️ [转移] 制衡者发动【转移】，将【${card.label}】目标转移至 ${target.seat}号(${target.nickname})！`
            )
          );
        }

        const plundered = Math.floor(target.chips * 0.5);
        target.chips -= plundered;
        winner.chips += plundered;
        billLines[winner.id].push(
          `拍得【${card.label}】，从 ${target.seat}号(${target.nickname}) 掠夺 ${plundered} 筹码`
        );
        billLines[target.id].push(
          `被 ${winnerLabel} 发动【掠夺一半筹码】，损失 ${plundered} 筹码`
        );
        logs.push(
          makeLog(
            state.round,
            'battle',
            `🏴‍☠️ ${winnerLabel} 拍得【${card.label}】，从 ${target.seat}号(${target.nickname}) 掠夺了 ${plundered} 筹码！`
          )
        );

        if (actions.arbitratorCut && arbitrator && winner.id !== arbitrator.id && plundered > 0) {
          const cutAmt = Math.min(winner.chips, Math.floor(plundered * 0.3));
          winner.chips -= cutAmt;
          billLines[winner.id].push(`被制衡者【平裁】强制扣除 30% 掠夺收益（-${cutAmt} 筹码）`);
          billLines[arbitrator.id].push(`【平裁】生效！强制扣除 ${winner.seat}号 ${cutAmt} 筹码`);
        }
      }
    }
  }

  // 4b. 逆命者未拍得时的【消耗印记】结算（挽回出价 or 获得他人20%收益）
  if (adversary && (!winner || winner.id !== adversary.id)) {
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
      winner &&
      roundGiftGainForShare > 0
    ) {
      adversary.marks -= 2;
      const share = Math.floor(roundGiftGainForShare * 0.2);
      adversary.chips += share;
      billLines[adversary.id].push(
        `消耗 2 枚【印记】，获得不属于自己馈赠的 20% 收益 +${share} 筹码（对方不扣除）`
      );
      logs.push(
        makeLog(
          state.round,
          'battle',
          `🔥 逆命者消耗 2 枚印记，额外获得本轮馈赠 20% 收益（+${share} 筹码）！`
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
