import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Crown,
  Eye,
  FastForward,
  Flag,
  RotateCcw,
  SkipForward,
  UserMinus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { ClientRoomState, SKILL_NAMES, SkillKey } from '../types';
import { emitAck } from '../socket';

interface HostConsoleProps {
  room: ClientRoomState;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const HostConsole: React.FC<HostConsoleProps> = ({
  room,
  onClose,
  onError,
}) => {
  const [targetId, setTargetId] = useState(room.players[0]?.id ?? '');
  const [chipDelta, setChipDelta] = useState(0);
  const [skillKey, setSkillKey] = useState<SkillKey>('high_roller_all_in');
  const [skillDelta, setSkillDelta] = useState(0);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : '房主操作失败');
    }
  };

  return (
    <div className="bg-[#121015] border border-amber-500/40 rounded-2xl p-4 space-y-4 shadow-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
          <Crown className="w-4 h-4" />
          <span>房主控制台（节奏把控 &amp; 兜底微调）</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 节奏控制 */}
      <div className="flex flex-wrap gap-2">
        <button
          disabled={room.phase === 'lobby' || room.phase === 'finished'}
          onClick={() => run(() => emitAck('host:endPhaseEarly'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 text-xs disabled:opacity-40 transition"
        >
          <FastForward className="w-3.5 h-3.5" />
          {room.phase === 'bidding'
            ? '推进至结算'
            : room.phase === 'special_choice'
            ? '跳过决策 · 立即结算'
            : room.phase === 'settlement'
            ? '进入下一轮'
            : '推进下一阶段'}
        </button>
        <button
          disabled={room.phase === 'lobby' || room.phase === 'finished'}
          onClick={() => run(() => emitAck('host:forceNextRound'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-xs text-red-300 disabled:opacity-40"
        >
          <SkipForward className="w-3.5 h-3.5" />
          强制推进下一轮
        </button>
        <button
          disabled={room.phase === 'lobby' || room.phase === 'finished'}
          onClick={() => run(() => emitAck('host:endGame'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-xs text-rose-200 font-semibold disabled:opacity-40"
        >
          <Flag className="w-3.5 h-3.5" />
          直接结束游戏(进入复盘)
        </button>
        <button
          disabled={room.phase === 'lobby' || room.players.length !== 7}
          onClick={() => run(() => emitAck('host:startGame'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs text-emerald-200 font-semibold disabled:opacity-40"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          立即重新开局
        </button>
        <button
          disabled={room.phase === 'lobby'}
          onClick={() => run(() => emitAck('host:resetToLobby'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-zinc-200 disabled:opacity-40"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置回大厅
        </button>
      </div>

      {/* 上帝视角全员实时数据表 */}
      {room.isGodView ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400">
                <th className="py-1.5 pr-2">座位/昵称</th>
                <th className="py-1.5 px-2">真实身份</th>
                <th className="py-1.5 px-2">筹码</th>
                <th className="py-1.5 px-2">印记</th>
                <th className="py-1.5 px-2">本轮出价</th>
                <th className="py-1.5 pl-2">技能剩余</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {room.players.map((p) => {
                const roleSkills =
                  p.roleMeta?.skills
                    .filter((s) => s.key)
                    .map((s) => `${s.name}:${p.skills?.[s.key!] ?? 0}`)
                    .join(' ') || '被动';
                return (
                  <tr key={p.id} className={!p.alive ? 'opacity-45' : ''}>
                    <td className="py-1.5 pr-2 font-medium text-zinc-200">
                      {p.seat}号 {p.nickname}
                    </td>
                    <td className="py-1.5 px-2 text-amber-300 font-semibold">
                      {p.roleMeta?.name ?? '-'}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-yellow-300">
                      {p.chips ?? '-'}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-orange-300">
                      {p.role === 'adversary' ? p.marks ?? 0 : '-'}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-sky-300">
                      {p.bidSubmitted ? p.submittedBid : '未提交'}
                    </td>
                    <td className="py-1.5 pl-2 text-zinc-400">{roleSkills}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {room.hostActionsView && (
            <div className="mt-2 text-[11px] text-zinc-400 flex flex-wrap gap-3 bg-zinc-900/70 rounded-lg px-3 py-1.5">
              <span>
                偷盗目标：
                {room.players.find((p) => p.id === room.hostActionsView?.stealTargetId)
                  ?.nickname ?? '无'}
              </span>
              <span>
                看管目标：
                {room.players.find((p) => p.id === room.hostActionsView?.guardTargetId)
                  ?.nickname ?? '无'}
              </span>
              {room.hostActionsView.highRollerAllIn && <span className="text-amber-300">梭哈已勾选</span>}
              {room.hostActionsView.arbitratorCut && <span className="text-amber-300">平裁已勾选</span>}
              {room.hostActionsView.speculatorSiphon && <span className="text-amber-300">截利已勾选</span>}
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-zinc-500 bg-zinc-900/60 rounded-xl px-3 py-2">
          当前你作为参战玩家下场游戏，为保证公平，上帝视角秘密数据已隐藏。
        </div>
      )}

      {/* 成员管理（玩家 & 观战席） */}
      <div className="pt-2 border-t border-zinc-800 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <Users className="w-3.5 h-3.5 text-amber-400" />
            <span>成员管理（身份互换 &amp; 移除）</span>
          </div>
          {room.phase !== 'lobby' && (
            <span className="text-[11px] text-zinc-500">
              {room.phase === 'finished'
                ? '已结束：可移除成员，切换身份需先重置回大厅'
                : '游戏进行中：仅可移除观战者'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
          {/* 参战玩家列表 */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 pb-1 border-b border-zinc-800/80">
              <span className="font-semibold text-amber-300">
                参战玩家（{room.players.length}/7）
              </span>
            </div>
            {room.players.length === 0 ? (
              <div className="text-[11px] text-zinc-500 py-2 text-center">暂无参战玩家</div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                {room.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 bg-zinc-950/60 border border-zinc-800/70 rounded-lg px-2 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-bold text-zinc-300 shrink-0">
                        {p.seat}号
                      </span>
                      <span className="truncate text-zinc-200 font-medium">
                        {p.nickname}
                      </span>
                      {p.isBot && (
                        <span className="px-1 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] shrink-0">
                          AI
                        </span>
                      )}
                      {!p.connected && !p.isBot && (
                        <span className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px] shrink-0">
                          离线
                        </span>
                      )}
                    </div>
                    {p.id !== room.viewerId && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!p.isBot && (
                          <button
                            disabled={room.phase !== 'lobby'}
                            onClick={() =>
                              run(() =>
                                emitAck('host:switchUserRole', {
                                  targetId: p.id,
                                  targetMode: 'spectator',
                                })
                              )
                            }
                            title="转为观战席"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-[11px] text-sky-300 disabled:opacity-35 transition"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                            <span>转观众</span>
                          </button>
                        )}
                        <button
                          disabled={room.phase !== 'lobby' && room.phase !== 'finished'}
                          onClick={() =>
                            run(() =>
                              emitAck('host:removeUser', { targetId: p.id })
                            )
                          }
                          title="移出房间"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-[11px] text-red-300 disabled:opacity-35 transition"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>移除</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 观战席列表 */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 pb-1 border-b border-zinc-800/80">
              <span className="flex items-center gap-1 font-semibold text-sky-300">
                <Eye className="w-3 h-3" />
                观战席（{room.spectators.length} 人）
              </span>
            </div>
            {room.spectators.length === 0 ? (
              <div className="text-[11px] text-zinc-500 py-2 text-center">暂无观战者</div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                {room.spectators.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 bg-zinc-950/60 border border-zinc-800/70 rounded-lg px-2 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-zinc-200 font-medium">
                        {s.nickname}
                      </span>
                      {!s.connected && (
                        <span className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px] shrink-0">
                          离线
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        disabled={room.phase !== 'lobby' || room.players.length >= 7}
                        onClick={() =>
                          run(() =>
                            emitAck('host:switchUserRole', {
                              targetId: s.id,
                              targetMode: 'player',
                            })
                          )
                        }
                        title={
                          room.players.length >= 7
                            ? '牌桌已满 7 人'
                            : '转为参战玩家'
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[11px] text-amber-300 disabled:opacity-35 transition"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>转玩家</span>
                      </button>
                      <button
                        onClick={() =>
                          run(() =>
                            emitAck('host:removeUser', { targetId: s.id })
                          )
                        }
                        title="移出房间"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-[11px] text-red-300 transition"
                      >
                        <UserMinus className="w-3 h-3" />
                        <span>移除</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 兜底微调工具 */}
      {room.players.length > 0 && (
        <div className="pt-2 border-t border-zinc-800 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
            <Wrench className="w-3.5 h-3.5 text-amber-400" />
            <span>兜底微调（操作将写入系统审计日志）</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-zinc-200"
            >
              {room.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.seat}号 {p.nickname}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              <span className="text-zinc-400">筹码±</span>
              <input
                type="number"
                value={chipDelta}
                onChange={(e) => setChipDelta(Number(e.target.value) || 0)}
                className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-center font-mono"
              />
            </div>

            <div className="flex items-center gap-1">
              <select
                value={skillKey}
                onChange={(e) => setSkillKey(e.target.value as SkillKey)}
                className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-zinc-200"
              >
                {Object.entries(SKILL_NAMES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={skillDelta}
                onChange={(e) => setSkillDelta(Number(e.target.value) || 0)}
                className="w-14 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-center font-mono"
              />
            </div>

            <button
              onClick={() =>
                run(async () => {
                  await emitAck('host:adjustPlayer', {
                    targetId,
                    chipDelta,
                    skillKey: skillDelta !== 0 ? skillKey : undefined,
                    skillDelta,
                  });
                  setChipDelta(0);
                  setSkillDelta(0);
                })
              }
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 transition"
            >
              应用微调
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
