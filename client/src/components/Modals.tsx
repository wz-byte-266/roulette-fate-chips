import React, { useState } from 'react';
import { Crown, Flame, Shield, Sparkles, Swords, Trophy, X } from 'lucide-react';
import { ClientRoomState, SKILL_NAMES, SkillKey } from '../types';
import { emitAck } from '../socket';

export const SpecialChoiceModal: React.FC<{
  room: ClientRoomState;
  onError: (msg: string) => void;
}> = ({ room, onError }) => {
  const pending = room.pendingDecision;
  const self = room.players.find((p) => p.id === room.viewerId);
  const [busy, setBusy] = useState(false);

  if (room.phase !== 'special_choice' || !pending || pending.playerId !== room.viewerId || !self) {
    return null;
  }

  const submit = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await emitAck('game:resolveSpecial', payload);
    } catch (err) {
      onError(err instanceof Error ? err.message : '决策失败');
    } finally {
      setBusy(false);
    }
  };

  const limitedSkills =
    self.roleMeta?.skills
      .map((s) => s.key)
      .filter((k): k is SkillKey => Boolean(k)) ?? [];
  const aliveOthers = room.players.filter((p) => p.alive && p.id !== self.id);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#121118] border border-amber-400/60 rounded-2xl p-5 space-y-4 shadow-2xl gold-glow">
        <div className="flex items-center gap-2 text-amber-300 font-extrabold text-base">
          <Sparkles className="w-5 h-5" />
          <span>轮盘特殊决策</span>
        </div>

        {pending.type === 'EXTRA_SKILL' && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300">
              恭喜拍得【添加一次技能使用机会】！请选择一个你的限次技能，使其剩余次数 +1：
            </p>
            <div className="grid grid-cols-1 gap-2">
              {limitedSkills.map((sk) => (
                <button
                  key={sk}
                  disabled={busy}
                  onClick={() => submit({ skillKey: sk })}
                  className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-amber-500/20 border border-amber-500/40 text-sm font-semibold text-amber-200 transition"
                >
                  <span>【{SKILL_NAMES[sk]}】</span>
                  <span className="text-xs font-mono text-zinc-400">
                    当前 {self.skills?.[sk] ?? 0} → {(self.skills?.[sk] ?? 0) + 1} 次
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {pending.type === 'PLUNDER_50' && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300">
              恭喜拍得【掠夺一人50%的筹码】！请选择一名存活玩家，立即掠夺其当前筹码的 50%（向下取整）：
            </p>
            <div className="grid grid-cols-2 gap-2">
              {aliveOthers.map((p) => (
                <button
                  key={p.id}
                  disabled={busy}
                  onClick={() => submit({ targetId: p.id })}
                  className="px-3 py-2.5 rounded-xl bg-zinc-900 hover:bg-red-500/20 border border-red-500/40 text-xs font-semibold text-zinc-100 transition flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-3.5 h-3.5 text-red-400" />
                  {p.seat}号 {p.nickname}
                </button>
              ))}
            </div>
          </div>
        )}

        {pending.type === 'ARBITRATOR_TRANSFER' && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300">
              {pending.card.type === 'PLUNDER_50'
                ? `你成为了【${pending.card.label}】的掠夺目标！`
                : `你拍到了负面馈赠【${pending.card.label}】！`}
              是否消耗 1 次【转移】（剩余 {self.skills?.arbitrator_transfer ?? 0} 次）将其转移给其他玩家？
            </p>
            <div className="grid grid-cols-2 gap-2">
              {aliveOthers
                .filter(
                  (p) =>
                    pending.card.type !== 'PLUNDER_50' ||
                    p.id !==
                      (pending.remainingSettlementData?.currentTargetWinnerId ??
                        pending.remainingSettlementData?.winnerIds?.[0])
                )
                .map((p) => (
                  <button
                    key={p.id}
                    disabled={busy}
                    onClick={() => submit({ transferTargetId: p.id })}
                    className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-emerald-500/20 border border-emerald-500/40 text-xs font-semibold text-zinc-100 transition flex items-center justify-center gap-1.5"
                  >
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    转移给 {p.seat}号 {p.nickname}
                  </button>
                ))}
            </div>
            <button
              disabled={busy}
              onClick={() => submit({ transferTargetId: null })}
              className="w-full py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-xs hover:bg-zinc-700"
            >
              保留次数，自己承受
            </button>
          </div>
        )}

        {pending.type === 'ADVERSARY_MARKS' && (() => {
          const winnerIds = pending.remainingSettlementData?.winnerIds ?? [];
          const isWinner = winnerIds.includes(self.id);
          const hasWinner = winnerIds.length > 0;
          const isPositive =
            pending.card.category === 'positive_add' ||
            pending.card.category === 'positive_mul';
          const myBid = self.submittedBid ?? 0;
          const myMarks = self.marks ?? 0;

          return (
            <div className="space-y-3">
              <p className="text-xs text-zinc-300">
                本轮馈赠为【{pending.card.label}】，你当前拥有{' '}
                <span className="text-orange-300 font-bold">{myMarks} 枚【印记】</span>
                （不可叠加），请选择是否消耗印记：
              </p>
              <div className="space-y-2">
                {isWinner && isPositive && (
                  <>
                    <button
                      disabled={busy || myMarks < 3}
                      onClick={() => submit({ adversaryMarkMode: 'boost_100' })}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950 font-extrabold text-xs disabled:opacity-40 flex items-center justify-between"
                    >
                      <span className="flex items-center gap-1.5">
                        <Flame className="w-4 h-4" />
                        消耗 3 枚：本次收益 +100%（翻倍）
                      </span>
                      <span className="font-mono">3 枚</span>
                    </button>
                    <button
                      disabled={busy || myMarks < 1}
                      onClick={() => submit({ adversaryMarkMode: 'boost_50' })}
                      className="w-full py-2.5 px-3 rounded-xl bg-orange-500/20 border border-orange-400/50 text-orange-200 font-bold text-xs disabled:opacity-40 flex items-center justify-between"
                    >
                      <span>消耗 1 枚：本次馈赠收益 +50%</span>
                      <span className="font-mono">1 枚</span>
                    </button>
                  </>
                )}

                {!isWinner && hasWinner && isPositive && (
                  <button
                    disabled={busy || myMarks < 2}
                    onClick={() => submit({ adversaryMarkMode: 'share_20' })}
                    className="w-full py-2.5 px-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold text-xs disabled:opacity-40 flex items-center justify-between"
                  >
                    <span>消耗 2 枚：获得不属于自己馈赠的 20% 收益（对方不扣除）</span>
                    <span className="font-mono">2 枚</span>
                  </button>
                )}

                {myBid > 0 && (
                  <button
                    disabled={busy || myMarks < 1}
                    onClick={() => submit({ adversaryMarkMode: 'refund_bid' })}
                    className="w-full py-2.5 px-3 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 font-bold text-xs disabled:opacity-40 flex items-center justify-between"
                  >
                    <span>消耗 1 枚：挽回本轮出价损失的 {myBid} 筹码</span>
                    <span className="font-mono">1 枚</span>
                  </button>
                )}

                <button
                  disabled={busy}
                  onClick={() => submit({ adversaryMarkMode: 'none' })}
                  className="w-full py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold text-xs"
                >
                  暂不消耗印记，直接结算
                </button>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};

export const GameOverModal: React.FC<{
  room: ClientRoomState;
  open: boolean;
  onClose: () => void;
  onRestart?: () => void;
  onResetToLobby?: () => void;
}> = ({ room, open, onClose, onRestart, onResetToLobby }) => {
  if (room.phase !== 'finished' || !open) return null;

  const sorted = [...room.players].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return (b.chips ?? 0) - (a.chips ?? 0);
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#111116] border border-amber-400/60 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl gold-glow max-h-[90vh] overflow-y-auto">
        <div className="text-center space-y-1">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 text-amber-300 mb-1">
            <Trophy className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-extrabold text-amber-300">
            终局结算 · 命运揭晓
          </h2>
          <p className="text-xs text-zinc-400">
            共进行 {room.round} 轮博弈，全员隐藏身份与最终筹码已公开
          </p>
        </div>

        <div className="space-y-2">
          {sorted.map((p, idx) => {
            const isWin = room.winnerIds.includes(p.id);
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
                  isWin
                    ? 'bg-amber-500/15 border-amber-400 text-amber-100'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-zinc-400 w-4">
                    #{idx + 1}
                  </span>
                  <div>
                    <div className="font-bold flex items-center gap-1">
                      {isWin && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                      <span>
                        {p.seat}号 {p.nickname}
                      </span>
                    </div>
                    <div className="text-[11px] text-amber-300/80">
                      身份：{p.roleMeta?.name ?? '-'}
                      {!p.alive && ` · 第 ${p.eliminatedRound} 轮破产`}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono font-extrabold text-sm text-yellow-300">
                  {p.chips ?? 0} 枚
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500/20 border border-amber-400/50 hover:bg-amber-500/30 text-amber-200 font-bold text-xs"
          >
            进入复盘桌面（公屏聊天）
          </button>
          {room.isHost && onRestart && (
            <button
              onClick={onRestart}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 font-extrabold text-xs hover:from-amber-400 hover:to-yellow-400"
            >
              原班人马重新开局
            </button>
          )}
          {room.isHost && onResetToLobby && (
            <button
              onClick={onResetToLobby}
              className="py-2.5 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-xs"
            >
              重置回大厅
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const RulesModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;
  const roles = [
    { name: '1. 逐利者', desc: '【复利】未参与出价额外+5筹码；【被动1】当轮无人出价额外+10筹码；【被动2】每当一人破产额外+20筹码。' },
    { name: '2. 豪赌客', desc: '【狂赌(被动)】单轮出价≥10且拿下馈赠，正向收益额外+60%；【梭哈(1次)】出价所有筹码，若拿下馈赠则不扣除筹码且收益+100%（不与狂赌叠加）。' },
    { name: '3. 窥命师', desc: '【洞悉(3次)】查看本轮随机馈赠效果；【探底(2次)】查看一名玩家剩余筹码并额外获得他20%筹码（对方不扣除）。' },
    { name: '4. 制衡者', desc: '【抽衡(被动)】出价结束后收获其他玩家总出价筹码的50%；【平裁(1次)】指定本轮收益者强制扣除30%；【转移(1次)】将负面馈赠（含掠夺卡）转移给一名玩家。' },
    { name: '5. 投机者(小偷)', desc: '【截利(1次)】锁定本轮收益者偷取其效果筹码的30%；【偷盗(每轮)】选1人偷10%筹码，不能连续两轮偷同一人。' },
    { name: '6. 逆命者', desc: '【印记】开局拥有5枚（不可叠加）。消耗3枚：本次收益+100%；消耗1枚（二选一）：本次馈赠收益+50% 或 挽回本轮出价损失；消耗2枚：获得他人馈赠的20%收益（对方不扣除）。' },
    { name: '7. 执筹官(保安)', desc: '【筹衡(被动)】有人拿到倍率馈赠(×2/×3/×5)结算后获其收益20%；【看管(每轮)】指定1人看管（不能连续两轮同一人），目标不会被偷，捕获小偷罚15筹码给你，不足15直接破产。' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#111116] border border-amber-500/30 rounded-2xl p-5 space-y-3 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
          <h3 className="text-sm font-bold text-amber-300">7 大角色图鉴与规则</h3>
          <button onClick={onClose} className="p-1 text-zinc-400 hover:text-zinc-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2 text-xs">
          {roles.map((r) => (
            <div key={r.name} className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-2.5">
              <div className="font-bold text-amber-300 mb-0.5">{r.name}</div>
              <div className="text-zinc-300 leading-relaxed">{r.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
