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
  const [marks, setMarks] = useState(1);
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
          <span>轮盘特殊决策（请于 20 秒内选择）</span>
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

        {pending.type === 'ARBITRATOR_NEGATE' && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300">
              你拍到了负面馈赠【{pending.card.label}】！是否消耗 1 次【抵消】（剩余 {self.skills?.arbitrator_negate ?? 0} 次）完全免疫本次扣分？
            </p>
            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={() => submit({ negate: true })}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-bold text-xs hover:bg-emerald-400 flex items-center justify-center gap-1.5"
              >
                <Shield className="w-4 h-4" />
                发动【抵消】免疫
              </button>
              <button
                disabled={busy}
                onClick={() => submit({ negate: false })}
                className="flex-1 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 font-semibold text-xs hover:bg-zinc-700"
              >
                保留次数，承受扣分
              </button>
            </div>
          </div>
        )}

        {pending.type === 'ADVERSARY_MARKS' && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300">
              恭喜拍得正向馈赠【{pending.card.label}】！你当前拥有 {self.marks ?? 0} 枚【厄难印记】，每消耗 1 枚可使本次馈赠效果 +50%。
            </p>
            <div className="flex items-center gap-3">
              <Flame className="w-4 h-4 text-orange-400" />
              <input
                type="range"
                min={0}
                max={self.marks ?? 0}
                value={marks}
                onChange={(e) => setMarks(Number(e.target.value))}
                className="flex-1 accent-orange-500"
              />
              <span className="font-mono text-sm font-bold text-orange-300">
                {marks} 枚 (+{marks * 50}%)
              </span>
            </div>
            <button
              disabled={busy}
              onClick={() => submit({ marksToSpend: marks })}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950 font-extrabold text-xs"
            >
              确认消耗 {marks} 枚印记并结算
            </button>
          </div>
        )}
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
    { name: '1. 逐利者', desc: '【复利(被动)】出价0结算+3筹码；【清场收益(被动)】场上每淘汰1名其他玩家立刻+20筹码。' },
    { name: '2. 豪客', desc: '【豪出(2次)】出价≥10且拿下正向数值/倍率卡时，馈赠效果额外+50%（如+20变+30，×2变×3）。' },
    { name: '3. 窥命师', desc: '【洞悉(5次)】前置阶段私密查看本轮隐藏馈赠；【探底(2次)】前置阶段私密查看1名玩家剩余筹码。' },
    { name: '4. 制衡者', desc: '【平裁(1次)】出价阶段削弱本轮正向馈赠50%；【抵消(1次)】拍到负面卡时可完全抵消扣分。' },
    { name: '5. 投机者(小偷)', desc: '【偷盗(5次)】前置偷取目标扣费后剩余筹码的10%（不可连偷同一人）；【截利(2次)】抽走本轮正向馈赠获胜者40%收益。' },
    { name: '6. 逆命者', desc: '【厄积】出价>0未拍到/吃到负面卡/被偷盗均得1枚印记；拍下正向卡可消耗N枚印记，每枚效果+50%。' },
    { name: '7. 执筹官(保安)', desc: '【筹衡(被动)】任意玩家拿倍率卡时获其净收益15%系统奖励；【约束(2次)】看管1人，若小偷偷盗该目标则失败并罚扣8筹码。' },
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
