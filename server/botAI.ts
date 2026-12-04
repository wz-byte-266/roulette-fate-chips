import { ROLE_METAS } from './constants.js';
import {
  BidSubmissionOptions,
  SpecialDecisionPayload,
} from './gameEngine.js';
import { callOpenAIJson } from './llmClient.js';
import {
  BotLLMConfig,
  GameState,
  IntelSecret,
  LogEntry,
  PendingDecision,
  PlayerState,
} from './types.js';

export interface BotIntelDecision {
  shouldPeek: boolean;
  probeTargetId: string | null;
  stealTargetId: string | null;
  guardTargetId: string | null;
}

export interface BotBidDecision {
  amount: number;
  options: BidSubmissionOptions;
  say?: string;
}

export interface LLMDecisionTelemetry {
  usedLLM: boolean;
  latencyMs: number | null;
  error: string | null;
}

export function decideBotIntelActions(
  state: GameState,
  bot: PlayerState
): BotIntelDecision {
  const result: BotIntelDecision = {
    shouldPeek: false,
    probeTargetId: null,
    stealTargetId: null,
    guardTargetId: null,
  };

  if (!bot.alive) return result;
  const aliveOthers = state.players.filter((p) => p.alive && p.id !== bot.id);

  if (bot.role === 'clairvoyant') {
    if (bot.skills.clairvoyant_peek > 0 && !state.roundActions.peekedThisRound) {
      result.shouldPeek = Math.random() < 0.75;
    }
    if (bot.skills.clairvoyant_probe > 0 && aliveOthers.length > 0 && Math.random() < 0.4) {
      const candidates = aliveOthers.filter(
        (p) => !state.roundActions.probedTargetIds.includes(p.id)
      );
      if (candidates.length > 0) {
        result.probeTargetId = candidates[Math.floor(Math.random() * candidates.length)].id;
      }
    }
  }

  if ((bot.extraSkillUses ?? 0) > 0 && !state.roundActions.peekedBy?.includes(bot.id)) {
    result.shouldPeek ||= Math.random() < 0.5;
  }

  if (bot.role === 'speculator') {
    const candidates = aliveOthers.filter((p) => p.id !== bot.lastStealTargetId);
    if (candidates.length > 0 && Math.random() < 0.75) {
      const sorted = [...candidates].sort((a, b) => b.chips - a.chips);
      const pickPool = sorted.slice(0, Math.min(3, sorted.length));
      result.stealTargetId = pickPool[Math.floor(Math.random() * pickPool.length)].id;
    }
  }

  if (bot.role === 'enforcer') {
    const candidates = state.players.filter(
      (p) => p.alive && p.id !== bot.lastGuardTargetId
    );
    if (candidates.length > 0 && Math.random() < 0.65) {
      const sorted = [...candidates].sort((a, b) => b.chips - a.chips);
      const pickPool = sorted.slice(0, Math.min(3, sorted.length));
      result.guardTargetId = pickPool[Math.floor(Math.random() * pickPool.length)].id;
    }
  }

  return result;
}

export function decideBotBid(
  state: GameState,
  bot: PlayerState
): { amount: number; options: BidSubmissionOptions } {
  const options: BidSubmissionOptions = {};
  if (!bot.alive || bot.chips <= 0) {
    return { amount: 0, options };
  }

  // Round 1 is always +20, bots can bid moderately
  let amount = 0;
  const maxSafe = Math.max(1, Math.floor(bot.chips * 0.45));

  if (bot.role === 'profiteer') {
    if (Math.random() < 0.55) {
      amount = 0; // Trigger 复利 +5
    } else {
      amount = 1 + Math.floor(Math.random() * Math.min(bot.chips, 8));
    }
  } else if (
    bot.role === 'high_roller' &&
    bot.skills.high_roller_all_in > 0 &&
    bot.chips >= 10 &&
    Math.random() < 0.18
  ) {
    amount = bot.chips;
    options.highRollerAllIn = true;
  } else if (
    bot.role === 'high_roller' &&
    bot.chips >= 10 &&
    Math.random() < 0.45
  ) {
    amount = 10 + Math.floor(Math.random() * Math.min(bot.chips - 10 + 1, 7));
  } else {
    if (Math.random() < 0.2) {
      amount = 0;
    } else {
      amount = 1 + Math.floor(Math.random() * Math.min(bot.chips, maxSafe));
    }
  }

  if (bot.role === 'arbitrator') {
    if (bot.skills.arbitrator_cut > 0 && Math.random() < 0.25) {
      options.arbitratorCut = true;
    }
  }

  if (bot.role === 'speculator' && bot.skills.speculator_siphon > 0 && Math.random() < 0.4) {
    options.speculatorSiphon = true;
  }

  amount = Math.max(0, Math.min(bot.chips, Math.floor(amount)));
  return { amount, options };
}

