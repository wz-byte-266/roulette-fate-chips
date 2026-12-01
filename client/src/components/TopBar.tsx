import React, { useEffect, useState } from 'react';
import {
  Layers,
  Clock,
  BookOpen,
  Crown,
  Eye,
  Pause,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { CardDef, ClientRoomState } from '../types';

interface TopBarProps {
  room: ClientRoomState;
  onOpenRules: () => void;
  onToggleHostConsole?: () => void;
  showHostConsole?: boolean;
}

const PHASE_LABELS: Record<ClientRoomState['phase'], string> = {
  lobby: '等待开局',
  intel: '阶段1 · 情报与密谈',
  bidding: '阶段2 · 静默出价',
  special_choice: '阶段3 · 特殊决策',
  settlement: '阶段3 · 结算播报',
  finished: '复盘模式 · 已结束',
};

export const TopBar: React.FC<TopBarProps> = ({
  room,
  onOpenRules,
  onToggleHostConsole,
  showHostConsole,
}) => {
  const [now, setNow] = useState(Date.now());
  const [poolOpen, setPoolOpen] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(t);
  }, []);

  const secondsLeft = room.paused
    ? room.remainingSecondsWhenPaused ?? 0
    : room.phaseEndsAt
    ? Math.max(0, Math.ceil((room.phaseEndsAt - now) / 1000))
    : null;

  // Group remainingPool by shortLabel for clean card counting display
  const groupedPool = room.remainingPool.reduce<
    Record<string, { card: CardDef; count: number }>
  >((acc, c) => {
    if (!acc[c.shortLabel]) {
      acc[c.shortLabel] = { card: c, count: 0 };
    }
    acc[c.shortLabel].count += 1;
    return acc;
  }, {});

  const categoryColor = (cat: CardDef['category']) => {
    switch (cat) {
      case 'positive_mul':
        return 'border-amber-400/50 bg-amber-500/15 text-amber-300';
      case 'positive_add':
        return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
      case 'negative':
        return 'border-red-500/40 bg-red-500/15 text-red-300';
      case 'special':
        return 'border-purple-400/50 bg-purple-500/15 text-purple-300';
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-[#0d0d11]/95 backdrop-blur-md border-b border-amber-500/20">
      <div className="max-w-7xl mx-auto px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        {/* Left: Lobby Badge & Round */}
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-amber-500/30 text-xs font-bold text-amber-300">
            主大厅
          </span>

          <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-100">
            <span className="text-amber-400">
              {room.round > 0 ? `第 ${room.round}/${room.maxRounds} 轮` : '大厅准备'}
            </span>
          </div>

          {room.mode === 'spectator' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-[11px] text-sky-300">
              <Eye className="w-3 h-3" />
              观战{room.isGodView ? '(上帝)' : ''}
            </span>
          )}
        </div>

        {/* Center: Phase & Timer */}
        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
              room.phase === 'bidding'
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : room.phase === 'intel'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-zinc-800 border-zinc-700 text-zinc-200'
            }`}
          >
            {PHASE_LABELS[room.phase]}
          </span>

          {secondsLeft !== null && (
            <div
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-mono text-xs sm:text-sm font-bold border ${
                room.paused
                  ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-300'
                  : secondsLeft <= 10
                  ? 'bg-red-500/20 border-red-500/50 text-red-300 animate-pulse'
                  : 'bg-zinc-900 border-zinc-700 text-amber-300'
              }`}
            >
              {room.paused ? <Pause className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
              <span>{secondsLeft}s</span>
            </div>
          )}
        </div>

        {/* Right: Remaining Pool & Host Console & Rules */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {room.round > 0 && (
            <button
              onClick={() => setPoolOpen((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 border border-amber-500/30 hover:border-amber-400 text-xs text-amber-200 transition"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>剩余卡池({room.remainingPool.length})</span>
              {poolOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {room.isHost && onToggleHostConsole && (
            <button
              onClick={onToggleHostConsole}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
                showHostConsole
                  ? 'bg-amber-500 text-zinc-950 border-amber-400'
                  : 'bg-zinc-900 border-amber-500/40 text-amber-300 hover:bg-zinc-800'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">房主控制台</span>
              <span className="sm:hidden">控制台</span>
            </button>
          )}

          <button
            onClick={onOpenRules}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-zinc-500 text-xs text-zinc-300 transition"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">角色图鉴</span>
          </button>
        </div>
      </div>

      {/* Expandable Remaining Card Pool */}
      {poolOpen && room.round > 0 && (
        <div className="border-t border-zinc-800/80 bg-[#0b0b0f] px-3 py-2.5">
          <div className="max-w-7xl mx-auto">
            <div className="text-[11px] text-zinc-400 mb-2 flex items-center justify-between">
              <span>公开剩余卡池（第1轮固定 +20，第2-15轮随机不放回抽取，供记牌推理）：</span>
              {room.currentCard && (
                <span className="text-amber-300 font-semibold">
                  本轮已揭示：{room.currentCard.label}
                </span>
              )}
            </div>
            {room.remainingPool.length === 0 ? (
              <div className="text-xs text-zinc-500">卡池已全部抽完</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {Object.values(groupedPool).map(({ card, count }) => (
                  <span
                    key={card.shortLabel}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium ${categoryColor(
                      card.category
                    )}`}
                  >
                    <span>{card.shortLabel}</span>
                    {count > 1 && (
                      <span className="text-[10px] opacity-80 font-mono">×{count}</span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
