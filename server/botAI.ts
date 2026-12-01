import { getLimitedSkillKeysForRole } from './constants.js';
import {
  BidSubmissionOptions,
  SpecialDecisionPayload,
} from './gameEngine.js';
import { GameState, PendingDecision, PlayerState } from './types.js';

export function decideBotIntelActions(
  state: GameState,
  bot: PlayerState
): {
  shouldPeek: boolean;
  probeTargetId: string | null;
  stealTargetId: string | null;
  guardTargetId: string | null;
} {
  const result = {
    shouldPeek: false,
    probeTargetId: null as string | null,
    stealTargetId: null as string | null,
    guardTargetId: null as string | null,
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

  if (bot.role === 'speculator' && bot.skills.speculator_steal > 0) {
    const candidates = aliveOthers.filter((p) => p.id !== bot.lastStealTargetId);
    if (candidates.length > 0 && Math.random() < 0.75) {
      // Prefer richer targets
      const sorted = [...candidates].sort((a, b) => b.chips - a.chips);
      const pickPool = sorted.slice(0, Math.min(3, sorted.length));
      result.stealTargetId = pickPool[Math.floor(Math.random() * pickPool.length)].id;
    }
  }

  if (bot.role === 'enforcer' && bot.skills.enforcer_guard > 0) {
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
    if (Math.random() < 0.45) {
      amount = 0; // Trigger 复利 +3
    } else {
      amount = 1 + Math.floor(Math.random() * Math.min(bot.chips, 8));
    }
  } else if (
    bot.role === 'high_roller' &&
    bot.skills.high_roller_boost > 0 &&
    bot.chips >= 10 &&
    Math.random() < 0.45
  ) {
    amount = 10 + Math.floor(Math.random() * Math.min(bot.chips - 10 + 1, 7));
    options.highRollerBoost = true;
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
    if (bot.skills.arbitrator_negate > 0) {
      options.arbitratorNegateAuto = true;
    }
  }

  if (bot.role === 'speculator' && bot.skills.speculator_siphon > 0 && Math.random() < 0.4) {
    options.speculatorSiphon = true;
  }

  if (bot.role === 'adversary' && bot.marks > 0 && amount >= 4) {
    options.adversaryMarksToSpend = Math.min(bot.marks, 2);
  }

  amount = Math.max(0, Math.min(bot.chips, Math.floor(amount)));
  return { amount, options };
}

export function decideBotSpecialChoice(
  state: GameState,
  bot: PlayerState,
  pending: PendingDecision
): SpecialDecisionPayload {
  if (pending.type === 'EXTRA_SKILL') {
    const keys = getLimitedSkillKeysForRole(bot.role);
    return { skillKey: keys[0] };
  }
  if (pending.type === 'PLUNDER_50') {
    const others = state.players
      .filter((p) => p.alive && p.id !== bot.id)
      .sort((a, b) => b.chips - a.chips);
    return { targetId: others[0]?.id };
  }
  if (pending.type === 'ARBITRATOR_NEGATE') {
    return { negate: true };
  }
  if (pending.type === 'ADVERSARY_MARKS') {
    return { marksToSpend: Math.min(bot.marks, 2) };
  }
  return {};
}
