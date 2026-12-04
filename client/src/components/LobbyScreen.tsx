import React, { useState } from 'react';
import { Crown, Eye, Coins, Sparkles, Users, ShieldAlert, Lock } from 'lucide-react';
import { ViewMode } from '../types';

interface LobbyScreenProps {
  onJoinMainRoom: (
    nickname: string,
    mode: ViewMode,
    hostPassword?: string
  ) => Promise<void>;
  error: string | null;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  onJoinMainRoom,
  error,
}) => {
  const [nickname, setNickname] = useState('');
  const [mode, setMode] = useState<ViewMode>('player');
  const [hostPassword, setHostPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim()) return;
    if (mode === 'host' && !hostPassword.trim()) return;
    setLoading(true);
    try {
      await onJoinMainRoom(
        nickname.trim(),
        mode,
        mode === 'host' ? hostPassword.trim() : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-slate-950 flex flex-col items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle gold ambient glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-amber-500/10 blur-[120px]" />

      <div className="w-full max-w-md z-10 space-y-6">
        {/* Title */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-900 text-xs font-medium tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            全支付暗拍 · 信息差 · 7人心理博弈
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-amber-900 via-amber-800 to-orange-800 bg-clip-text text-transparent">
            轮盘 · 命运筹码
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Roulette: Fate Chips — 全员同厅 15 轮全支付暗拍生存战
          </p>
        </div>

        {/* Main Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-surface/95 border border-amber-500/25 rounded-2xl p-5 sm:p-6 shadow-2xl gold-glow space-y-5"
        >
          {error && (
            <div className="bg-red-500/10 border border-red-500/40 text-red-900 text-xs rounded-lg px-3 py-2 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Nickname */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-amber-900">
              你的玩家昵称
            </label>
            <input
              type="text"
              maxLength={12}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="输入昵称（例如：暗夜赌神）"
              className="w-full bg-inset border border-line focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-500 outline-none transition"
            />
          </div>

          {/* Identity Mode */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-amber-900">
              选择身份模式
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMode('player')}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border text-xs font-medium transition ${
                  mode === 'player'
                    ? 'bg-amber-500/15 border-amber-400 text-amber-900'
                    : 'bg-inset border-line text-slate-600 hover:border-line'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>玩家参战</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('host')}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border text-xs font-medium transition ${
                  mode === 'host'
                    ? 'bg-amber-500/15 border-amber-400 text-amber-900'
                    : 'bg-inset border-line text-slate-600 hover:border-line'
                }`}
              >
                <Crown className="w-4 h-4" />
                <span>主持人</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('spectator')}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border text-xs font-medium transition ${
                  mode === 'spectator'
                    ? 'bg-amber-500/15 border-amber-400 text-amber-900'
                    : 'bg-inset border-line text-slate-600 hover:border-line'
                }`}
              >
                <Eye className="w-4 h-4" />
                <span>观战席</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {mode === 'player' && '加入 7 人牌桌，随机分配隐藏角色参与 15 轮博弈。'}
              {mode === 'host' && '验证主持人密码后进入上帝视角控制台（不参与游戏，可查看全员底牌与所有私聊记录）。'}
              {mode === 'spectator' && '进入观战席，可实时看公屏、战报与存活状态。'}
            </p>
          </div>

          {/* Host Password */}
          {mode === 'host' && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-amber-900">
                <Lock className="w-3.5 h-3.5 text-amber-700" />
                <span>主持人密码</span>
              </label>
              <input
                type="password"
                value={hostPassword}
                onChange={(e) => setHostPassword(e.target.value)}
                placeholder="请输入主持人密码（默认 888888）"
                className="w-full bg-inset border border-amber-500/40 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-500 outline-none transition"
              />
            </div>
          )}

          {/* Enter Main Room */}
          <button
            type="submit"
            disabled={
              loading ||
              !nickname.trim() ||
              (mode === 'host' && !hostPassword.trim())
            }
            className="w-full py-3 rounded-xl font-bold text-sm bg-gradient-to-r from-amber-500 to-yellow-500 text-zinc-950 hover:from-amber-400 hover:to-yellow-400 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg shadow-amber-500/20"
          >
            {loading ? '正在进入...' : '进入游戏大厅'}
          </button>
        </form>

        {/* Core Rules Summary */}
        <div className="bg-inset border border-line rounded-xl p-4 text-xs text-slate-600 space-y-1.5">
          <div className="flex items-center gap-1.5 text-amber-900 font-semibold">
            <Coins className="w-3.5 h-3.5" />
            <span>核心规则速览</span>
          </div>
          <p>• 初始筹码 20 枚，共 15 轮，筹码 ≤ 0 立即破产淘汰。</p>
          <p>• <strong className="text-slate-800">全支付暗拍</strong>：出价 &gt; 0 立即扣除且不退还；最高出价平局则流拍。</p>
          <p>• 7 大隐藏身份各怀绝技，私聊密谈会在公屏触发灰色传话提示。</p>
        </div>
      </div>
    </div>
  );
};
