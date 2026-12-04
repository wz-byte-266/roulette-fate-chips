export type RoleId =
  | 'profiteer'   // 逐利者
  | 'high_roller' // 豪客
  | 'clairvoyant' // 窥命师
  | 'arbitrator'  // 制衡者
  | 'speculator'  // 投机者（小偷）
  | 'adversary'   // 逆命者
  | 'enforcer';   // 执筹官（保安）

export type CardType =
  | 'ADD_15'
  | 'ADD_20'
  | 'SUB_10'
  | 'SUB_20'
  | 'DIV_2'
  | 'MUL_2'
  | 'MUL_3'
  | 'MUL_5'
  | 'EXTRA_SKILL'
  | 'PLUNDER_50';

export type CardCategory = 'positive_add' | 'positive_mul' | 'negative' | 'special';

export interface CardDef {
  id: string;
  type: CardType;
  label: string;
  shortLabel: string;
  category: CardCategory;
  value?: number; // for ADD/SUB/MUL
  description: string;
}

export type GamePhase =
  | 'lobby'          // 大厅等待
  | 'bidding'        // 行动与暗拍阶段（合并情报与出价，无时间限制，主持人手动推进）
  | 'special_choice' // 特殊卡/弹窗选择
  | 'settlement'     // 结算播报展示
  | 'finished';      // 游戏结束

export type ViewMode = 'player' | 'host' | 'spectator';

export type SkillKey =
  | 'high_roller_all_in'  // 梭哈 (1)
  | 'clairvoyant_peek'    // 洞悉 (3)
  | 'clairvoyant_probe'   // 探底 (2)
  | 'arbitrator_cut'      // 平裁 (1)
  | 'arbitrator_transfer' // 转移 (1)
  | 'speculator_siphon';  // 截利 (1)

export interface SkillUses {
  high_roller_all_in: number;
  clairvoyant_peek: number;
  clairvoyant_probe: number;
  arbitrator_cut: number;
  arbitrator_transfer: number;
  speculator_siphon: number;
}

export interface PlayerState {
  id: string;
  socketId: string | null;
  nickname: string;
  seat: number; // 1..7
  isBot: boolean;
  isHost: boolean;
  connected: boolean;

  role: RoleId | null;
  chips: number;
  alive: boolean;
  eliminatedRound: number | null;

  skills: SkillUses;
  extraSkillUses?: number;
  marks: number; // 逆命者【厄难印记】

  // Cooldown tracking: cannot target same player two rounds in a row
  lastStealTargetId: string | null;
  lastGuardTargetId: string | null;
}

export interface RoundActions {
  // Phase 1 targets
  stealTargetId: string | null;
  guardTargetId: string | null;
  peekedBy?: string[];
  probedBy?: Record<string, string[]>;
  bidSkillPlayers?: Partial<Record<"highRollerAllIn" | "arbitratorCut" | "speculatorSiphon", string[]>>;
  peekedThisRound: boolean;
  probedTargetIds: string[]; // 窥命师本轮探底过的玩家

  // Phase 2 bids & toggles
  bids: Record<string, number>; // playerId -> amount (>= 0)
  bidSubmitted: Record<string, boolean>;

  highRollerAllIn: boolean;
  arbitratorCut: boolean;
  speculatorSiphon: boolean;
}

export type PendingModalType =
  | 'PLUNDER_50'
  | 'ARBITRATOR_TRANSFER'
  | 'ADVERSARY_MARKS';

export type AdversaryMarkMode = 'none' | 'boost_100' | 'boost_50' | 'refund_bid' | 'share_20';

export interface PendingDecision {
  playerId: string;
  type: PendingModalType;
  card: CardDef;
  plunderOriginalTargetId?: string;
  // Remaining context needed to resume settlement
  remainingSettlementData: {
    winnerIds: string[];
    highestBid: number;
    stolenOccurredOnAdversary: boolean;
    plunderTargetId?: string;
    currentTargetWinnerId?: string;
    pendingWinnerQueue?: string[];
    negativeTransferTargets?: Record<string, string>;
    plunderTargets?: Record<string, string>;
    arbitratorTransferredPlunders?: Record<string, string>;
  };
}

export interface RoomSettings {
  hostPlays: boolean;
  spectatorGodView: boolean;
  lockPrivateChatInBidding: boolean;
  anonymousAuctionWinner: boolean;
  intelDurationSec: number;
  biddingDurationSec: number;
  specialChoiceDurationSec: number;
  settlementDurationSec: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  round: number;
  type: 'public' | 'battle' | 'whisper_notice' | 'host_audit' | 'system';
  text: string;
}

export interface PrivateBill {
  round: number;
  lines: string[];
  startChips: number;
  endChips: number;
}

export interface PrivateMessage {
  id: string;
  fromId: string;
  fromName: string;
  fromSeat: number;
  toId: string;
  toName: string;
  toSeat: number;
  text: string;
  timestamp: number;
}

export interface IntelSecret {
  round: number;
  peekedCard?: CardDef;
  probedPlayers: Array<{
    playerId: string;
    nickname: string;
    seat: number;
    chips: number;
  }>;
}

export interface GameState {
  roomCode: string;
  hostId: string;
  phase: GamePhase;
  round: number; // 0 in lobby, 1..15 in game
  maxRounds: number;
  paused: boolean;
  phaseEndsAt: number | null; // epoch ms
  remainingSecondsWhenPaused: number | null;

  settings: RoomSettings;
  players: PlayerState[]; // up to 7
  spectators: Array<{ id: string; socketId: string | null; nickname: string; connected: boolean }>;

  deck: CardDef[];       // remaining unplayed cards (drawn from front)
  currentCard: CardDef | null;
  discardedCards: CardDef[];

  roundActions: RoundActions;
  pendingDecision: PendingDecision | null;

  winnerIds: string[];
  lastRoundSummary: string | null;
}

export interface BotLLMConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  persona?: string;
  temperature?: number;
}

export interface BotLLMStatusView {
  enabled: boolean;
  configured: boolean;
  baseUrl: string;
  model: string;
  apiKeyHint: string;
  persona: string;
  temperature: number;
  lastError: string | null;
  lastLatencyMs: number | null;
}

export interface RoleMeta {
  id: RoleId;
  name: string;
  shortName: string;
  title: string;
  skills: Array<{
    key?: SkillKey;
    name: string;
    type: 'passive' | 'active';
    maxUses?: number;
    phase?: 'bidding' | 'settlement';
    description: string;
  }>;
}
