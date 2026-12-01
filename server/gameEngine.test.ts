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
    marks: 0,
    lastStealTargetId: null,
    lastGuardTargetId: null,
  }));
  const started = startGame(base).state;
  // Re-apply deterministic roles for testing
  if (roleMap) {
    started.players = started.players.map((p) => ({
      ...p,
      role: roleMap[p.seat] ?? p.role,
    }));
  } else {
    started.players = started.players.map((p, i) => ({
      ...p,
      role: ALL_ROLES[i],
    }));
  }
  return started;
}

describe('gameEngine', () => {
  it('all-pay auction tie results in 流拍 and deducts all bids', () => {
    let s = makeReady7PlayerState();
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p1', 5).state; // profiteer bids 5
    s = submitBid(s, 'p2', 5).state; // high_roller bids 5
    const res = beginSettlement(s);
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    assert.equal(p1.chips, 15);
    assert.equal(p2.chips, 15);
    assert.ok(res.logs.some((l) => l.text.includes('流拍')));
  });

  it('high_roller 豪出 boosts +20 to +30 when bid >= 10', () => {
    let s = makeReady7PlayerState();
    // Round 1 is fixed +20
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 10, { highRollerBoost: true }).state; // p2 is high_roller
    const res = beginSettlement(s);
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    // 20 - 10 + 30 = 40
    assert.equal(p2.chips, 40);
    assert.equal(p2.skills.high_roller_boost, 1);
  });

  it('arbitrator 平裁 cuts +20 to +10 and speculator 截利 siphons 40%', () => {
    let s = makeReady7PlayerState();
    s = enterBiddingPhase(s).state;
    // p1 profiteer bids 0 -> +3 at end
    // p2 high_roller bids 10 without boost
    // p4 arbitrator checks 平裁
    // p5 speculator checks 截利
    s = submitBid(s, 'p2', 10).state;
    s = submitBid(s, 'p4', 0, { arbitratorCut: true }).state;
    s = submitBid(s, 'p5', 0, { speculatorSiphon: true }).state;
    const res = beginSettlement(s);
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    // +20 cut by 50% = +10; 40% of 10 = 4 transferred to speculator
    // p2: 20 - 10 + 10 - 4 = 16
    // p5: 20 + 4 = 24
    // p1: 20 + 3 = 23 (复利)
    assert.equal(p2.chips, 16);
    assert.equal(p5.chips, 24);
    assert.equal(p1.chips, 23);
  });

  it('enforcer 约束 catches speculator 偷盗 and penalizes 8 chips', () => {
    let s = makeReady7PlayerState();
    // p5 speculator steals p1; p7 enforcer guards p1
    s = setStealTarget(s, 'p5', 'p1');
    s = setGuardTarget(s, 'p7', 'p1');
    s = enterBiddingPhase(s).state;
    const res = beginSettlement(s);
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    assert.equal(p5.chips, 12); // 20 - 8
    assert.equal(p1.chips, 23); // 20 + 3 (复利)
    assert.ok(res.logs.some((l) => l.text.includes('抓获')));
  });

  it('speculator 偷盗 succeeds when unguarded and steals 10% floor', () => {
    let s = makeReady7PlayerState();
    // p5 steals p6 (adversary)
    s = setStealTarget(s, 'p5', 'p6');
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p6', 3).state; // p6 R = 17, 10% floor = 1
    // Note: p6 is highest bidder (3), wins +20
    const res = beginSettlement(s);
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    const p6 = res.state.players.find((p) => p.id === 'p6')!;
    assert.equal(p5.chips, 21); // 20 + 1
    // p6: 20 - 3 - 1 + 20 = 36, and got stolen from -> +1 mark!
    assert.equal(p6.chips, 36);
    assert.equal(p6.marks, 1);
  });

  it('enforcer 筹衡 gains 15% of multiplier net gain & speculator 截利 siphons 40% of total', () => {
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
    // p2 bids 10 -> R = 10; ×5 => 50 (net gain 40)
    // speculator 截利: 40% of 50 = 20 (equivalent to ×2)
    // enforcer 筹衡: 15% of net gain 40 = 6
    s = submitBid(s, 'p2', 10).state;
    s = submitBid(s, 'p5', 0, { speculatorSiphon: true }).state;
    const res = beginSettlement(s);
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    const p5 = res.state.players.find((p) => p.id === 'p5')!;
    const p7 = res.state.players.find((p) => p.id === 'p7')!;
    assert.equal(p2.chips, 30); // 50 - 20
    assert.equal(p5.chips, 40); // 20 + 20
    assert.equal(p7.chips, 26); // 20 + 6
  });

  it('profiteer 清场收益 +20 when another player goes bankrupt', () => {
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
    s = submitBid(s, 'p2', 20).state; // p2 all-in 20 -> 0 chips -> bankrupt!
    const res = beginSettlement(s);
    const p1 = res.state.players.find((p) => p.id === 'p1')!;
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    assert.equal(p2.alive, false);
    assert.equal(p2.chips, 0);
    // p1 profiteer: 20 + 3 (复利) + 20 (清场) = 43
    assert.equal(p1.chips, 43);
  });

  it('PLUNDER_50 special card pauses for decision and transfers 50%', () => {
    let s = makeReady7PlayerState();
    s.currentCard = {
      id: 'c_plunder',
      type: 'PLUNDER_50',
      label: '掠夺一人50%的筹码',
      shortLabel: '掠夺50%',
      category: 'special',
      description: '',
    };
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 5).state;
    const pre = beginSettlement(s);
    assert.equal(pre.state.phase, 'special_choice');
    assert.equal(pre.state.pendingDecision?.type, 'PLUNDER_50');

    const fin = resolveSpecialDecision(pre.state, 'p2', { targetId: 'p3' });
    const p2 = fin.state.players.find((p) => p.id === 'p2')!;
    const p3 = fin.state.players.find((p) => p.id === 'p3')!;
    // p3 had 20 -> loses 10 -> 10; p2 had 15 -> gains 10 -> 25
    assert.equal(p3.chips, 10);
    assert.equal(p2.chips, 25);
  });

  it('DIV_2 halves winner remaining chips and is in the random pool after round 1', () => {
    const deck = createDeck();
    assert.equal(deck[0].type, 'ADD_20');
    assert.ok(deck.slice(1).some((c) => c.type === 'DIV_2'));

    let s = makeReady7PlayerState();
    s.currentCard = {
      id: 'c_div2',
      type: 'DIV_2',
      label: '剩余筹码 ÷2',
      shortLabel: '÷2',
      category: 'negative',
      value: 2,
      description: '',
    };
    s = enterBiddingPhase(s).state;
    s = submitBid(s, 'p2', 5).state; // p2 remaining after bid = 15, floor(15 / 2) = 7
    const res = beginSettlement(s);
    const p2 = res.state.players.find((p) => p.id === 'p2')!;
    assert.equal(p2.chips, 7);
  });
});
