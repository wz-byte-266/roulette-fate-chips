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
import { ClientRoomState, RoomSettings, SkillKey } from '../types';
import { emitAck } from '../socket';
import { BotConfigPanel } from './BotConfigPanel';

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
  const [highRollerAllIn, setHighRollerAllIn] = useState(false);
  const [arbitratorCut, setArbitratorCut] = useState(false);
  const [speculatorSiphon, setSpeculatorSiphon] = useState(false);
  const [busy, setBusy] = useState(false);

  // Reset bidding inputs whenever entering a new round/bidding phase
  useEffect(() => {
    if (room.phase === 'bidding') {
      setBidAmount(self?.submittedBid ?? 0);
      setHighRollerAllIn(room.myRoundSelection?.highRollerAllIn ?? false);
      setArbitratorCut(room.myRoundSelection?.arbitratorCut ?? false);
      setSpeculatorSiphon(room.myRoundSelection?.speculatorSiphon ?? false);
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
      <div className="bg-surface border border-amber-500/30 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-amber-900">
              房间准备中（{room.players.length}/7 人）
            </h3>
            <p className="text-xs text-slate-600">
              凑齐 7 名玩家即可开始；单人测试可直接点击“一键填充 AI 机器人”。
            </p>
          </div>
          {room.isHost && (
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy || room.players.length >= 7}
                onClick={() => run(() => emitAck('host:fillBots'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-900 hover:bg-sky-500/25 text-xs font-semibold disabled:opacity-40 transition"
              >
                <Bot className="w-4 h-4" />
                一键填充 AI 机器人至 7 人
              </button>
              {room.players.some((p) => p.isBot) && (
                <button
                  disabled={busy}
                  onClick={() => run(() => emitAck('host:removeBots'))}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-100 border border-line text-slate-700 hover:bg-slate-200 text-xs transition"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-line text-xs">
            <label className="flex items-center justify-between gap-2 bg-inset border border-line rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-slate-700">观战上帝视角（含玩家私聊）</span>
              <input
                type="checkbox"
                checked={room.settings.spectatorGodView}
                onChange={(e) => updateSetting({ spectatorGodView: e.target.checked })}
                className="accent-amber-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 bg-inset border border-line rounded-xl px-3 py-2 cursor-pointer">
              <span className="text-slate-700">行动期锁私聊</span>
              <input
                type="checkbox"
                checked={room.settings.lockPrivateChatInBidding}
                onChange={(e) =>
                  updateSetting({ lockPrivateChatInBidding: e.target.checked })
                }
                className="accent-amber-500"
              />
            </label>
          </div>
        )}

        {room.isHost && (
          <BotConfigPanel
            players={room.players}
            globalPrompt={room.botGlobalPrompt}
            onError={onError}
          />
        )}
      </div>
    );
  }

  // ==================== 复盘模式 ====================
  if (room.phase === 'finished') {
    return (
      <div className="bg-surface border border-amber-400/50 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 gold-glow">
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-amber-900 flex items-center gap-1.5">
            <Trophy className="w-4 h-4" />
            <span>本局已结束 · 自由复盘模式</span>
          </div>
          <p className="text-xs text-slate-600">
            全员隐藏身份与最终筹码已公开，大家可在公屏大厅自由复盘讨论。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSummary && (
            <button
              onClick={onOpenSummary}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-900 hover:bg-amber-500/30 text-xs font-semibold transition"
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
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 border border-line text-slate-800 hover:bg-slate-200 text-xs font-semibold transition"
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
      <div className="bg-surface border border-line rounded-2xl p-3.5 text-center text-xs text-slate-600">
        {room.mode === 'host'
          ? '👑 当前为【房主上帝视角】主持模式，可通过顶部“房主控制台”把控节奏。'
          : '👁️ 当前为【观战席】视角，可实时查看公屏动态与战报。'}
      </div>
    );
  }

  if (!self.alive) {
    return (
      <div className="bg-surface border border-red-500/30 rounded-2xl p-3.5 text-center text-xs text-red-900">
        💀 你已在本局破产淘汰，现在可以观战并继续在公屏发言。
      </div>
    );
  }

  // ==================== 合并阶段：情报、密谈与暗拍出价 ====================
  if (room.phase === 'bidding') {
    const aliveOthers = room.players.filter((p) => p.alive && p.id !== self.id);
    const aliveAll = room.players.filter((p) => p.alive);
    const extraSkillUses = self.extraSkillUses ?? 0;
    const nativeUses = (key: SkillKey) =>
      self.roleMeta?.skills.some((skill) => skill.key === key) ? self.skills?.[key] ?? 0 : 0;
    const skillUsesLabel = (key: SkillKey) =>
      nativeUses(key) > 0 || extraSkillUses === 0 ? '剩 ' + nativeUses(key) + ' 次' : '消耗 1 次额外机会';

    const bidSkillChanged =
      highRollerAllIn !== (room.myRoundSelection?.highRollerAllIn ?? false) ||
      arbitratorCut !== (room.myRoundSelection?.arbitratorCut ?? false) ||
      speculatorSiphon !== (room.myRoundSelection?.speculatorSiphon ?? false);

    return (
      <div className="bg-surface border border-amber-500/40 rounded-2xl p-3.5 sm:p-4 space-y-4 gold-glow">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold text-amber-900">
            行动与暗拍操作台（自由密谈、技能发动与出价同轮进行）
          </span>
          <span className="text-[11px] text-slate-600">
            点击上方任意玩家卡片可发起 1v1 私聊密谈
          </span>
        </div>

        {extraSkillUses > 0 && (
          <p className="text-xs text-amber-900">
            额外技能机会 {extraSkillUses} 次。可保留到后续回合，发动任意角色的限次技能时使用。
            【转移】会在符合条件时提示。
          </p>
        )}

        {/* Intel Results */}
        {room.myIntelSecret && (
          <div className="bg-amber-500/10 border border-amber-400/40 rounded-xl p-2.5 text-xs space-y-1">
            {room.myIntelSecret.peekedCard && (
              <div className="text-amber-900 font-semibold">
                🔮 【洞悉】本轮隐藏馈赠：{room.myIntelSecret.peekedCard.label}（
                {room.myIntelSecret.peekedCard.description}）
              </div>
            )}
            {room.myIntelSecret.probedPlayers.map((pr) => (
              <div key={pr.playerId} className="text-sky-900">
                🔍 【探底】{pr.seat}号({pr.nickname}) 当前剩余筹码：{pr.chips} 枚（你额外获得 +{Math.floor(pr.chips * 0.2)} 筹码）
              </div>
            ))}
          </div>
        )}

        {/* Role-specific Intel/Target Actions */}
        {(self.role === 'clairvoyant' || extraSkillUses > 0) && self.skills && (
          <div className="space-y-2 pb-3 border-b border-line">
            <div className="flex flex-wrap gap-2 items-center">
              <button
                disabled={
                  busy ||
                  nativeUses('clairvoyant_peek') + extraSkillUses <= 0 ||
                  Boolean(room.myIntelSecret?.peekedCard)
                }
                onClick={() => run(() => emitAck('game:peek'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-900 text-xs font-semibold hover:bg-amber-500/30 disabled:opacity-40 transition"
              >
                <Eye className="w-4 h-4" />
                发动【洞悉】查看本轮馈赠（{skillUsesLabel('clairvoyant_peek')}）
              </button>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-slate-600">
                发动【探底】查看指定玩家剩余筹码（{skillUsesLabel('clairvoyant_probe')}）：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {aliveOthers.map((target) => {
                  const already = room.myIntelSecret?.probedPlayers.some(
                    (p) => p.playerId === target.id
                  );
                  return (
                    <button
                      key={target.id}
                      disabled={busy || nativeUses('clairvoyant_probe') + extraSkillUses <= 0 || already}
                      onClick={() =>
                        run(() => emitAck('game:probe', { targetId: target.id }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-inset border border-line hover:border-sky-400 text-xs text-slate-800 disabled:opacity-40 transition"
                    >
                      {target.seat}号 {target.nickname}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {self.role === 'speculator' && (
          <div className="space-y-1.5 pb-3 border-b border-line">
            <div className="text-xs text-slate-700 flex items-center justify-between">
              <span>
                🦊 选择本轮【偷盗】目标（每轮偷取 10% 筹码，不可连续两轮偷同一人）：
              </span>
              {room.myRoundSelection?.stealTargetId && (
                <button
                  onClick={() => run(() => emitAck('game:setSteal', { targetId: null }))}
                  className="text-[11px] text-red-900 hover:underline"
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
                    disabled={busy || isCooldown}
                    title={isCooldown ? '不可连续两轮对同一人发动偷盗' : ''}
                    onClick={() =>
                      run(() => emitAck('game:setSteal', { targetId: target.id }))
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                      isSelected
                        ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                        : 'bg-inset border-line text-slate-800 hover:border-amber-500/50'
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

        {self.role === 'enforcer' && (
          <div className="space-y-1.5 pb-3 border-b border-line">
            <div className="text-xs text-slate-700 flex items-center justify-between">
              <span>
                🛡️ 选择本轮【看管】目标（每轮可用，不可连续两轮看管同一人，捕获偷盗者罚其 15 筹码给你）：
              </span>
              {room.myRoundSelection?.guardTargetId && (
                <button
                  onClick={() => run(() => emitAck('game:setGuard', { targetId: null }))}
                  className="text-[11px] text-red-900 hover:underline"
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
                    disabled={busy || isCooldown}
                    title={isCooldown ? '不可连续两轮看管同一人' : ''}
                    onClick={() =>
                      run(() => emitAck('game:setGuard', { targetId: target.id }))
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                      isSelected
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-bold'
                        : 'bg-inset border-line text-slate-800 hover:border-emerald-500/50'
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

        {/* Bidding Controls */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gavel className="w-4 h-4 text-amber-700" />
              <span className="text-xs sm:text-sm font-bold text-amber-900">
                全支付暗拍出价台（出价 &gt; 0 立即扣除不退还）
              </span>
            </div>
            {self.bidSubmitted && (
              <span className="text-xs text-emerald-700 font-semibold flex items-center gap-1">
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
                disabled={highRollerAllIn}
                value={highRollerAllIn ? maxChips : bidAmount}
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
                className="w-20 bg-inset border border-amber-500/40 rounded-xl px-2.5 py-1.5 text-center font-mono font-bold text-amber-900 text-sm outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={highRollerAllIn}
                onClick={() => setBidAmount(0)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs text-slate-800 transition"
              >
                弃权 0
              </button>
              <button
                type="button"
                disabled={highRollerAllIn || maxChips < 10}
                onClick={() => setBidAmount(Math.min(maxChips, 10))}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs text-amber-900 disabled:opacity-40 transition"
              >
                出价 10
              </button>
              <button
                type="button"
                disabled={highRollerAllIn}
                onClick={() => setBidAmount(maxChips)}
                className="px-2.5 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 hover:bg-red-500/30 text-xs text-red-900 font-semibold transition"
              >
                出价全部 {maxChips}
              </button>
            </div>
          </div>

          {bidSkillChanged && (
            <p role="status" className="text-xs font-semibold text-amber-900">
              出价技能选择有变更，提交后才会在结算时生效。
            </p>
          )}
          {/* Role Bid Skill Toggles */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(self.role === 'high_roller' || extraSkillUses > 0) && self.skills && (
              <>
                <button
                  type="button"
                  aria-pressed={highRollerAllIn}
                  disabled={busy || nativeUses('high_roller_all_in') + extraSkillUses <= 0 || maxChips <= 0}
                  onClick={() => {
                    const next = !highRollerAllIn;
                    setHighRollerAllIn(next);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                    highRollerAllIn
                      ? 'bg-red-700 text-white border-red-400'
                      : 'bg-inset border-line text-slate-700'
                  } disabled:opacity-40`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  发动【梭哈】All-in（{skillUsesLabel('high_roller_all_in')} · 赢则不扣筹码且收益+100%）
                </button>
                {self.role === 'high_roller' && !highRollerAllIn && bidAmount >= 10 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-900 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2 py-1">
                    <Zap className="w-3 h-3" />
                    出价≥10 将自动触发【狂赌】正向收益+60%
                  </span>
                )}
              </>
            )}

            {(self.role === 'arbitrator' || extraSkillUses > 0) && self.skills && (
              <button
                type="button"
                aria-pressed={arbitratorCut}
                disabled={busy || nativeUses('arbitrator_cut') + extraSkillUses <= 0}
                onClick={() => setArbitratorCut((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                  arbitratorCut
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-inset border-line text-slate-700'
                } disabled:opacity-40`}
              >
                <Swords className="w-3.5 h-3.5" />
                发动【平裁】强制扣除本轮收益者30%（{skillUsesLabel('arbitrator_cut')}）
              </button>
            )}

            {(self.role === 'speculator' || extraSkillUses > 0) && self.skills && (
              <button
                type="button"
                aria-pressed={speculatorSiphon}
                disabled={busy || nativeUses('speculator_siphon') + extraSkillUses <= 0}
                onClick={() => setSpeculatorSiphon((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                  speculatorSiphon
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-inset border-line text-slate-700'
                } disabled:opacity-40`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                发动【截利】偷取30%效果筹码（{skillUsesLabel('speculator_siphon')}）
              </button>
            )}

            <button
              disabled={busy}
              onClick={() =>
                run(() =>
                  emitAck('game:submitBid', {
                    amount: highRollerAllIn ? maxChips : bidAmount,
                    options: {
                      highRollerAllIn,
                      arbitratorCut,
                      speculatorSiphon,
                    },
                  })
                )
              }
              className="ml-auto px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 font-extrabold text-xs sm:text-sm hover:from-amber-400 hover:to-yellow-400 disabled:opacity-40 transition shadow-lg shadow-amber-500/20"
            >
              {bidSkillChanged ? '提交出价与技能' : self.bidSubmitted ? '更新出价' : '确认提交出价'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface border border-line rounded-2xl p-3.5 text-center text-xs text-slate-600">
      {room.phase === 'special_choice'
        ? '⏳ 正在等待获胜者进行特殊卡决策...'
        : '📊 本轮结算完成，等待主持人推进下一轮...'}
    </div>
  );
};
