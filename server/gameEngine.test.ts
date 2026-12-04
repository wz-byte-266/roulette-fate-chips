import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  beginSettlement,
  createInitialGameState,
  enterBiddingPhase,
  resolveSpecialDecision,
  setGuardTarget,
  setStealTarget,
  startGame,
  submitBid,
  usePeekSkill,
  useProbeSkill,
} from './gameEngine.js';
import { ALL_ROLES, createDeck, createInitialSkills } from './constants.js';
import { GameState, RoleId } from './types.js';

function makeReady7PlayerState(roleMap?: Partial<Record<number, RoleId>>): GameState {
  const base = createInitialGameState('TEST01', 'p1');
  base.players = ALL_ROLES.map((r, i) => ({
    id: `p${i + 1}`,
    socketId: `s${i + 1}`,
    nickname: `Player${i + 1}`,
    seat: i + 1,
    isBot: false,
    isHost: i === 0,
    connected: true,
    role: roleMap?.[i + 1] ?? r,
    chips: 20,
    alive: true,
    eliminatedRound: null,
    skills: createInitialSkills(),
    marks: r === 'adversary' ? 5 : 0,
    lastStealTargetId: null,
    lastGuardTargetId: null,
  }));
  const started = startGame(base).state;
  // Re-apply deterministic roles for testing
  if (roleMap) {
    started.players = started.players.map((p) => {
      const role = roleMap[p.seat] ?? p.role;
      return { ...p, role, marks: role === 'adversary' ? 5 : 0 };
    });
  } else {
    started.players = started.players.map((p, i) => ({
      ...p,
      role: ALL_ROLES[i],
      marks: ALL_ROLES[i] === 'adversary' ? 5 : 0,
    }));
  }
  return started;
}

