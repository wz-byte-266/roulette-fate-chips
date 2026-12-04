import { normalizeBaseUrl } from './botConfigStore.js';
import { BotLLMConfig } from './types.js';

export interface LLMCallResult<T> {
  data: T;
  latencyMs: number;
}

export function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  // Strip markdown code fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback: locate outermost { ... }
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = candidate.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(sliced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }

  throw new Error('模型返回内容不是有效的 JSON 对象');
}

async function sendChatCompletionRequest(
  config: BotLLMConfig,
  systemPrompt: string,
  userPrompt: string,
  useJsonFormat: boolean,
  timeoutMs: number
): Promise<{ content: string; latencyMs: number }> {
  const endpoint = `${normalizeBaseUrl(config.baseUrl)}/chat/completions`;
  const startedAt = Date.now();

  const body: Record<string, unknown> = {
    model: config.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: config.temperature ?? 0.4,
    max_tokens: 450,
  };
  if (useJsonFormat) {
    body.response_format = { type: 'json_object' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 240);
    try {
      const errJson = JSON.parse(text) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        detail = errJson.error.message;
      }
    } catch {
      // keep raw snippet
    }
    const err = new Error(`HTTP ${res.status}: ${detail}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }

  const json = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('模型响应缺少 choices[0].message.content');
  }

  return {
    content,
    latencyMs: Date.now() - startedAt,
  };
}

export async function callOpenAIJson<T extends Record<string, unknown>>(
  config: BotLLMConfig,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 15000
): Promise<LLMCallResult<T>> {
  let raw: { content: string; latencyMs: number };
  try {
    raw = await sendChatCompletionRequest(
      config,
      systemPrompt,
      userPrompt,
      true,
      timeoutMs
    );
  } catch (err) {
    const status = (err as Error & { status?: number })?.status;
    // Some OpenAI-compatible providers reject response_format=json_object with 400/422
    if (status === 400 || status === 422) {
      raw = await sendChatCompletionRequest(
        config,
        systemPrompt,
        userPrompt,
        false,
        timeoutMs
      );
    } else {
      throw err;
    }
  }

  const data = extractJsonObject(raw.content) as T;
  return {
    data,
    latencyMs: raw.latencyMs,
  };
}

export async function testBotLLMConnection(config: BotLLMConfig): Promise<{
  ok: true;
  latencyMs: number;
  model: string;
}> {
  if (!config.baseUrl.trim()) {
    throw new Error('请填写 API Base URL');
  }
  if (!config.model.trim()) {
    throw new Error('请填写模型名称 (model)');
  }
  const result = await callOpenAIJson<{ ok?: boolean }>(
    config,
    'You are a connectivity test assistant. Always reply with a JSON object.',
    'Reply with JSON: {"ok": true}',
    12000
  );
  return {
    ok: true,
    latencyMs: result.latencyMs,
    model: config.model,
  };
}
