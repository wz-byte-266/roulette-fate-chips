export type RoleId =
  | 'profiteer'
  | 'high_roller'
  | 'clairvoyant'
  | 'arbitrator'
  | 'speculator'
  | 'adversary'
  | 'enforcer';

export type GamePhase =
  | 'lobby'
  | 'bidding'
  | 'special_choice'
  | 'settlement'
  | 'finished';

export type ViewMode = 'player' | 'host' | 'spectator';

export type SkillKey =
  | 'high_roller_all_in'
  | 'clairvoyant_peek'
  | 'clairvoyant_probe'
  | 'arbitrator_cut'
  | 'arbitrator_transfer'
  | 'speculator_siphon';

export type SkillUses = Record<SkillKey, number>;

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

export interface CardDef {
  id?: string;
  type: string;
  label: string;
  shortLabel: string;
  category: 'positive_add' | 'positive_mul' | 'negative' | 'special';
  value?: number;
  description?: string;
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

export interface PlayerView {
  id: string;
  nickname: string;
  seat: number;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  alive: boolean;
  eliminatedRound: number | null;
  bidSubmitted: boolean;
  role: RoleId | null;
  roleMeta: RoleMeta | null;
  chips: number | null;
  skills: SkillUses | null;
  extraSkillUses: number | null;
  marks: number | null;
  submittedBid: number | null;
  lastStealTargetId: string | null;
  lastGuardTargetId: string | null;
  llmStatus?: BotLLMStatusView | null;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  round: number;
  type: 'public' | 'battle' | 'whisper_notice' | 'host_audit' | 'system';
  text: string;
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

export interface PrivateBill {
  round: number;
  lines: string[];
  startChips: number;
  endChips: number;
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

export type AdversaryMarkMode = 'none' | 'boost_100' | 'boost_50' | 'refund_bid' | 'share_20';

export interface PendingDecision {
  playerId: string;
  type: 'PLUNDER_50' | 'ARBITRATOR_TRANSFER' | 'ADVERSARY_MARKS';
  card: CardDef;
  plunderOriginalTargetId?: string;
  remainingSettlementData?: {
    winnerIds?: string[];
    highestBid: number;
    stolenOccurredOnAdversary: boolean;
    plunderTargetId?: string;
    currentTargetWinnerId?: string;
  };
}

export interface ClientRoomState {
  roomCode: string;
  viewerId: string;
  mode: ViewMode;
  isHost: boolean;
  isGodView: boolean;
  phase: GamePhase;
  round: number;
  maxRounds: number;
  paused: boolean;
  phaseEndsAt: number | null;
  remainingSecondsWhenPaused: number | null;
  settings: RoomSettings;
  players: PlayerView[];
  spectators: Array<{ id: string; nickname: string; connected: boolean }>;
  remainingPool: CardDef[];
  currentCard: CardDef | null;
  discardedCards: CardDef[];
  logs: LogEntry[];
  privateThreads: Record<string, PrivateMessage[]>;
  allPrivateThreads: Array<{
    convKey: string;
    title: string;
    messages: PrivateMessage[];
  }> | null;
  myIntelSecret: IntelSecret | null;
  myBills: PrivateBill[];
  myRoundSelection: {
    stealTargetId: string | null;
    guardTargetId: string | null;
    highRollerAllIn: boolean;
    arbitratorCut: boolean;
    speculatorSiphon: boolean;
  } | null;
  pendingDecision: PendingDecision | null;
  pendingPlayerId: string | null;
  hostActionsView: {
    stealTargetId: string | null;
    guardTargetId: string | null;
    highRollerAllIn: boolean;
    arbitratorCut: boolean;
    speculatorSiphon: boolean;
  } | null;
  botGlobalPrompt?: string | null;
  winnerIds: string[];
  lastRoundSummary: string | null;
}

export const SKILL_NAMES: Record<SkillKey, string> = {
  high_roller_all_in: '梭哈',
  clairvoyant_peek: '洞悉',
  clairvoyant_probe: '探底',
  arbitrator_cut: '平裁',
  arbitrator_transfer: '转移',
  speculator_siphon: '截利',
};
