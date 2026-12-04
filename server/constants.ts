import { CardDef, RoleId, RoleMeta, RoomSettings, SkillKey, SkillUses } from './types.js';

export const INITIAL_CHIPS = 20;
export const MAX_ROUNDS = 15;
export const MAX_PLAYERS = 7;

export const DEFAULT_SETTINGS: RoomSettings = {
  hostPlays: false,
  spectatorGodView: false,
  lockPrivateChatInBidding: false,
  anonymousAuctionWinner: true,
  intelDurationSec: 0,
  biddingDurationSec: 0,
  specialChoiceDurationSec: 0,
  settlementDurationSec: 0,
};

export const ROLE_METAS: Record<RoleId, RoleMeta> = {
  profiteer: {
    id: 'profiteer',
    name: '逐利者',
    shortName: '逐利者',
    title: '极致理性，只吃稳定收益，稳中求胜',
    skills: [
      {
        name: '复利',
        type: 'passive',
        phase: 'settlement',
        description: '未参与出价（出价 0），本轮结算结束时额外获得 5 筹码。',
      },
      {
        name: '冷场红利',
        type: 'passive',
        phase: 'settlement',
        description: '当轮无人出价，你额外获得 10 筹码。',
      },
      {
        name: '破产红利',
        type: 'passive',
        phase: 'settlement',
        description: '每当一名其他玩家破产，你额外获得 20 筹码。',
      },
    ],
  },
  high_roller: {
    id: 'high_roller',
    name: '豪赌客',
    shortName: '豪赌客',
    title: '高风险高回报，专抢高倍率馈赠',
    skills: [
      {
        name: '狂赌',
        type: 'passive',
        phase: 'settlement',
        description: '你单轮出价 ≥ 10 时，若拿下本轮馈赠，正向收益额外 +60%。',
      },
      {
        key: 'high_roller_all_in',
        name: '梭哈',
        type: 'active',
        maxUses: 1,
        phase: 'bidding',
        description: '1次，出价所有筹码，若你拿下本轮馈赠：不扣除你的筹码，本轮馈赠收益额外 +100%（翻倍），不可与【狂赌】叠加。',
      },
    ],
  },
  clairvoyant: {
    id: 'clairvoyant',
    name: '窥命师',
    shortName: '窥命师',
    title: '掌控信息差，看透局势',
    skills: [
      {
        key: 'clairvoyant_peek',
        name: '洞悉',
        type: 'active',
        maxUses: 3,
        phase: 'bidding',
        description: '3次，前置阶段发动，可以私密查看本轮的随机馈赠效果。',
      },
      {
        key: 'clairvoyant_probe',
        name: '探底',
        type: 'active',
        maxUses: 2,
        phase: 'bidding',
        description: '2次，查看一名玩家的剩余筹码，可以额外获得他 20% 的筹码，他的筹码不会扣除。',
      },
    ],
  },
  arbitrator: {
    id: 'arbitrator',
    name: '制衡者',
    shortName: '制衡者',
    title: '平衡局势，克制顶级爆发',
    skills: [
      {
        name: '抽衡',
        type: 'passive',
        phase: 'settlement',
        description: '每轮出价结束后，你可以收获其他玩家总出价筹码的 50%。',
      },
      {
        key: 'arbitrator_cut',
        name: '平裁',
        type: 'active',
        maxUses: 1,
        phase: 'bidding',
        description: '1次，指定本轮收益者强制扣除 30% 本轮收益。',
      },
      {
        key: 'arbitrator_transfer',
        name: '转移',
        type: 'active',
        maxUses: 1,
        phase: 'settlement',
        description: '1次，将这次的负面馈赠（包括隐藏馈赠掠夺卡）转移给一名玩家。',
      },
    ],
  },
  speculator: {
    id: 'speculator',
    name: '投机者',
    shortName: '小偷',
    title: '极致低价套利、暗捡别人收益',
    skills: [
      {
        key: 'speculator_siphon',
        name: '截利',
        type: 'active',
        maxUses: 1,
        phase: 'bidding',
        description: '1次，你可以锁定本轮获得收益的玩家，偷取他获得效果筹码的 30%。',
      },
      {
        name: '偷盗',
        type: 'active',
        phase: 'bidding',
        description: '每轮可以选择一人偷取 10% 筹码，不能连续两轮偷同一名玩家。',
      },
    ],
  },
  adversary: {
    id: 'adversary',
    name: '逆命者',
    shortName: '逆命者',
    title: '破局的输家',
    skills: [
      {
        name: '印记',
        type: 'passive',
        phase: 'settlement',
        description: '开局就拥有 5 枚印记，不可叠加。消耗3枚：本次收益+100%（翻倍）；消耗1枚（二选一）：①本次馈赠收益+50% 或 ②挽回本轮出价损失的筹码；消耗2枚：获得不属于自己馈赠的 20% 收益（对方不扣除）。',
      },
    ],
  },
  enforcer: {
    id: 'enforcer',
    name: '执筹官',
    shortName: '保安',
    title: '筹码秩序的守望者，维护博弈的秩序',
    skills: [
      {
        name: '筹衡',
        type: 'passive',
        phase: 'settlement',
        description: '每当有人拿到馈赠（×2、×3、×5）结算后：你获得对方本次馈赠收益 20% 筹码。',
      },
      {
        name: '看管',
        type: 'active',
        phase: 'bidding',
        description: '每轮可以指定一名玩家进行看管（不能连续两轮看管同一人）。1. 被看管目标不会被偷筹码；2. 捕获偷盗者时，偷盗者扣除 15 枚筹码给你，不足 15 直接破产。',
      },
    ],
  },
};

