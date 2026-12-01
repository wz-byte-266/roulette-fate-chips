import { CardDef, RoleId, RoleMeta, RoomSettings, SkillKey, SkillUses } from './types.js';

export const INITIAL_CHIPS = 20;
export const MAX_ROUNDS = 15;
export const MAX_PLAYERS = 7;

export const DEFAULT_SETTINGS: RoomSettings = {
  hostPlays: false,
  spectatorGodView: false,
  lockPrivateChatInBidding: true,
  anonymousAuctionWinner: false,
  intelDurationSec: 90,
  biddingDurationSec: 45,
  specialChoiceDurationSec: 20,
  settlementDurationSec: 6,
};

export const ROLE_METAS: Record<RoleId, RoleMeta> = {
  profiteer: {
    id: 'profiteer',
    name: '逐利者',
    shortName: '逐利者',
    title: '复利收割者',
    skills: [
      {
        name: '复利',
        type: 'passive',
        phase: 'settlement',
        description: '本轮出价为 0（未参与出价），本轮结算结束时自动 +3 筹码。',
      },
      {
        name: '清场收益',
        type: 'passive',
        phase: 'settlement',
        description: '场上每淘汰 1 名其他玩家，逐利者立刻 +20 筹码。',
      },
    ],
  },
  high_roller: {
    id: 'high_roller',
    name: '豪客',
    shortName: '豪客',
    title: '一掷千金',
    skills: [
      {
        key: 'high_roller_boost',
        name: '豪出',
        type: 'active',
        maxUses: 2,
        phase: 'bidding',
        description: '出价阶段勾选发动。若本轮出价 ≥ 10 且成功拿下正向数值/倍率馈赠，该馈赠效果额外 +50%（如 +20 变 +30，×2 变 ×3）。未拍到或拍到负面/特殊卡，次数不返还。',
      },
    ],
  },
  clairvoyant: {
    id: 'clairvoyant',
    name: '窥命师',
    shortName: '窥命师',
    title: '命运先知',
    skills: [
      {
        key: 'clairvoyant_peek',
        name: '洞悉',
        type: 'active',
        maxUses: 5,
        phase: 'intel',
        description: '前置阶段发动，仅自己私密查看本轮隐藏的馈赠效果。',
      },
      {
        key: 'clairvoyant_probe',
        name: '探底',
        type: 'active',
        maxUses: 2,
        phase: 'intel',
        description: '前置阶段发动，指定一名玩家，仅自己私密查看其当前剩余筹码。',
      },
    ],
  },
  arbitrator: {
    id: 'arbitrator',
    name: '制衡者',
    shortName: '制衡者',
    title: '天平裁决',
    skills: [
      {
        key: 'arbitrator_cut',
        name: '平裁',
        type: 'active',
        maxUses: 1,
        phase: 'bidding',
        description: '出价阶段勾选发动，强制将本轮正向馈赠效果削弱 50%（如 ×3 变 ×1.5，+20 变 +10）。',
      },
      {
        key: 'arbitrator_negate',
        name: '抵消',
        type: 'active',
        maxUses: 1,
        phase: 'bidding',
        description: '若自己拍到负面馈赠（-10/-15/-20），可消耗 1 次机会完全抵消本次扣分。',
      },
    ],
  },
  speculator: {
    id: 'speculator',
    name: '投机者',
    shortName: '小偷',
    title: '暗影窃手',
    skills: [
      {
        key: 'speculator_steal',
        name: '偷盗',
        type: 'active',
        maxUses: 5,
        phase: 'intel',
        description: '前置阶段指定 1 名玩家（不可连续两轮对同一人发动），偷取其出价扣费后剩余筹码的 10%（向下取整）。',
      },
      {
        key: 'speculator_siphon',
        name: '截利',
        type: 'active',
        maxUses: 2,
        phase: 'bidding',
        description: '出价阶段勾选发动。若本轮有人拿下正向数值/倍率馈赠，偷取该获胜者本轮馈赠效果收益的 40%（从获胜者转移给投机者）。',
      },
    ],
  },
  adversary: {
    id: 'adversary',
    name: '逆命者',
    shortName: '逆命者',
    title: '厄运蓄能',
    skills: [
      {
        name: '厄积',
        type: 'passive',
        phase: 'settlement',
        description: '每轮结算时若①出价>0未拍到②吃到负面馈赠③本轮被偷盗，则得 1 枚【厄难印记】（单轮最多1枚）。拍下正向数值/倍率馈赠时可消耗 N 枚印记，每枚使馈赠效果 +50%。',
      },
    ],
  },
  enforcer: {
    id: 'enforcer',
    name: '执筹官',
    shortName: '保安',
    title: '秩序守卫',
    skills: [
      {
        name: '筹衡',
        type: 'passive',
        phase: 'settlement',
        description: '每当任意玩家拿到倍率馈赠（×2/×3/×5）并结算后，执筹官获得对方本次馈赠净收益的 15%（向下取整，系统额外发放）。',
      },
      {
        key: 'enforcer_guard',
        name: '约束',
        type: 'active',
        maxUses: 2,
        phase: 'intel',
        description: '前置阶段指定 1 名玩家看管（不可连续两轮看管同一人）。若本轮投机者对该目标发动【偷盗】，偷盗直接失败且投机者扣 8 筹码。',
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
    high_roller_boost: 2,
    clairvoyant_peek: 5,
    clairvoyant_probe: 2,
    arbitrator_cut: 1,
    arbitrator_negate: 1,
    speculator_steal: 5,
    speculator_siphon: 2,
    enforcer_guard: 2,
  };
}

export function getLimitedSkillKeysForRole(role: RoleId | null): SkillKey[] {
  if (!role) return [];
  return ROLE_METAS[role].skills
    .map((s) => s.key)
    .filter((k): k is SkillKey => Boolean(k));
}

export const SKILL_LABELS: Record<SkillKey, string> = {
  high_roller_boost: '豪出',
  clairvoyant_peek: '洞悉',
  clairvoyant_probe: '探底',
  arbitrator_cut: '平裁',
  arbitrator_negate: '抵消',
  speculator_steal: '偷盗',
  speculator_siphon: '截利',
  enforcer_guard: '约束',
};

function makeCard(id: string, type: CardDef['type']): CardDef {
  switch (type) {
    case 'ADD_15':
      return { id, type, label: '剩余筹码 +15', shortLabel: '+15', category: 'positive_add', value: 15, description: '获胜者剩余筹码增加 15 枚' };
    case 'ADD_20':
      return { id, type, label: '剩余筹码 +20', shortLabel: '+20', category: 'positive_add', value: 20, description: '获胜者剩余筹码增加 20 枚' };
    case 'SUB_10':
      return { id, type, label: '剩余筹码 -10', shortLabel: '-10', category: 'negative', value: 10, description: '获胜者剩余筹码扣除 10 枚' };
    case 'SUB_15':
      return { id, type, label: '剩余筹码 -15', shortLabel: '-15', category: 'negative', value: 15, description: '获胜者剩余筹码扣除 15 枚' };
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
      return { id, type, label: '添加一次技能使用机会', shortLabel: '技能+1', category: 'special', description: '获胜者选择一个自己的限次技能，剩余次数 +1' };
    case 'PLUNDER_50':
      return { id, type, label: '掠夺一人50%的筹码', shortLabel: '掠夺50%', category: 'special', description: '获胜者选择一名存活玩家，掠夺其当前筹码的 50%（向下取整）' };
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
    'MUL_2',
    'ADD_15',
    'SUB_10',
    'MUL_3',
    'ADD_20',
    'SUB_15',
    'ADD_15',
    'MUL_3',
    'EXTRA_SKILL',
    'MUL_5',
    'SUB_20',
    'PLUNDER_50',
    'MUL_5',
    'ADD_20',
    'DIV_2',
  ];
  const shuffledRest = shuffleArray(poolTypes).map((t, idx) => makeCard(`c_r${idx + 2}_${t}`, t));
  return [round1, ...shuffledRest];
}
