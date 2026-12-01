import React from 'react';
import {
  Bot,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  MessageSquare,
  Skull,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { ClientRoomState, PlayerView } from '../types';

interface PlayerTableProps {
  room: ClientRoomState;
  onSelectPrivateChat: (player: PlayerView) => void;
}

export const PlayerTable: React.FC<PlayerTableProps> = ({
  room,
  onSelectPrivateChat,
}) => {
  const selfPlayer = room.players.find((p) => p.id === room.viewerId) ?? null;

  return (
    <div className="space-y-3">
      {/* Center Wheel / Current Gift Banner */}
      {room.round > 0 && (
        <div className="bg-gradient-to-r from-[#14141a] via-[#1b1811] to-[#14141a] border border-amber-500/30 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="text-[11px] text-amber-300/80 uppercase tracking-wider">
                第 {room.round} 轮命运馈赠
              </div>
              {room.currentCard ? (
                <div className="text-base sm:text-lg font-extrabold text-amber-300">
                  {room.currentCard.label}
                  <span className="ml-2 text-xs font-normal text-zinc-400">
                    {room.currentCard.description}
                  </span>
                </div>
              ) : (
                <div className="text-sm sm:text-base font-bold text-zinc-300">
                  ？？？ 隐藏中{' '}
                  <span className="text-xs font-normal text-zinc-500">
                    （全支付暗拍后揭晓，或由窥命师【洞悉】提前查看）
                  </span>
                </div>
              )}
            </div>
          </div>

          {room.lastRoundSummary && (
            <div className="text-xs text-zinc-400 bg-zinc-900/80 border border-zinc-800 rounded-lg px-3 py-1.5 max-w-md">
              上轮回顾：{room.lastRoundSummary}
            </div>
          )}
        </div>
      )}

      {/* 7 Seat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {room.players.map((p) => {
          const isSelf = p.id === room.viewerId;
          const canWhisper = room.mode === 'player' && !isSelf && room.round > 0;
          const isWinner = room.winnerIds.includes(p.id);

          return (
            <div
              key={p.id}
              onClick={() => {
                if (canWhisper) onSelectPrivateChat(p);
              }}
              className={`relative rounded-2xl p-3 border transition select-none ${
                isWinner
                  ? 'bg-amber-500/15 border-amber-400 gold-glow'
                  : isSelf
                  ? 'bg-[#171410] border-amber-400/70 gold-glow'
                  : p.alive
                  ? 'bg-[#111116] border-zinc-800 hover:border-amber-500/40'
                  : 'bg-zinc-950/80 border-zinc-900 opacity-65'
              } ${canWhisper ? 'cursor-pointer' : ''}`}
            >
              {/* Bankrupt Overlay */}
              {!p.alive && (
                <div className="absolute inset-0 rounded-2xl bg-black/55 backdrop-blur-[1px] flex flex-col items-center justify-center z-10 pointer-events-none">
                  <Skull className="w-6 h-6 text-red-500 mb-1" />
                  <span className="text-xs font-bold text-red-400 tracking-wider">
                    破产淘汰
                  </span>
                  {p.eliminatedRound && (
                    <span className="text-[10px] text-zinc-500">
                      第 {p.eliminatedRound} 轮出局
                    </span>
                  )}
                </div>
              )}

              {/* Header: Seat & Nickname */}
              <div className="flex items-start justify-between gap-1 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                      isSelf
                        ? 'bg-amber-400 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-200'
                    }`}
                  >
                    {p.seat}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-zinc-100 truncate flex items-center gap-1">
                      <span className="truncate">{p.nickname}</span>
                      {p.isHost && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                      {p.isBot && <Bot className="w-3 h-3 text-sky-400 shrink-0" />}
                      {!p.connected && !p.isBot && (
                        <WifiOff className="w-3 h-3 text-red-400 shrink-0" />
                      )}
                    </div>
                    {isSelf && (
                      <span className="text-[10px] text-amber-400 font-medium">
                        （你）
                      </span>
                    )}
                  </div>
                </div>

                {/* Bid submitted badge */}
                {room.phase === 'bidding' && p.alive && (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                      p.bidSubmitted
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {p.bidSubmitted ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" />
                        已出价
                      </>
                    ) : (
                      '思考中'
                    )}
                  </span>
                )}
              </div>

              {/* Private info (Self or God View) */}
              {p.roleMeta || p.chips !== null ? (
                <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-300">
                      {p.roleMeta ? p.roleMeta.name : '未分配角色'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold font-mono text-yellow-300">
                      <Coins className="w-3.5 h-3.5 text-amber-400" />
                      {p.chips}
                    </span>
                  </div>

                  {p.role === 'adversary' && p.marks !== null && (
                    <div className="flex items-center gap-1 text-[11px] text-orange-300">
                      <Flame className="w-3.5 h-3.5 text-orange-400" />
                      <span>厄难印记：{p.marks} 枚</span>
                    </div>
                  )}

                  {room.isGodView &&
                    room.phase === 'bidding' &&
                    p.submittedBid !== null &&
                    p.bidSubmitted && (
                      <div className="text-[11px] text-sky-300 font-mono">
                        本轮已投：{p.submittedBid} 筹码
                      </div>
                    )}
                </div>
              ) : (
                <div className="pt-1.5 border-t border-zinc-800/60 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>身份：隐藏</span>
                  {canWhisper && (
                    <span className="inline-flex items-center gap-1 text-amber-400/80">
                      <MessageSquare className="w-3 h-3" />
                      点击密谈
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Self Role Detail Card */}
      {selfPlayer?.roleMeta && (
        <div className="bg-[#12100d] border border-amber-500/30 rounded-2xl p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-amber-500 text-zinc-950 text-xs font-extrabold">
                你的身份：{selfPlayer.roleMeta.name}
              </span>
              <span className="text-xs text-amber-200/70">
                {selfPlayer.roleMeta.title}
              </span>
            </div>
            <div className="text-xs text-zinc-300 font-mono">
              当前筹码：<strong className="text-amber-300 text-sm">{selfPlayer.chips}</strong> 枚
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {selfPlayer.roleMeta.skills.map((sk) => {
              const rem =
                sk.key && selfPlayer.skills ? selfPlayer.skills[sk.key] : null;
              return (
                <div
                  key={sk.name}
                  className="bg-zinc-900/70 border border-zinc-800 rounded-xl px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="font-bold text-amber-300">
                      【{sk.name}】
                      <span className="ml-1 text-[10px] font-normal text-zinc-400">
                        ({sk.type === 'passive' ? '被动' : '主动'})
                      </span>
                    </span>
                    {rem !== null && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[11px]">
                        剩余 {rem} 次
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    {sk.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