describe('gameEngine (new rules)', () => {
  it('all-pay auction tie lets all tied highest bidders win the reward simultaneously', () => {
    let s = makeReady7PlayerState();
    assert.equal(s.phase, 'bidding');
    assert.equal(s.phaseEndsAt, null);
    s = submitBid(s, 'p1', 5).state; // profiteer bids 5
    s = submitBid(s, 'p2', 5).state; // high_roller bids 5
    const pre = beginSettlement(s);
    assert.equal(pre.state.pendingDecision?.type, 'ADVERSARY_MARKS');
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    const p4 = res.state.players.find((p) => p.id === 'p4')!; // arbitrator
    // Both p1 and p2 win +20: 20 - 5 + 20 = 35
    assert.equal(p1.chips, 35);
    assert.equal(p2.chips, 35);
    assert.equal(p4.chips, 25); // 20 + floor((5+5)*0.5)
    assert.equal(res.state.phaseEndsAt, null);
  });

  it('public logs hide winner identity and gained chips, and hide thief target', () => {
    let s = makeReady7PlayerState();
    s = setStealTarget(s, 'p5', 'p1'); // speculator steals p1
    s = submitBid(s, 'p2', 5).state; // high_roller wins +20
    const pre = beginSettlement(s);
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const allLogs = [...pre.logs, ...res.logs];
    const battleText = allLogs.filter((l) => l.type === 'battle').map((l) => l.text).join('\n');

    // Public log must mention 5 筹码 and 剩余筹码 +20, but NOT Player2 / 2号 / +20 实际收益
    assert.ok(battleText.includes('5 筹码'));
    assert.ok(battleText.includes('剩余筹码 +20'));
    assert.ok(!battleText.includes('Player2'));
    assert.ok(!battleText.includes('2号'));
    assert.ok(!battleText.includes('实际收益'));

    // Thief success log must be public, reveal stolen amount (2 筹码), without revealing Player1 / 1号
    assert.ok(battleText.includes('小偷作案成功'));
    assert.ok(battleText.includes('2 筹码'));
    assert.ok(!battleText.includes('Player1'));
    assert.ok(!battleText.includes('1号'));

    // Summary must not reveal winner
    assert.ok(res.state.lastRoundSummary?.includes('成交价：5 筹码'));
    assert.ok(!res.state.lastRoundSummary?.includes('Player2'));
  });

  it('tie on EXTRA_SKILL banks an opportunity for every winner to use another role’s skill', () => {
    let s = makeReady7PlayerState();
    s.currentCard = {
      id: 'c_extra',
      type: 'EXTRA_SKILL',
      label: '添加一次机会使用',
      shortLabel: '机会+1',
      category: 'special',
      description: '',
    };
    s = submitBid(s, 'p2', 5).state; // high_roller (has limited skill)
    s = submitBid(s, 'p3', 5).state; // clairvoyant (has limited skills)
    const settled = beginSettlement(s).state;
    assert.equal(settled.phase, 'settlement');
    assert.equal(settled.pendingDecision, null);
    assert.equal(settled.players.find((p) => p.id === 'p2')?.extraSkillUses, 1);
    assert.equal(settled.players.find((p) => p.id === 'p3')?.extraSkillUses, 1);

    const bidding = enterBiddingPhase(settled).state;
    bidding.currentCard = createDeck().find((card) => card.category === 'positive_add')!;
    const used = usePeekSkill(bidding, 'p2').state;
    assert.equal(used.players.find((p) => p.id === 'p2')?.extraSkillUses, 0);
    assert.equal(used.players.find((p) => p.id === 'p3')?.extraSkillUses, 1);
    assert.throws(() => useProbeSkill(used, 'p2', 'p3'), /剩余次数不足/);
    assert.doesNotThrow(() => usePeekSkill(used, 'p3'));

    assert.throws(() => submitBid(used, 'p3', 5, {
      highRollerAllIn: true,
      arbitratorCut: true,
    }), /额外技能机会不足/);

    const submitted = submitBid(used, 'p3', 0, { highRollerAllIn: true }).state;
    assert.equal(submitted.roundActions.bids.p3, submitted.players.find((p) => p.id === 'p3')?.chips);
    assert.equal(submitted.players.find((p) => p.id === 'p3')?.extraSkillUses, 1);
    const next = beginSettlement(submitted).state;
    assert.equal(next.players.find((p) => p.id === 'p3')?.extraSkillUses, 0);
  });

  it('high_roller passive 狂赌 boosts +20 by +60% (+32) when bid >= 10', () => {
    let s = makeReady7PlayerState();
    // Round 1 is fixed +20
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 10).state; // p2 is high_roller
    const pre = beginSettlement(s);
    assert.equal(pre.state.pendingDecision?.type, 'ADVERSARY_MARKS');
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    // 20 - 10 + floor(20 * 1.6) = 42
    assert.equal(p2.chips, 42);
    assert.equal(p2.skills.high_roller_all_in, 1);
  });

  it('high_roller 梭哈 bids all chips, refunds bid on win, and +100% gift without stacking 狂赌', () => {
    let s = makeReady7PlayerState();
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 0, { highRollerAllIn: true }).state; // forces 20
    const pre = beginSettlement(s);
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    // 20 (not deducted) + 20 * 2 = 60
    assert.equal(p2.chips, 60);
    assert.equal(p2.skills.high_roller_all_in, 0);
  });

  it('clairvoyant 探底 views chips and gains 20% without deducting target', () => {
    let s = makeReady7PlayerState();
    const res = useProbeSkill(s, 'p3', 'p1');
    const p3 = res.state.players.find((p) => p.id === 'p3')!;
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    assert.equal(res.gain, 4);
    assert.equal(p3.chips, 24);
    assert.equal(p1.chips, 20);
    assert.equal(p3.skills.clairvoyant_probe, 1);
  });

  it('arbitrator 平裁 deducts 30% of winner gain and speculator 截利 siphons 30%', () => {
    let s = makeReady7PlayerState();
    s = enterBiddingPhase(s).state;
    // p1 profiteer bids 0 -> +5 at end
    // p2 high_roller bids 5 (<10, no 狂赌) -> wins +20
    // p4 arbitrator checks 平裁 (-30% of 20 = -6) & gets 抽衡 (+2)
    // p5 speculator checks 截利 (30% of 20 = 6)
    s = submitBid(s, 'p2', 5).state;
    s = submitBid(s, 'p4', 0, { arbitratorCut: true }).state;
    s = submitBid(s, 'p5', 0, { speculatorSiphon: true }).state;
    const pre = beginSettlement(s);
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    const p4 = res.state.players.find((p) => p.id === 'p4')!;
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    // p2: 20 - 5 + 20 - 6 (平裁) - 6 (截利) = 23
    assert.equal(p2.chips, 23);
    assert.equal(p5.chips, 26);
    assert.equal(p4.chips, 22); // 20 + floor(5 * 0.5)
    assert.equal(p1.chips, 25); // 20 + 5 (复利)
  });

  it('enforcer 看管 catches speculator 偷盗, transfers 15 chips, and bankrupts if < 15', () => {
    let s = makeReady7PlayerState();
    s = setStealTarget(s, 'p5', 'p1');
    s = setGuardTarget(s, 'p7', 'p1');
    s = enterBiddingPhase(s).state;
    const res = beginSettlement(s);
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    const p7 = res.state.players.find((p) => p.id === 'p7')!;
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    assert.equal(p5.chips, 5); // 20 - 15
    assert.equal(p7.chips, 35); // 20 + 15
    assert.equal(p1.chips, 35); // 20 + 5 (复利) + 10 (无人出价)
    const caughtLog = res.logs.find((l) => l.text.includes('捕获'));
    assert.ok(caughtLog);
    assert.ok(!caughtLog.text.includes('Player1'));
    assert.ok(!caughtLog.text.includes('1号'));

    // Test bankruptcy when speculator has < 15 chips
    let s2 = makeReady7PlayerState();
    s2.players = s2.players.map((p) => (p.id === 'p5' ? { ...p, chips: 10 } : p));
    s2 = setStealTarget(s2, 'p5', 'p2');
    s2 = setGuardTarget(s2, 'p7', 'p2');
    s2 = enterBiddingPhase(s2).state;
    const res2 = beginSettlement(s2);
    const p5_2 = res2.state.players.find((p) => p.id === 'p5')!;
    const p7_2 = res2.state.players.find((p) => p.id === 'p7')!;
    const p1_2 = res2.state.players.find((p) => p.id === 'p1')!;
    assert.equal(p5_2.alive, false);
    assert.equal(p5_2.chips, 0);
    assert.equal(p7_2.chips, 30); // 20 + 10
    assert.equal(p1_2.chips, 55); // 20 + 5 (复利) + 10 (无人出价) + 20 (破产红利)
  });

  it('enforcer 筹衡 gains 20% of multiplier net gain', () => {
    let s = makeReady7PlayerState();
    s.currentCard = {
      id: 'c_mul5',
      type: 'MUL_5',
      label: '剩余筹码 ×5',
      shortLabel: '×5',
      category: 'positive_mul',
      value: 5,
      description: '',
    };
    s = enterBiddingPhase(s).state;
    // p2 bids 10 -> R = 10; ×5 with 狂赌(+60%) => effMul = 8 -> 80 (net gain 70)
    // enforcer 筹衡: 20% of 70 = 14
    s = submitBid(s, 'p2', 10).state;
    const pre = beginSettlement(s);
    const res = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'none' });
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    const p7 = res.state.players.find((p) => p.id === 'p7')!;
    assert.equal(p2.chips, 80);
    assert.equal(p7.chips, 34); // 20 + 14
  });

  it('arbitrator 转移 transfers negative card to another player', () => {
    let s = makeReady7PlayerState();
    s.currentCard = {
      id: 'c_sub20',
      type: 'SUB_20',
      label: '剩余筹码 -20',
      shortLabel: '-20',
      category: 'negative',
      value: 20,
      description: '',
    };
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p4', 5).state; // arbitrator wins -20
    const pre = beginSettlement(s);
    assert.equal(pre.state.phase, 'special_choice');
    assert.equal(pre.state.pendingDecision?.type, 'ARBITRATOR_TRANSFER');

    const fin = resolveSpecialDecision(pre.state, 'p4', { transferTargetId: 'p2' });
    const p4 = fin.state.players.find((p) => p.id === 'p4')!;
    const p2 = fin.state.players.find((p) => p.id === 'p2')!;
    const p1 = fin.state.players.find((p) => p.id === 'p1')!;
    assert.equal(p4.chips, 15); // 20 - 5, avoided -20
    assert.equal(p4.skills.arbitrator_transfer, 0);
    assert.equal(p2.chips, 0);
    assert.equal(p2.alive, false);
    assert.equal(p1.chips, 45); // 20 + 5 (复利) + 20 (破产红利)
    const battleText = fin.logs.filter((l) => l.type === 'battle').map((l) => l.text).join('\n');
    assert.ok(battleText.includes('2号'));
  });

  it('adversary starts with 5 marks and can spend 2 marks for 20% of another player positive gain', () => {
    let s = makeReady7PlayerState();
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 5).state; // p2 wins +20
    const pre = beginSettlement(s);
    assert.equal(pre.state.phase, 'special_choice');
    assert.equal(pre.state.pendingDecision?.type, 'ADVERSARY_MARKS');

    const fin = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'share_20' });
    const p2 = fin.state.players.find((p) => p.id === 'p2')!;
    const p6 = fin.state.players.find((p) => p.id === 'p6')!;
    assert.equal(p2.chips, 35); // 20 - 5 + 20 (not deducted)
    assert.equal(p6.chips, 24); // 20 + floor(20 * 0.2)
    assert.equal(p6.marks, 3); // 5 - 2
  });

  it('speculator 偷盗 settles last, after adversary all-in refund_bid', () => {
    let s = makeReady7PlayerState();
    s.players = s.players.map((p) => (p.id === 'p2' ? { ...p, chips: 30 } : p));
    s = setStealTarget(s, 'p5', 'p6'); // speculator steals from adversary
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 25).state; // p2 outbids p6
    s = submitBid(s, 'p6', 20).state; // adversary goes all-in (0 chips left after bid)

    const pre = beginSettlement(s);
    assert.equal(pre.state.phase, 'special_choice');
    assert.equal(pre.state.pendingDecision?.type, 'ADVERSARY_MARKS');

    const fin = resolveSpecialDecision(pre.state, 'p6', { adversaryMarkMode: 'refund_bid' });
    const p5 = fin.state.players.find((p) => p.id === 'p5')!;
    const p6 = fin.state.players.find((p) => p.id === 'p6')!;
    // p6 recovers 20 chips first, then p5 steals floor(20 * 0.1) = 2 chips
    assert.equal(p6.chips, 18);
    assert.equal(p6.alive, true);
    assert.equal(p6.marks, 4);
    assert.equal(p5.chips, 22);
  });

  it('refunds the adversary winning bid on a negative card', () => {
    let state = makeReady7PlayerState();
    state.currentCard = createDeck().find((card) => card.type === 'DIV_2')!;
    state = submitBid(state, 'p6', 6).state;
    const pending = beginSettlement(state).state;
    assert.equal(pending.pendingDecision?.type, 'ADVERSARY_MARKS');
    const result = resolveSpecialDecision(pending, 'p6', { adversaryMarkMode: 'refund_bid' });
    const adversary = result.state.players.find((player) => player.id === 'p6')!;
    assert.equal(adversary.chips, 13);
    assert.equal(adversary.marks, 4);
  });

  it('keeps cut and siphon charges when there is no positive gain to affect', () => {
    let state = makeReady7PlayerState();
    state.currentCard = createDeck().find((card) => card.type === 'DIV_2')!;
    state = submitBid(state, 'p2', 2).state;
    state = submitBid(state, 'p4', 0, { arbitratorCut: true }).state;
    state = submitBid(state, 'p5', 0, { speculatorSiphon: true }).state;
    const result = beginSettlement(state);
    assert.equal(result.state.players.find((player) => player.id === 'p4')?.skills.arbitrator_cut, 1);
    assert.equal(result.state.players.find((player) => player.id === 'p5')?.skills.speculator_siphon, 1);
  });

  it('createDeck matches the 16-card pool (1 remaining after 15 rounds)', () => {
    const deck = createDeck();
    assert.equal(deck.length, 16);
    assert.equal(deck[0].type, 'ADD_20');
    const rest = deck.slice(1);
    const count = (t: string) => rest.filter((c) => c.type === t).length;
    assert.equal(count('ADD_15'), 1);
    assert.equal(count('ADD_20'), 3);
    assert.equal(count('SUB_10'), 1);
    assert.equal(count('SUB_20'), 1);
    assert.equal(count('DIV_2'), 1);
    assert.equal(count('MUL_2'), 2);
    assert.equal(count('MUL_3'), 2);
    assert.equal(count('MUL_5'), 2);
    assert.equal(count('EXTRA_SKILL'), 1);
    assert.equal(count('PLUNDER_50'), 1);
  });
});