export function decideBotSpecialChoice(
  state: GameState,
  bot: PlayerState,
  pending: PendingDecision
): SpecialDecisionPayload {
  if (pending.type === 'PLUNDER_50') {
    const others = state.players
      .filter((p) => p.alive && p.id !== bot.id)
      .sort((a, b) => b.chips - a.chips);
    return { targetId: others[0]?.id };
  }
  if (pending.type === 'ARBITRATOR_TRANSFER') {
    const winnerIds = pending.remainingSettlementData.winnerIds ?? [];
    const ownerWinnerId = pending.remainingSettlementData.currentTargetWinnerId ?? winnerIds[0];
    const candidates = state.players
      .filter(
        (p) =>
          p.alive &&
          p.id !== bot.id &&
          (pending.card.type !== 'PLUNDER_50' || p.id !== ownerWinnerId)
      )
      .sort((a, b) => b.chips - a.chips);
    return { transferTargetId: candidates[0]?.id ?? null };
  }
  if (pending.type === 'ADVERSARY_MARKS') {
    const winnerIds = pending.remainingSettlementData.winnerIds ?? [];
    const isPositive =
      pending.card.category === 'positive_add' || pending.card.category === 'positive_mul';
    const advBid = state.roundActions.bids[bot.id] ?? 0;
    if (winnerIds.includes(bot.id) && isPositive) {
      if (bot.marks >= 3) return { adversaryMarkMode: 'boost_100' };
      if (bot.marks >= 1) return { adversaryMarkMode: 'boost_50' };
    } else {
      if (winnerIds.length > 0 && isPositive && bot.marks >= 2) {
        return { adversaryMarkMode: 'share_20' };
      }
      if (advBid > 0 && bot.marks >= 1) {
        return { adversaryMarkMode: 'refund_bid' };
      }
    }
    return { adversaryMarkMode: 'none' };
  }
  return {};
}

// ==================== LLM-Powered Decision Layer ====================

export function isBotLLMRunnable(config: BotLLMConfig): boolean {
  if (!config.enabled) return false;
  if (!config.baseUrl.trim() || !config.model.trim()) return false;
  const isLocal = /localhost|127\.0\.0\.1/i.test(config.baseUrl);
  return isLocal || Boolean(config.apiKey.trim());
}

function buildPublicAndSelfSnapshot(
  state: GameState,
  bot: PlayerState,
  intelSecret: IntelSecret | null,
  recentLogs: LogEntry[]
) {
  const roleMeta = bot.role ? ROLE_METAS[bot.role] : null;

  // Mix currentCard into unrevealed pool if bot hasn't peeked it (anti-cheat isolation)
  const unrevealed = [...state.deck];
  const canSeeCard =
    state.phase === 'settlement' ||
    state.phase === 'special_choice' ||
    Boolean(intelSecret?.peekedCard);
  if (state.currentCard && !canSeeCard) {
    unrevealed.push(state.currentCard);
  }
  const poolCounts: Record<string, number> = {};
  for (const c of unrevealed) {
    poolCounts[c.label] = (poolCounts[c.label] ?? 0) + 1;
  }

  const playersSummary = state.players.map((p) => ({
    id: p.id,
    seat: p.seat,
    nickname: p.nickname,
    isSelf: p.id === bot.id,
    alive: p.alive,
    eliminatedRound: p.eliminatedRound,
  }));

  const publicLogs = recentLogs
    .filter((l) => l.type !== 'host_audit')
    .slice(-12)
    .map((l) => `[R${l.round}] ${l.text}`);

  return {
    round: state.round,
    maxRounds: state.maxRounds,
    self: {
      id: bot.id,
      seat: bot.seat,
      nickname: bot.nickname,
      role: roleMeta
        ? {
            id: roleMeta.id,
            name: roleMeta.name,
            title: roleMeta.title,
            skills: roleMeta.skills.map((s) => ({
              key: s.key ?? null,
              name: s.name,
              type: s.type,
              description: s.description,
            })),
          }
        : null,
      chips: bot.chips,
      marks: bot.marks,
      remainingSkillUses: bot.skills,
      extraSkillUses: bot.extraSkillUses ?? 0,
      lastStealTargetId: bot.lastStealTargetId,
      lastGuardTargetId: bot.lastGuardTargetId,
    },
    intelSecret: intelSecret
      ? {
          peekedCard: intelSecret.peekedCard
            ? {
                type: intelSecret.peekedCard.type,
                label: intelSecret.peekedCard.label,
                description: intelSecret.peekedCard.description,
              }
            : null,
          probedPlayers: intelSecret.probedPlayers,
        }
      : null,
    remainingPoolCounts: poolCounts,
    discardedCards: state.discardedCards.map((c) => c.shortLabel),
    players: playersSummary,
    recentPublicLogs: publicLogs,
  };
}

