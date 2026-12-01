import React, { useEffect, useState } from 'react';
import {
  Bot,
  Eye,
  Flame,
  Gavel,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  UserCheck,
  Zap,
} from 'lucide-react';
import { ClientRoomState, RoomSettings } from '../types';
import { emitAck } from '../socket';

interface ActionConsoleProps {
  room: ClientRoomState;
  onError: (msg: string) => void;
  onOpenSummary?: () => void;
}

export const ActionConsole: React.FC<ActionConsoleProps> = ({
  room,
  onError,
  onOpenSummary,
}) => {
  const self = room.players.find((p) => p.id === room.viewerId) ?? null;
  const maxChips = self?.chips ?? 0;

  const [bidAmount, setBidAmount] = useState(0);
  const [highRollerBoost, setHighRollerBoost] = useState(false);
  const [arbitratorCut, setArbitratorCut] = useState(false);
  const [arbitratorNegateAuto, setArbitratorNegateAuto] = useState(false);
  const [speculatorSiphon, setSpeculatorSiphon] = useState(false);
  const [adversaryMarks, setAdversaryMarks] = useState(0);
  const [busy, setBusy] = useState(false);

  // Reset bidding inputs whenever entering a new round/bidding phase
  useEffect(() => {
    if (room.phase === 'bidding') {
      setBidAmount(self?.submittedBid ?? 0);
      setHighRollerBoost(room.myRoundSelection?.highRollerBoost ?? false);
      setArbitratorCut(room.myRoundSelection?.arbitratorCut ?? false);
      setArbitratorNegateAuto(room.myRoundSelection?.arbitratorNegateAuto ?? false);
      setSpeculatorSiphon(room.myRoundSelection?.speculatorSiphon ?? false);
      setAdversaryMarks(room.myRoundSelection?.adversaryMarksToSpend ?? 0);
    }
  }, [room.phase, room.round]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 大厅阶段 ====================
  if (room.phase === 'lobby') {
    const updateSetting = (patch: Partial<RoomSettings>) =>
      run(() => emitAck('host:updateSettings', { patch }));

    return (
      <div className="bg-[#111116] border border-amber-500/30 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-amber-300">
              房间准备中（{room.players.length}/7 人）
            </h3>
            <p className="text-xs text-zinc-400">
              凑齐 7 名玩家即可开始；单人测试可直接点击“一键填充 AI 机器人”。
            </p>
          </div>
          {room.isHost && (
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy || room.players.length >= 7}
                onClick={() => run(() => emitAck('host:fillBots'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-300 hover:bg-sky-500/25 text-xs font-semibold disabled:opacity-40 transition"
              >
                <Bot className="w-4 h-4" />
                一键填充 AI 机器人至 7 人
              </button>
              {room.players.some((p) => p.isBot) && (
                <button
                  disabled={busy}
                  onClick={() => run(() => emitAck('host:removeBots'))}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-300 hover:bg-zinc-700 text-xs transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  清空机器人
                </button>
              )}
              <button
                disabled={busy || room.players.length !== 7}
                onClick={() => run(() => emitAck('host:startGame'))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 font-bold text-xs hover:from-amber-400 hover:to-yellow-400 disabled:opacity-40 transition shadow-lg shadow-amber-500/20"
              >
                <Play className="w-4 h-4" />
                开始游戏
              </button>
            </div>
          )}
        </div>

        {room.isHost && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-800/80 text-xs">
            <label className="flex items-center justify-between gap-2 bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-zinc-300">观战上帝视角</span>
              <input
                type="checkbox"
                checked={room.settings.spectatorGodView}
                onChange={(e) => updateSetting({ spectatorGodView: e.target.checked })}
                className="accent-amber-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-zinc-300">出价锁私聊</span>
              <input
                type="checkbox"
                checked={room.settings.lockPrivateChatInBidding}
                onChange={(e) =>
                  updateSetting({ lockPrivateChatInBidding: e.target.checked })
                }
                className="accent-amber-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-zinc-300">匿名拍得者</span>
              <input
                type="checkbox"
                checked={room.settings.anonymousAuctionWinner}
                onChange={(e) =>
                  updateSetting({ anonymousAuctionWinner: e.target.checked })
                }
                className="accent-amber-500"
              />
            </label>
          </div>
        )}
      </div>
    );
  }

  // ==================== 复盘模式 ====================
  if (room.phase === 'finished') {
    return (
      <div className="bg-[#121116] border border-amber-400/50 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 gold-glow">
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-amber-300 flex items-center gap-1.5">
            <Trophy className="w-4 h-4" />
            <span>本局已结束 · 自由复盘模式</span>
          </div>
          <p className="text-xs text-zinc-400">
            全员隐藏身份与最终筹码已公开，大家可在公屏大厅自由复盘讨论。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSummary && (
            <button
              onClick={onOpenSummary}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-xs font-semibold transition"
            >
              <Trophy className="w-3.5 h-3.5" />
              查看终局榜单
            </button>
          )}
          {room.isHost && (
            <>
              <button
                disabled={busy || room.players.length !== 7}
                onClick={() => run(() => emitAck('host:startGame'))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 font-extrabold text-xs hover:from-amber-400 hover:to-yellow-400 disabled:opacity-40 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                原班人马重新开局
              </button>
              <button
                disabled={busy}
                onClick={() => run(() => emitAck('host:resetToLobby'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-200 hover:bg-zinc-700 text-xs font-semibold transition"
              >
                重置回大厅
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // 非参战玩家或已淘汰玩家提示
  if (!self) {
    return (
      <div className="bg-[#111116] border border-zinc-800 rounded-2xl p-3.5 text-center text-xs text-zinc-400">
        {room.mode === 'host'
          ? '👑 当前为【房主上帝视角】主持模式，可通过顶部“房主控制台”把控节奏。'
          : '👁️ 当前为【观战席】视角，可实时查看公屏动态与战报。'}
      </div>
    );
  }

  if (!self.alive) {
    return (
      <div className="bg-zinc-950 border border-red-500/30 rounded-2xl p-3.5 text-center text-xs text-red-300">
        💀 你已在本局破产淘汰，现在可以观战并继续在公屏发言。
      </div>
    );
  }

  // ==================== 阶段 1：情报与密谈 ====================
  if (room.phase === 'intel') {
    const aliveOthers = room.players.filter((p) => p.alive && p.id !== self.id);
    const aliveAll = room.players.filter((p) => p.alive);

    return (
      <div className="bg-[#111116] border border-amber-500/30 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs sm:text-sm font-bold text-amber-300">
            阶段 1 · 情报与密谈操作台
          </span>
          <span className="text-[11px] text-zinc-400">
            点击上方任意玩家卡片可发起 1v1 私聊密谈
          </span>
        </div>

        {/* Clairvoyant Intel Results */}
        {self.role === 'clairvoyant' && room.myIntelSecret && (
          <div className="bg-amber-500/10 border border-amber-400/40 rounded-xl p-2.5 text-xs space-y-1">
            {room.myIntelSecret.peekedCard && (
              <div className="text-amber-200 font-semibold">
                🔮 【洞悉】本轮隐藏馈赠：{room.myIntelSecret.peekedCard.label}（
                {room.myIntelSecret.peekedCard.description}）
              </div>
            )}
            {room.myIntelSecret.probedPlayers.map((pr) => (
              <div key={pr.playerId} className="text-sky-300">
                🔍 【探底】{pr.seat}号({pr.nickname}) 当前剩余筹码：{pr.chips} 枚
              </div>
            ))}
          </div>
        )}

        {/* Role-specific Phase 1 Actions */}
        {self.role === 'clairvoyant' && self.skills && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 items-center">
              <button
                disabled={
                  busy ||
                  self.skills.clairvoyant_peek <= 0 ||
                  Boolean(room.myIntelSecret?.peekedCard)
                }
                onClick={() => run(() => emitAck('game:peek'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-semibold hover:bg-amber-500/30 disabled:opacity-40 transition"
              >
                <Eye className="w-4 h-4" />
                发动【洞悉】查看本轮馈赠（剩 {self.skills.clairvoyant_peek} 次）
              </button>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-zinc-400">
                发动【探底】查看指定玩家剩余筹码（剩 {self.skills.clairvoyant_probe} 次）：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {aliveOthers.map((target) => {
                  const already = room.myIntelSecret?.probedPlayers.some(
                    (p) => p.playerId === target.id
                  );
                  return (
                    <button
                      key={target.id}
                      disabled={busy || self.skills!.clairvoyant_probe <= 0 || already}
                      onClick={() =>
                        run(() => emitAck('game:probe', { targetId: target.id }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-sky-400 text-xs text-zinc-200 disabled:opacity-40 transition"
                    >
                      {target.seat}号 {target.nickname}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {self.role === 'speculator' && self.skills && (
          <div className="space-y-1.5">
            <div className="text-xs text-zinc-300 flex items-center justify-between">
              <span>
                🦊 选择本轮【偷盗】目标（剩 {self.skills.speculator_steal} 次，不可连续两轮偷同一人）：
              </span>
              {room.myRoundSelection?.stealTargetId && (
                <button
                  onClick={() => run(() => emitAck('game:setSteal', { targetId: null }))}
                  className="text-[11px] text-red-300 hover:underline"
                >
                  取消偷盗
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {aliveOthers.map((target) => {
                const isCooldown = target.id === self.lastStealTargetId;
                const isSelected = room.myRoundSelection?.stealTargetId === target.id;
                return (
                  <button
                    key={target.id}
                    disabled={busy || self.skills!.speculator_steal <= 0 || isCooldown}
                    title={isCooldown ? '不可连续两轮对同一人发动偷盗' : ''}
                    onClick={() =>
                      run(() => emitAck('game:setSteal', { targetId: target.id }))
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                      isSelected
                        ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-amber-500/50'
                    } disabled:opacity-35`}
                  >
                    {target.seat}号 {target.nickname}
                    {isCooldown ? ' (冷却)' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {self.role === 'enforcer' && self.skills && (
          <div className="space-y-1.5">
            <div className="text-xs text-zinc-300 flex items-center justify-between">
              <span>
                🛡️ 选择本轮【约束】看管目标（剩 {self.skills.enforcer_guard} 次，不可连续两轮看管同一人）：
              </span>
              {room.myRoundSelection?.guardTargetId && (
                <button
                  onClick={() => run(() => emitAck('game:setGuard', { targetId: null }))}
                  className="text-[11px] text-red-300 hover:underline"
                >
                  取消看管
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {aliveAll.map((target) => {
                const isCooldown = target.id === self.lastGuardTargetId;
                const isSelected = room.myRoundSelection?.guardTargetId === target.id;
                return (
                  <button
                    key={target.id}
                    disabled={busy || self.skills!.enforcer_guard <= 0 || isCooldown}
                    title={isCooldown ? '不可连续两轮看管同一人' : ''}
                    onClick={() =>
                      run(() => emitAck('game:setGuard', { targetId: target.id }))
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                      isSelected
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-bold'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-emerald-500/50'
                    } disabled:opacity-35`}
                  >
                    {target.seat}号 {target.nickname}
                    {isCooldown ? ' (冷却)' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {self.role !== 'clairvoyant' &&
          self.role !== 'speculator' &&
          self.role !== 'enforcer' && (
            <div className="text-xs text-zinc-400 py-1">
              当前角色无前置阶段主动技能。你可以观察局势、在公屏放话或点击玩家头像进行 1v1 密谈！
            </div>
          )}
      </div>
    );
  }

  // ==================== 阶段 2：静默出价 ====================
  if (room.phase === 'bidding') {
    return (
      <div className="bg-[#111116] border border-amber-500/40 rounded-2xl p-3.5 sm:p-4 space-y-3 gold-glow">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gavel className="w-4 h-4 text-amber-400" />
            <span className="text-xs sm:text-sm font-bold text-amber-300">
              全支付暗拍出价台（出价 &gt; 0 立即扣除不退还）
            </span>
          </div>
          {self.bidSubmitted && (
            <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              已提交（{self.submittedBid} 筹码，可修改）
            </span>
          )}
        </div>

        {/* Slider + Numeric Input + Quick Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex-1 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={maxChips}
              value={bidAmount}
              onChange={(e) => setBidAmount(Number(e.target.value))}
              className="flex-1 accent-amber-500 cursor-pointer"
            />
            <input
              type="number"
              min={0}
              max={maxChips}
              value={bidAmount}
              onChange={(e) => {
                const v = Math.max(0, Math.min(maxChips, Math.floor(Number(e.target.value) || 0)));
                setBidAmount(v);
              }}
              className="w-20 bg-zinc-900 border border-amber-500/40 rounded-xl px-2.5 py-1.5 text-center font-mono font-bold text-amber-300 text-sm outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBidAmount(0)}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 transition"
            >
              弃权 0
            </button>
            <button
              type="button"
              disabled={maxChips < 10}
              onClick={() => setBidAmount(Math.min(maxChips, 10))}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-amber-300 disabled:opacity-40 transition"
            >
              出价 10
            </button>
            <button
              type="button"
              onClick={() => setBidAmount(maxChips)}
              className="px-2.5 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 hover:bg-red-500/30 text-xs text-red-300 font-semibold transition"
            >
              All-in ({maxChips})
            </button>
          </div>
        </div>

        {/* Phase 2 Role Skill Toggles */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {self.role === 'high_roller' && self.skills && (
            <button
              type="button"
              disabled={self.skills.high_roller_boost <= 0 || bidAmount < 10}
              onClick={() => setHighRollerBoost((v) => !v)}
              title={bidAmount < 10 ? '需出价 ≥ 10 才可触发【豪出】' : ''}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                highRollerBoost && bidAmount >= 10
                  ? 'bg-amber-500 text-zinc-950 border-amber-400'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-300'
              } disabled:opacity-40`}
            >
              <Zap className="w-3.5 h-3.5" />
              发动【豪出】（剩 {self.skills.high_roller_boost} 次 · 需出价≥10）
            </button>
          )}

          {self.role === 'arbitrator' && self.skills && (
            <>
              <button
                type="button"
                disabled={self.skills.arbitrator_cut <= 0}
                onClick={() => setArbitratorCut((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                  arbitratorCut
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                } disabled:opacity-40`}
              >
                <Swords className="w-3.5 h-3.5" />
                发动【平裁】削弱50%（剩 {self.skills.arbitrator_cut} 次）
              </button>
              <button
                type="button"
                disabled={self.skills.arbitrator_negate <= 0}
                onClick={() => setArbitratorNegateAuto((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                  arbitratorNegateAuto
                    ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                } disabled:opacity-40`}
              >
                <Shield className="w-3.5 h-3.5" />
                预设【抵消】负面卡（剩 {self.skills.arbitrator_negate} 次）
              </button>
            </>
          )}

          {self.role === 'speculator' && self.skills && (
            <button
              type="button"
              disabled={self.skills.speculator_siphon <= 0}
              onClick={() => setSpeculatorSiphon((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                speculatorSiphon
                  ? 'bg-amber-500 text-zinc-950 border-amber-400'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-300'
              } disabled:opacity-40`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              发动【截利】抽成40%（剩 {self.skills.speculator_siphon} 次）
            </button>
          )}

          {self.role === 'adversary' && (self.marks ?? 0) > 0 && (
            <div className="flex items-center gap-2 bg-zinc-900 border border-orange-500/40 rounded-xl px-3 py-1.5 text-xs">
              <Flame className="w-3.5 h-3.5 text-orange-400" />
              <span className="text-orange-200">预设消耗厄难印记：</span>
              <input
                type="number"
                min={0}
                max={self.marks ?? 0}
                value={adversaryMarks}
                onChange={(e) =>
                  setAdversaryMarks(
                    Math.max(0, Math.min(self.marks ?? 0, Math.floor(Number(e.target.value) || 0)))
                  )
                }
                className="w-12 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-0.5 text-center font-mono text-orange-300"
              />
              <span className="text-zinc-400">/ {self.marks} 枚</span>
            </div>
          )}

          <button
            disabled={busy}
            onClick={() =>
              run(() =>
                emitAck('game:submitBid', {
                  amount: bidAmount,
                  options: {
                    highRollerBoost: highRollerBoost && bidAmount >= 10,
                    arbitratorCut,
                    arbitratorNegateAuto,
                    speculatorSiphon,
                    adversaryMarksToSpend: adversaryMarks,
                  },
                })
              )
            }
            className="ml-auto px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 font-extrabold text-xs sm:text-sm hover:from-amber-400 hover:to-yellow-400 disabled:opacity-40 transition shadow-lg shadow-amber-500/20"
          >
            {self.bidSubmitted ? '更新出价' : '确认提交出价'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#111116] border border-zinc-800 rounded-2xl p-3.5 text-center text-xs text-zinc-400">
      {room.phase === 'special_choice'
        ? '⏳ 正在等待获胜者进行特殊卡决策...'
        : '📊 本轮结算完成，即将自动进入下一轮...'}
    </div>
  );
};
