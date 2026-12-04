import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BotConfigStore, maskApiKey } from './botConfigStore.js';
import { extractJsonObject } from './llmClient.js';
import { buildSystemPrompt, decideBotBidWithLLM, isBotLLMRunnable } from './botAI.js';
import { createInitialGameState, startGame } from './gameEngine.js';
import { createInitialSkills } from './constants.js';

test('extractJsonObject parses plain JSON and fenced markdown JSON', () => {
  const a = extractJsonObject('{"amount": 5, "say": "test"}');
  assert.equal(a.amount, 5);
  assert.equal(a.say, 'test');

  const b = extractJsonObject('Here is the decision:\n```json\n{"ok": true, "n": 3}\n```');
  assert.equal(b.ok, true);
  assert.equal(b.n, 3);
});

test('BotConfigStore isolates per-seat config, masks keys, and persists to disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-cfg-test-'));
  const cfgPath = path.join(tmpDir, 'bots.config.json');

  const store = new BotConfigStore(cfgPath);
  store.updateConfig('bot_1', 1, {
    enabled: true,
    baseUrl: 'https://api.openai.com/v1/',
    apiKey: 'sk-1234567890abcdef',
    model: 'gpt-4o-mini',
    persona: '稳健',
  });
  store.updateConfig('bot_2', 2, {
    enabled: true,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-deepseek-xyz9999',
    model: 'deepseek-chat',
  });

  const view1 = store.getStatusView('bot_1', 1);
  const view2 = store.getStatusView('bot_2', 2);
  assert.equal(view1.baseUrl, 'https://api.openai.com/v1');
  assert.equal(view1.apiKeyHint, maskApiKey('sk-1234567890abcdef'));
  assert.equal(view1.model, 'gpt-4o-mini');
  assert.equal(view2.model, 'deepseek-chat');
  assert.notEqual(view1.apiKeyHint, view2.apiKeyHint);

  // Reload from disk with a new botId on the same seat
  const store2 = new BotConfigStore(cfgPath);
  const reloaded1 = store2.getConfig('bot_new_1', 1);
  assert.equal(reloaded1.apiKey, 'sk-1234567890abcdef');
  assert.equal(reloaded1.model, 'gpt-4o-mini');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('isBotLLMRunnable allows local endpoints without apiKey and requires key for remote', () => {
  assert.equal(
    isBotLLMRunnable({
      enabled: true,
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'qwen2.5:7b',
    }),
    true
  );
  assert.equal(
    isBotLLMRunnable({
      enabled: true,
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
    }),
    false
  );
});

test('decideBotBidWithLLM falls back cleanly to rule-based decision on network failure', async () => {
  let state = createInitialGameState('TEST', 'host');
  state.players = Array.from({ length: 7 }, (_, i) => ({
    id: `p${i + 1}`,
    socketId: null,
    nickname: `Bot${i + 1}`,
    seat: i + 1,
    isBot: true,
    isHost: false,
    connected: true,
    role: null,
    chips: 20,
    alive: true,
    eliminatedRound: null,
    skills: createInitialSkills(),
    marks: 0,
    lastStealTargetId: null,
    lastGuardTargetId: null,
  }));
  state = startGame(state).state;
  const bot = state.players[0];

  const { decision, telemetry } = await decideBotBidWithLLM(
    state,
    bot,
    {
      enabled: true,
      baseUrl: 'http://127.0.0.1:59999/v1',
      apiKey: '',
      model: 'non-existent',
    },
    null,
    []
  );

  assert.equal(telemetry.usedLLM, false);
  assert.ok(telemetry.error);
  assert.ok(decision.amount >= 0 && decision.amount <= bot.chips);
});

test('buildSystemPrompt places host custom identity prompt at the very beginning and BotConfigStore persists it', () => {
  const custom = '【最高指令】你是受邀参加秘密赌局的特邀嘉宾，必须用职业牌手的口吻思考。';
  const prompt = buildSystemPrompt(custom, '冷静算账');
  assert.ok(prompt.startsWith(custom));
  assert.ok(prompt.includes('你的性格与打法风格：冷静算账'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-global-prompt-'));
  const cfgPath = path.join(tmpDir, 'bots.config.json');
  const store = new BotConfigStore(cfgPath);
  store.setGlobalIdentityPrompt(custom);

  const store2 = new BotConfigStore(cfgPath);
  assert.equal(store2.getGlobalIdentityPrompt(), custom);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