export function buildSystemPrompt(
  customIdentityPrompt?: string,
  persona?: string
): string {
  const customPrefix = customIdentityPrompt?.trim()
    ? `${customIdentityPrompt.trim()}\n\n`
    : '';
  const personaLine = persona?.trim()
    ? `\n你的性格与打法风格：${persona.trim()}`
    : '';
  return `${customPrefix}你是多人心理博弈游戏《轮盘·命运筹码》中的一名 AI 玩家。
核心规则：
1. 共 ${15} 轮，每轮抽取 1 张命运卡（正增益如+15/+20/×2/×3/×5，负面如-10/-20/÷2，特殊如额外技能/掠夺50%）。第 1 轮固定为 +20。
2. 全支付暗拍：所有存活玩家同时秘密出价（>=0 整数，不能超过当前筹码）。出价最高者（平局则并列）赢得本轮卡牌效果；无论是否赢下卡牌，所有出价筹码都会被扣除（部分角色技能可例外）。
3. 筹码归零（<=0）立即破产淘汰；15 轮结束时存活且筹码最多者获胜。
4. 你只能看到公共信息与你自己的私有信息，必须严格遵守技能次数、冷却限制与筹码上限。${personaLine}
请只输出合法的 JSON 对象，不要包含额外解释文字。`;
}

export async function decideBotIntelActionsWithLLM(
  state: GameState,
  bot: PlayerState,
  config: BotLLMConfig,
  recentLogs: LogEntry[],
  customIdentityPrompt = ''
): Promise<{ decision: BotIntelDecision; telemetry: LLMDecisionTelemetry }> {
  const fallback = decideBotIntelActions(state, bot);
  if (!bot.alive || !isBotLLMRunnable(config)) {
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: null },
    };
  }

  // Only roles with pre-bid intel/target actions need an LLM call here
  const needsIntelCall =
    (bot.extraSkillUses ?? 0) > 0 ||
    (bot.role === 'clairvoyant' &&
      (bot.skills.clairvoyant_peek > 0 || bot.skills.clairvoyant_probe > 0)) ||
    bot.role === 'speculator' ||
    bot.role === 'enforcer';

  if (!needsIntelCall) {
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: null },
    };
  }

  const snapshot = buildPublicAndSelfSnapshot(state, bot, null, recentLogs);
  const userPrompt = `当前处于第 ${state.round} 轮【前置行动阶段】，请决定本轮的前置技能/目标选择。
游戏状态：
${JSON.stringify(snapshot)}

请返回如下格式的 JSON：
{
  "shouldPeek": boolean, // 仅当你是窥命师且 clairvoyant_peek > 0，或拥有额外技能机会时可为 true，否则 false
  "probeTargetId": string | null, // 仅当你是窥命师且 clairvoyant_probe > 0 时可填其他存活玩家 id，否则 null
  "stealTargetId": string | null, // 仅当你是投机者时可填其他存活玩家 id（不能等于 lastStealTargetId），否则 null
  "guardTargetId": string | null  // 仅当你是执筹官时可填任意存活玩家 id（含自己，但不能等于 lastGuardTargetId），否则 null
}`;

  try {
    const res = await callOpenAIJson<Record<string, unknown>>(
      config,
      buildSystemPrompt(customIdentityPrompt, config.persona),
      userPrompt
    );
    const data = res.data;
    const aliveIds = new Set(state.players.filter((p) => p.alive).map((p) => p.id));
    const aliveOtherIds = new Set(
      state.players.filter((p) => p.alive && p.id !== bot.id).map((p) => p.id)
    );

    const validated: BotIntelDecision = {
      shouldPeek:
        ((bot.role === 'clairvoyant' && bot.skills.clairvoyant_peek > 0) || (bot.extraSkillUses ?? 0) > 0) &&
        !state.roundActions.peekedBy?.includes(bot.id) &&
        data.shouldPeek === true,
      probeTargetId:
        bot.role === 'clairvoyant' &&
        bot.skills.clairvoyant_probe > 0 &&
        typeof data.probeTargetId === 'string' &&
        aliveOtherIds.has(data.probeTargetId) &&
        !state.roundActions.probedTargetIds.includes(data.probeTargetId)
          ? data.probeTargetId
          : null,
      stealTargetId:
        bot.role === 'speculator' &&
        typeof data.stealTargetId === 'string' &&
        aliveOtherIds.has(data.stealTargetId) &&
        data.stealTargetId !== bot.lastStealTargetId
          ? data.stealTargetId
          : null,
      guardTargetId:
        bot.role === 'enforcer' &&
        typeof data.guardTargetId === 'string' &&
        aliveIds.has(data.guardTargetId) &&
        data.guardTargetId !== bot.lastGuardTargetId
          ? data.guardTargetId
          : null,
    };

    return {
      decision: validated,
      telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LLM 调用失败';
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: msg },
    };
  }
}

