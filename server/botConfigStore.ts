import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotLLMConfig, BotLLMStatusView } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works both when running from server/ (tsx) and server/dist/ (node)
const SERVER_ROOT =
  path.basename(__dirname) === 'dist' ? path.resolve(__dirname, '..') : __dirname;
const CONFIG_FILE_PATH = path.join(SERVER_ROOT, 'bots.config.json');

export const DEFAULT_BOT_LLM_CONFIG: BotLLMConfig = {
  enabled: false,
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  persona: '',
  temperature: 0.4,
};

interface PersistedConfigFile {
  globalIdentityPrompt?: string;
  seats?: Record<string, Partial<BotLLMConfig>>;
}

interface RuntimeTelemetry {
  lastError: string | null;
  lastLatencyMs: number | null;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_BOT_LLM_CONFIG.baseUrl;
}

export class BotConfigStore {
  private globalIdentityPrompt = '';
  private seatConfigs = new Map<number, BotLLMConfig>();
  private botConfigs = new Map<string, BotLLMConfig>();
  private telemetry = new Map<string, RuntimeTelemetry>();

  constructor(private configPath: string = CONFIG_FILE_PATH) {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(this.configPath)) return;
      const raw = fs.readFileSync(this.configPath, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedConfigFile;
      if (parsed && typeof parsed.globalIdentityPrompt === 'string') {
        this.globalIdentityPrompt = parsed.globalIdentityPrompt.trim().slice(0, 2000);
      }
      if (parsed && parsed.seats && typeof parsed.seats === 'object') {
        for (const [seatKey, cfg] of Object.entries(parsed.seats)) {
          const seatNum = Number(seatKey);
          if (!Number.isInteger(seatNum) || seatNum < 1 || seatNum > 7) continue;
          this.seatConfigs.set(seatNum, this.mergeConfig(DEFAULT_BOT_LLM_CONFIG, cfg));
        }
      }
    } catch (err) {
      console.warn('[BotConfigStore] Failed to load bots.config.json:', err);
    }
  }

  private saveToDisk() {
    try {
      const seats: Record<string, BotLLMConfig> = {};
      for (const [seat, cfg] of Array.from(this.seatConfigs.entries()).sort(
        (a, b) => a[0] - b[0]
      )) {
        seats[String(seat)] = cfg;
      }
      fs.writeFileSync(
        this.configPath,
        JSON.stringify(
          {
            globalIdentityPrompt: this.globalIdentityPrompt,
            seats,
          },
          null,
          2
        ),
        'utf-8'
      );
    } catch (err) {
      console.warn('[BotConfigStore] Failed to save bots.config.json:', err);
    }
  }

  private mergeConfig(
    base: BotLLMConfig,
    patch: Partial<BotLLMConfig>
  ): BotLLMConfig {
    const nextKey =
      patch.apiKey !== undefined ? patch.apiKey.trim() : base.apiKey;
    const nextModel =
      patch.model !== undefined ? patch.model.trim() : base.model;
    const nextBaseUrl =
      patch.baseUrl !== undefined
        ? normalizeBaseUrl(patch.baseUrl)
        : base.baseUrl;
    const nextTemp =
      typeof patch.temperature === 'number' && Number.isFinite(patch.temperature)
        ? Math.max(0, Math.min(2, patch.temperature))
        : (base.temperature ?? 0.4);

    return {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : base.enabled,
      baseUrl: nextBaseUrl,
      apiKey: nextKey,
      model: nextModel || DEFAULT_BOT_LLM_CONFIG.model,
      persona:
        patch.persona !== undefined ? patch.persona.trim() : (base.persona ?? ''),
      temperature: nextTemp,
    };
  }

  public getGlobalIdentityPrompt(): string {
    return this.globalIdentityPrompt;
  }

  public setGlobalIdentityPrompt(prompt: string): string {
    this.globalIdentityPrompt = prompt.trim().slice(0, 2000);
    this.saveToDisk();
    return this.globalIdentityPrompt;
  }

  public getConfig(botId: string, seat: number): BotLLMConfig {
    const byId = this.botConfigs.get(botId);
    if (byId) return byId;
    const bySeat = this.seatConfigs.get(seat);
    if (bySeat) {
      this.botConfigs.set(botId, bySeat);
      return bySeat;
    }
    return { ...DEFAULT_BOT_LLM_CONFIG };
  }

  public updateConfig(
    botId: string,
    seat: number,
    patch: Partial<BotLLMConfig>
  ): BotLLMConfig {
    const current = this.getConfig(botId, seat);
    // Keep existing apiKey if patch.apiKey is omitted or empty-masked placeholder
    const sanitizedPatch = { ...patch };
    if (sanitizedPatch.apiKey === undefined) {
      delete sanitizedPatch.apiKey;
    }
    const merged = this.mergeConfig(current, sanitizedPatch);
    this.botConfigs.set(botId, merged);
    this.seatConfigs.set(seat, merged);
    this.telemetry.set(botId, { lastError: null, lastLatencyMs: null });
    this.saveToDisk();
    return merged;
  }

  public recordTelemetry(
    botId: string,
    lastError: string | null,
    lastLatencyMs: number | null
  ) {
    this.telemetry.set(botId, { lastError, lastLatencyMs });
  }

  public getStatusView(botId: string, seat: number): BotLLMStatusView {
    const cfg = this.getConfig(botId, seat);
    const tel = this.telemetry.get(botId) ?? {
      lastError: null,
      lastLatencyMs: null,
    };
    const configured = Boolean(cfg.baseUrl && cfg.model && cfg.apiKey);
    return {
      enabled: cfg.enabled,
      configured,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      apiKeyHint: maskApiKey(cfg.apiKey),
      persona: cfg.persona ?? '',
      temperature: cfg.temperature ?? 0.4,
      lastError: tel.lastError,
      lastLatencyMs: tel.lastLatencyMs,
    };
  }
}
