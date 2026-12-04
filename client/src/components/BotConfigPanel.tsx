import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Loader2,
  Save,
  Sparkles,
  Wifi,
  XCircle,
} from 'lucide-react';
import { emitAck } from '../socket';
import { PlayerView } from '../types';

interface BotConfigPanelProps {
  players: PlayerView[];
  globalPrompt?: string | null;
  onError: (msg: string) => void;
}

interface DraftConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  persona: string;
  temperature: number;
}

export const BotConfigPanel: React.FC<BotConfigPanelProps> = ({
  players,
  globalPrompt,
  onError,
}) => {
  const bots = players.filter((p) => p.isBot);
  const [promptDraft, setPromptDraft] = useState(globalPrompt ?? '');
  const [promptSavedTip, setPromptSavedTip] = useState(false);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftConfig>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  useEffect(() => {
    setPromptDraft(globalPrompt ?? '');
  }, [globalPrompt]);

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const bot of bots) {
        if (!next[bot.id] && bot.llmStatus) {
          next[bot.id] = {
            enabled: bot.llmStatus.enabled,
            baseUrl: bot.llmStatus.baseUrl,
            apiKey: '',
            model: bot.llmStatus.model,
            persona: bot.llmStatus.persona,
            temperature: bot.llmStatus.temperature,
          };
        }
      }
      return next;
    });
  }, [bots.map((b) => `${b.id}:${b.llmStatus?.baseUrl}:${b.llmStatus?.model}`).join('|')]);

  const handleSaveGlobalPrompt = async () => {
    setSavingPrompt(true);
    setPromptSavedTip(false);
    try {
      await emitAck('host:updateGlobalBotPrompt', { prompt: promptDraft });
      setPromptSavedTip(true);
      setTimeout(() => setPromptSavedTip(false), 2500);
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存身份说明失败');
    } finally {
      setSavingPrompt(false);
    }
  };

  const getDraft = (bot: PlayerView): DraftConfig => {
    return (
      drafts[bot.id] ?? {
        enabled: bot.llmStatus?.enabled ?? false,
        baseUrl: bot.llmStatus?.baseUrl ?? 'https://api.openai.com/v1',
        apiKey: '',
        model: bot.llmStatus?.model ?? 'gpt-4o-mini',
        persona: bot.llmStatus?.persona ?? '',
        temperature: bot.llmStatus?.temperature ?? 0.4,
      }
    );
  };

  const updateDraft = (bot: PlayerView, patch: Partial<DraftConfig>) => {
    const cur = getDraft(bot);
    setDrafts((prev) => ({
      ...prev,
      [bot.id]: { ...cur, ...patch },
    }));
  };

  const buildPatchPayload = (draft: DraftConfig) => {
    const patch: Record<string, unknown> = {
      enabled: draft.enabled,
      baseUrl: draft.baseUrl,
      model: draft.model,
      persona: draft.persona,
      temperature: draft.temperature,
    };
    // Only send apiKey if user typed a new one; otherwise keep stored key on server
    if (draft.apiKey.trim()) {
      patch.apiKey = draft.apiKey.trim();
    }
    return patch;
  };

  const handleSave = async (bot: PlayerView) => {
    const draft = getDraft(bot);
    setBusyId(bot.id);
    try {
      await emitAck('host:updateBotConfig', {
        botId: bot.id,
        patch: buildPatchPayload(draft),
      });
      setDrafts((prev) => ({
        ...prev,
        [bot.id]: { ...draft, apiKey: '' },
      }));
      setTestMessages((prev) => ({
        ...prev,
        [bot.id]: { ok: true, text: '配置已保存（按座位记忆）' },
      }));
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleTest = async (bot: PlayerView) => {
    const draft = getDraft(bot);
    setBusyId(bot.id);
    setTestMessages((prev) => {
      const copy = { ...prev };
      delete copy[bot.id];
      return copy;
    });
    try {
      const res = (await emitAck('host:testBotConfig', {
        botId: bot.id,
        patch: buildPatchPayload(draft),
      })) as { latencyMs?: number; model?: string };
      setTestMessages((prev) => ({
        ...prev,
        [bot.id]: {
          ok: true,
          text: `连接成功 (${res.model ?? draft.model}, ${res.latencyMs ?? 0}ms)`,
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接失败';
      setTestMessages((prev) => ({
        ...prev,
        [bot.id]: { ok: false, text: msg },
      }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-inset border border-sky-500/25 rounded-xl p-3 space-y-3">
      {/* 房主自定义 Prompt 最前端身份说明 */}
      <div className="space-y-1.5 pb-2.5 border-b border-line">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-semibold text-amber-900">
            AI 身份说明（置于所有机器人 Prompt 最前端）
          </label>
          <span className="text-[11px] text-slate-600">
            房主自定义背景/参赛身份/总体指令
          </span>
        </div>
        <textarea
          rows={2}
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          placeholder="例如：你正在参加一场高规格的线下心理博弈锦标赛，请用真实牌手的思维权衡收益与风险……"
          className="w-full bg-surface border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-amber-500 resize-y"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={savingPrompt}
            onClick={handleSaveGlobalPrompt}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-900 text-xs font-semibold disabled:opacity-40 transition"
          >
            {savingPrompt ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Save className="w-3 h-3" />
            )}
            保存身份说明
          </button>
          {promptSavedTip && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
              <CheckCircle2 className="w-3 h-3" />
              已保存并生效
            </span>
          )}
        </div>
      </div>

      {bots.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
              <Cpu className="w-3.5 h-3.5" />
              <span>AI 机器人独立 OpenAI API 配置（按座位持久记忆）</span>
            </div>
            <span className="text-[11px] text-slate-600">
              未启用或调用失败时自动降级本地规则
            </span>
          </div>

          <div className="space-y-1.5">
        {bots.map((bot) => {
          const status = bot.llmStatus;
          const isOpen = expandedId === bot.id;
          const draft = getDraft(bot);
          const isBusy = busyId === bot.id;
          const testMsg = testMessages[bot.id];
          const isLocal = /localhost|127\.0\.0\.1/i.test(
            status?.baseUrl ?? draft.baseUrl
          );
          const activeLLM = Boolean(
            status?.enabled && (status.configured || isLocal)
          );

          return (
            <div
              key={bot.id}
              className="bg-surface border border-line rounded-lg overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : bot.id)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-inset transition"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Bot className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {bot.seat}号 {bot.nickname}
                  </span>
                  {activeLLM ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] text-emerald-900">
                      <Sparkles className="w-2.5 h-2.5" />
                      {status?.model}
                      {status?.lastLatencyMs != null &&
                        ` · ${status.lastLatencyMs}ms`}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600">
                      本地规则
                    </span>
                  )}
                  {status?.lastError && (
                    <span
                      title={status.lastError}
                      className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[10px] text-red-900 truncate max-w-[160px]"
                    >
                      报错: {status.lastError}
                    </span>
                  )}
                </div>
                {isOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="px-3 pb-3 pt-2 border-t border-line space-y-2.5 text-xs">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-700 font-medium">
                      启用该机器人的 LLM API 决策
                    </span>
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) =>
                        updateDraft(bot, { enabled: e.target.checked })
                      }
                      className="accent-sky-500"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Base URL（OpenAI 兼容）
                      </label>
                      <input
                        type="text"
                        value={draft.baseUrl}
                        onChange={(e) =>
                          updateDraft(bot, { baseUrl: e.target.value })
                        }
                        placeholder="https://api.openai.com/v1"
                        className="w-full bg-inset border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Model 模型名
                      </label>
                      <input
                        type="text"
                        value={draft.model}
                        onChange={(e) =>
                          updateDraft(bot, { model: e.target.value })
                        }
                        placeholder="gpt-4o-mini / deepseek-chat"
                        className="w-full bg-inset border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-1">
                        API Key
                        {status?.apiKeyHint
                          ? `（已保存 ${status.apiKeyHint}，留空则保持不变）`
                          : ''}
                      </label>
                      <input
                        type="password"
                        value={draft.apiKey}
                        onChange={(e) =>
                          updateDraft(bot, { apiKey: e.target.value })
                        }
                        placeholder={
                          status?.apiKeyHint
                            ? '留空保留当前 Key，或输入新 Key 覆盖'
                            : 'sk-...'
                        }
                        className="w-full bg-inset border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Temperature (0~2)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="2"
                        value={draft.temperature}
                        onChange={(e) =>
                          updateDraft(bot, {
                            temperature: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full bg-inset border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      性格/打法提示词（可选）
                    </label>
                    <input
                      type="text"
                      value={draft.persona}
                      onChange={(e) =>
                        updateDraft(bot, { persona: e.target.value })
                      }
                      placeholder="例如：激进心理战大师，喜欢虚张声势并在关键轮重注"
                      className="w-full bg-inset border border-line rounded-lg px-2.5 py-1.5 text-xs text-slate-950 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSave(bot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold text-xs disabled:opacity-40 transition"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        保存配置
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTest(bot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-line text-slate-800 text-xs disabled:opacity-40 transition"
                      >
                        <Wifi className="w-3.5 h-3.5" />
                        测试连接
                      </button>
                    </div>

                    {testMsg && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] ${
                          testMsg.ok ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {testMsg.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {testMsg.text}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
          </div>
        </>
      )}
    </div>
  );
};