export async function decideBotBidWithLLM(
  state: GameState,
  bot: PlayerState,
  config: BotLLMConfig,
  intelSecret: IntelSecret | null,
  recentLogs: LogEntry[],
  customIdentityPrompt = ''
): Promise<{ decision: BotBidDecision; telemetry: LLMDecisionTelemetry }> {
  const fallback = decideBotBid(state, bot);
  if (!bot.alive || bot.chips <= 0 || !isBotLLMRunnable(config)) {
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: null },
    };
  }

  const snapshot = buildPublicAndSelfSnapshot(state, bot, intelSecret, recentLogs);
  const userPrompt = `当前处于第 ${state.round} 轮【暗拍出价阶段】，请决定你的出价筹码数（0 到 ${bot.chips} 之间的整数）以及是否开启本轮特殊开关。
游戏状态：
${JSON.stringify(snapshot)}

请返回如下格式的 JSON：
{
  "amount": number, // 0 ~ ${bot.chips} 的整数
  "highRollerAllIn": boolean, // 仅豪赌客且 high_roller_all_in > 0 时可为 true（此时会自动出价全部筹码）
  "arbitratorCut": boolean, // 仅制衡者且 arbitrator_cut > 0 时可为 true
  "speculatorSiphon": boolean, // 仅投机者且 speculator_siphon > 0 时可为 true
  "say": string // 可选，一句简短的牌桌发言或心理战术（不超过40字，不想发言可填空字符串 ""）
}`;

  try {
    const res = await callOpenAIJson<Record<string, unknown>>(
      config,
      buildSystemPrompt(customIdentityPrompt, config.persona),
      userPrompt
    );
    const data = res.data;
    const options: BidSubmissionOptions = {};

    if (
      bot.role === 'high_roller' &&
      bot.skills.high_roller_all_in > 0 &&
      data.highRollerAllIn === true &&
      bot.chips > 0
    ) {
      options.highRollerAllIn = true;
    }
    if (
      bot.role === 'arbitrator' &&
      bot.skills.arbitrator_cut > 0 &&
      data.arbitratorCut === true
    ) {
      options.arbitratorCut = true;
    }
    if (
      bot.role === 'speculator' &&
      bot.skills.speculator_siphon > 0 &&
      data.speculatorSiphon === true
    ) {
      options.speculatorSiphon = true;
    }

    let amount =
      typeof data.amount === 'number' && Number.isFinite(data.amount)
        ? Math.floor(data.amount)
        : fallback.amount;
    if (options.highRollerAllIn) {
      amount = bot.chips;
    } else {
      amount = Math.max(0, Math.min(bot.chips, amount));
    }

    const say =
      typeof data.say === 'string' && data.say.trim()
        ? data.say.trim().slice(0, 80)
        : undefined;

    return {
      decision: { amount, options, say },
      telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LLM 调用失败';
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: msg },
    };
  }
}