export const ALL_ROLES: RoleId[] = [
  'profiteer',
  'high_roller',
  'clairvoyant',
  'arbitrator',
  'speculator',
  'adversary',
  'enforcer',
];

export function createInitialSkills(): SkillUses {
  return {
    high_roller_all_in: 1,
    clairvoyant_peek: 3,
    clairvoyant_probe: 2,
    arbitrator_cut: 1,
    arbitrator_transfer: 1,
    speculator_siphon: 1,
  };
}

export function getLimitedSkillKeysForRole(role: RoleId | null): SkillKey[] {
  if (!role) return [];
  return ROLE_METAS[role].skills
    .map((s) => s.key)
    .filter((k): k is SkillKey => Boolean(k));
}

export const SKILL_LABELS: Record<SkillKey, string> = {
  high_roller_all_in: '梭哈',
  clairvoyant_peek: '洞悉',
  clairvoyant_probe: '探底',
  arbitrator_cut: '平裁',
  arbitrator_transfer: '转移',
  speculator_siphon: '截利',
};

function makeCard(id: string, type: CardDef['type']): CardDef {
  switch (type) {
    case 'ADD_15':
      return { id, type, label: '剩余筹码 +15', shortLabel: '+15', category: 'positive_add', value: 15, description: '获胜者剩余筹码增加 15 枚' };
    case 'ADD_20':
      return { id, type, label: '剩余筹码 +20', shortLabel: '+20', category: 'positive_add', value: 20, description: '获胜者剩余筹码增加 20 枚' };
    case 'SUB_10':
      return { id, type, label: '剩余筹码 -10', shortLabel: '-10', category: 'negative', value: 10, description: '获胜者剩余筹码扣除 10 枚' };
    case 'SUB_20':
      return { id, type, label: '剩余筹码 -20', shortLabel: '-20', category: 'negative', value: 20, description: '获胜者剩余筹码扣除 20 枚' };
    case 'DIV_2':
      return { id, type, label: '剩余筹码 ÷2', shortLabel: '÷2', category: 'negative', value: 2, description: '获胜者扣费后剩余筹码减半（向下取整）' };
    case 'MUL_2':
      return { id, type, label: '剩余筹码 ×2', shortLabel: '×2', category: 'positive_mul', value: 2, description: '获胜者扣费后剩余筹码翻倍（×2）' };
    case 'MUL_3':
      return { id, type, label: '剩余筹码 ×3', shortLabel: '×3', category: 'positive_mul', value: 3, description: '获胜者扣费后剩余筹码翻三倍（×3）' };
    case 'MUL_5':
      return { id, type, label: '剩余筹码 ×5', shortLabel: '×5', category: 'positive_mul', value: 5, description: '获胜者扣费后剩余筹码翻五倍（×5）' };
    case 'EXTRA_SKILL':
      return { id, type, label: '添加一次机会使用', shortLabel: '机会+1', category: 'special', description: '获胜者获得一次额外技能机会，可留到以后发动任意角色的限次技能' };
    case 'PLUNDER_50':
      return { id, type, label: '掠夺一半筹码', shortLabel: '掠夺50%', category: 'special', description: '获胜者选择一名存活玩家，掠夺其当前筹码的 50%（向下取整）' };
  }
}

export function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createDeck(): CardDef[] {
  const round1 = makeCard('c_r1_add20', 'ADD_20');
  const poolTypes: CardDef['type'][] = [
    'ADD_15',
    'MUL_2',
    'SUB_10',
    'DIV_2',
    'MUL_3',
    'MUL_5',
    'EXTRA_SKILL',
    'SUB_20',
    'ADD_20',
    'MUL_2',
    'PLUNDER_50',
    'MUL_5',
    'ADD_20',
    'MUL_3',
    'ADD_20',
  ];
  const shuffledRest = shuffleArray(poolTypes).map((t, idx) => makeCard(`c_r${idx + 2}_${t}`, t));
  return [round1, ...shuffledRest];
}