export async function decideBotSpecialChoiceWithLLM(
  state: GameState,
  bot: PlayerState,
  pending: PendingDecision,
  config: BotLLMConfig,
  recentLogs: LogEntry[],
  customIdentityPrompt = ''
): Promise<{ decision: SpecialDecisionPayload; telemetry: LLMDecisionTelemetry }> {
  const fallback = decideBotSpecialChoice(state, bot, pending);
  if (!isBotLLMRunnable(config)) {
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: null },
    };
  }

  const snapshot = buildPublicAndSelfSnapshot(state, bot, null, recentLogs);
  let choiceSpec = '';
  if (pending.type === 'PLUNDER_50') {
    const others = state.players
      .filter((p) => p.alive && p.id !== bot.id)
      .map((p) => ({ id: p.id, seat: p.seat, nickname: p.nickname }));
    choiceSpec = `你触发了【掠夺50%】，请从以下存活玩家中选择 1 名作为目标: ${JSON.stringify(others)}。返回 {"targetId": "..."}`;
  } else if (pending.type === 'ARBITRATOR_TRANSFER') {
    const winnerIds = pending.remainingSettlementData.winnerIds ?? [];
    const ownerWinnerId = pending.remainingSettlementData.currentTargetWinnerId ?? winnerIds[0];
    const candidates = state.players
      .filter(
        (p) =>
          p.alive &&
          p.id !== bot.id &&
          (pending.card.type !== 'PLUNDER_50' || p.id !== ownerWinnerId)
      )
      .map((p) => ({ id: p.id, seat: p.seat, nickname: p.nickname }));
    choiceSpec = `你是制衡者，当前负面卡为 ${pending.card.label}，可转移给以下玩家之一（或填 null 不转移）: ${JSON.stringify(candidates)}。返回 {"transferTargetId": "..." | null}`;
  } else if (pending.type === 'ADVERSARY_MARKS') {
    choiceSpec = `你是逆命者，当前有 ${bot.marks} 个厄难印记，本轮卡牌为 ${pending.card.label}。可选 adversaryMarkMode: "boost_100" | "boost_50" | "share_20" | "refund_bid" | "none"。返回 {"adversaryMarkMode": "..."}`;
  }

  const userPrompt = `当前处于【特殊决策阶段】(${pending.type})：
${choiceSpec}
游戏状态：
${JSON.stringify(snapshot)}`;

  try {
    const res = await callOpenAIJson<Record<string, unknown>>(
      config,
      buildSystemPrompt(customIdentityPrompt, config.persona),
      userPrompt
    );
    const data = res.data;

    if (pending.type === 'PLUNDER_50') {
      const validIds = new Set(
        state.players.filter((p) => p.alive && p.id !== bot.id).map((p) => p.id)
      );
      const targetId =
        typeof data.targetId === 'string' && validIds.has(data.targetId)
          ? data.targetId
          : fallback.targetId;
      return {
        decision: { targetId },
        telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
      };
    }
    if (pending.type === 'ARBITRATOR_TRANSFER') {
      const winnerIds = pending.remainingSettlementData.winnerIds ?? [];
      const ownerWinnerId = pending.remainingSettlementData.currentTargetWinnerId ?? winnerIds[0];
      const validIds = new Set(
        state.players
          .filter(
            (p) =>
              p.alive &&
              p.id !== bot.id &&
              (pending.card.type !== 'PLUNDER_50' || p.id !== ownerWinnerId)
          )
          .map((p) => p.id)
      );
      const transferTargetId =
        data.transferTargetId === null
          ? null
          : typeof data.transferTargetId === 'string' && validIds.has(data.transferTargetId)
          ? data.transferTargetId
          : fallback.transferTargetId ?? null;
      return {
        decision: { transferTargetId },
        telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
      };
    }
    if (pending.type === 'ADVERSARY_MARKS') {
      const allowed = new Set(['boost_100', 'boost_50', 'share_20', 'refund_bid', 'none']);
      const mode =
        typeof data.adversaryMarkMode === 'string' && allowed.has(data.adversaryMarkMode)
          ? (data.adversaryMarkMode as SpecialDecisionPayload['adversaryMarkMode'])
          : fallback.adversaryMarkMode;
      return {
        decision: { adversaryMarkMode: mode },
        telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
      };
    }

    return {
      decision: fallback,
      telemetry: { usedLLM: true, latencyMs: res.latencyMs, error: null },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LLM 调用失败';
    return {
      decision: fallback,
      telemetry: { usedLLM: false, latencyMs: null, error: msg },
    };
  }
}
