import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Lock,
  MessageCircle,
  ScrollText,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { ClientRoomState, PlayerView } from '../types';
import { emitAck } from '../socket';

export type ChatTab = 'public' | 'private' | 'battle';

interface ChatPanelProps {
  room: ClientRoomState;
  activeTab: ChatTab;
  onTabChange: (tab: ChatTab) => void;
  activePeerId: string | null;
  onSelectPeer: (peerId: string) => void;
  unreadByPeer: Record<string, number>;
  onError: (msg: string) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  room,
  activeTab,
  onTabChange,
  activePeerId,
  onSelectPeer,
  unreadByPeer,
  onError,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [selectedConversation, setConversationFilter] = useState<string>('ALL');
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const prevTabKeyRef = useRef<string>('');
  const prevMsgCountRef = useRef<number>(0);

  const otherPlayers: PlayerView[] = room.players.filter(
    (p) => p.id !== room.viewerId
  );
  const totalUnread = Object.values(unreadByPeer).reduce((a, b) => a + b, 0);

  const isPrivateLocked =
    room.phase === 'bidding' && room.settings.lockPrivateChatInBidding;

  const publicLogs = room.logs.filter(
    (l) => l.type === 'public' || l.type === 'whisper_notice' || l.type === 'system'
  );
  const battleLogs = room.logs.filter(
    (l) => l.type === 'battle' || l.type === 'host_audit' || l.type === 'system'
  );

  const activeThread = activePeerId ? room.privateThreads[activePeerId] ?? [] : [];

  const conversationFilter = room.allPrivateThreads?.some((thread) => thread.convKey === selectedConversation)
    ? selectedConversation
    : 'ALL';
  const observedPrivateCount =
    room.allPrivateThreads
      ? conversationFilter === 'ALL'
        ? room.allPrivateThreads.reduce((s, t) => s + t.messages.length, 0)
        : room.allPrivateThreads.find((t) => t.convKey === conversationFilter)?.messages.length ?? 0
      : 0;

  const currentTabKey = `${activeTab}:${activePeerId ?? ''}:${conversationFilter}`;
  const currentMsgCount =
    activeTab === 'public'
      ? publicLogs.length
      : activeTab === 'battle'
      ? battleLogs.length + room.myBills.length
      : room.allPrivateThreads
      ? observedPrivateCount
      : activeThread.length;

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceToBottom <= 48;
  };

  // 打开或切换标签/私聊对象时，直接瞬时定位到最底部（无滚动动画）
  useLayoutEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
    shouldAutoScrollRef.current = true;
    prevTabKeyRef.current = currentTabKey;
    prevMsgCountRef.current = currentMsgCount;
  }, [activeTab, activePeerId, conversationFilter]);

  // 仅当当前标签实际有新消息到达，且玩家处于底部附近时才平滑滚动到底部
  useEffect(() => {
    if (prevTabKeyRef.current !== currentTabKey) {
      prevTabKeyRef.current = currentTabKey;
      prevMsgCountRef.current = currentMsgCount;
      return;
    }
    if (currentMsgCount > prevMsgCountRef.current && shouldAutoScrollRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    prevMsgCountRef.current = currentMsgCount;
  }, [currentTabKey, currentMsgCount]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      if (activeTab === 'public') {
        await emitAck('chat:public', { text: clean });
      } else if (activeTab === 'private' && activePeerId) {
        await emitAck('chat:private', { targetId: activePeerId, text: clean });
      }
      shouldAutoScrollRef.current = true;
      setText('');
    } catch (err) {
      onError(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-surface border border-amber-500/25 rounded-2xl overflow-hidden">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-line bg-inset">
        <button
          onClick={() => onTabChange('public')}
          className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition ${
            activeTab === 'public'
              ? 'border-amber-400 text-amber-900 bg-amber-500/5'
              : 'border-transparent text-slate-600 hover:text-slate-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          公屏大厅
        </button>

        <button
          onClick={() => onTabChange('private')}
          className={`relative py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition ${
            activeTab === 'private'
              ? 'border-amber-400 text-amber-900 bg-amber-500/5'
              : 'border-transparent text-slate-600 hover:text-slate-800'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          私聊密谈
          {totalUnread > 0 && (
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          )}
        </button>

        <button
          onClick={() => onTabChange('battle')}
          className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition ${
            activeTab === 'battle'
              ? 'border-amber-400 text-amber-900 bg-amber-500/5'
              : 'border-transparent text-slate-600 hover:text-slate-800'
          }`}
        >
          <ScrollText className="w-3.5 h-3.5" />
          系统战报
        </button>
      </div>

      {/* Private Chat Peer Selector */}
      {activeTab === 'private' && (
        <div className="border-b border-line bg-surface p-2 flex gap-1.5 overflow-x-auto">
          {room.allPrivateThreads ? (
            <>
              <button
                onClick={() => setConversationFilter('ALL')}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-xs border transition ${
                  conversationFilter === 'ALL'
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                    : 'bg-inset border-line text-slate-700 hover:border-slate-400'
                }`}
              >
                全部私聊 ({room.allPrivateThreads.reduce((s, t) => s + t.messages.length, 0)})
              </button>
              {room.allPrivateThreads.map((t) => (
                <button
                  key={t.convKey}
                  onClick={() => setConversationFilter(t.convKey)}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-xs border transition ${
                    conversationFilter === t.convKey
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                      : 'bg-inset border-line text-slate-700 hover:border-slate-400'
                  }`}
                >
                  {t.title} ({t.messages.length})
                </button>
              ))}
            </>
          ) : room.mode !== 'player' ? (
            <span className="text-[11px] text-slate-500 px-2 py-1">
              观战席无法查看玩家私聊记录
            </span>
          ) : (
            otherPlayers.map((p) => {
              const unread = unreadByPeer[p.id] ?? 0;
              const selected = activePeerId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => onSelectPeer(p.id)}
                  className={`relative shrink-0 px-2.5 py-1 rounded-lg text-xs border transition ${
                    selected
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                      : 'bg-inset border-line text-slate-700 hover:border-slate-400'
                  }`}
                >
                  {p.seat}号 {p.nickname}
                  {unread > 0 && !selected && (
                    <span className="ml-1 inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-700 text-white text-[10px] font-bold">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Message Body */}
      <div
        ref={listRef}
        onScroll={handleListScroll}
        className="flex-1 overflow-y-auto p-3 space-y-2 text-xs"
      >
        {activeTab === 'public' && (
          <>
            {publicLogs.map((l) => (
              <div
                key={l.id}
                className={`leading-relaxed break-words ${
                  l.type === 'whisper_notice'
                    ? 'text-slate-500 italic text-[11px] bg-inset px-2 py-1 rounded'
                    : l.type === 'system'
                    ? 'text-amber-900 bg-amber-500/5 border border-amber-500/15 px-2.5 py-1.5 rounded-lg'
                    : 'text-slate-800'
                }`}
              >
                {l.text}
              </div>
            ))}
          </>
        )}

        {activeTab === 'private' && (
          <>
            {room.allPrivateThreads ? (
              (() => {
                const list =
                  conversationFilter === 'ALL'
                    ? room.allPrivateThreads
                        .flatMap((t) => t.messages)
                        .sort((a, b) => a.timestamp - b.timestamp)
                    : room.allPrivateThreads.find((t) => t.convKey === conversationFilter)
                        ?.messages ?? [];
                if (list.length === 0) {
                  return (
                    <div className="text-slate-500 text-center py-8">
                      暂无玩家私聊记录
                    </div>
                  );
                }
                return list.map((m) => (
                  <div
                    key={m.id}
                    className="bg-inset border border-line rounded-xl px-3 py-2 space-y-0.5"
                  >
                    <div className="text-[10px] text-amber-900 font-semibold">
                      {m.fromSeat}号({m.fromName}) → {m.toSeat}号({m.toName})
                    </div>
                    <div className="text-slate-950 break-words">{m.text}</div>
                  </div>
                ));
              })()
            ) : room.mode !== 'player' ? (
              <div className="text-slate-500 text-center py-8">
                观战席无法查看玩家私聊内容
              </div>
            ) : !activePeerId ? (
              <div className="text-slate-500 text-center py-8">
                请选择上方玩家标签或点击牌桌头像发起 1v1 密谈
              </div>
            ) : activeThread.length === 0 ? (
              <div className="text-slate-500 text-center py-8">
                暂无私聊记录。发送消息后公屏将触发灰色密谈提示（同一对玩家每 60 秒最多提示一次）。
              </div>
            ) : (
              activeThread.map((m) => {
                const isMine = m.fromId === room.viewerId;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[10px] text-slate-500 mb-0.5">
                      {isMine ? '我' : `${m.fromSeat}号(${m.fromName})`}
                    </span>
                    <div
                      className={`max-w-[85%] px-3 py-1.5 rounded-xl break-words ${
                        isMine
                          ? 'bg-amber-500/20 border border-amber-500/40 text-amber-900'
                          : 'bg-slate-100 border border-line text-slate-950'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {activeTab === 'battle' && (
          <div className="space-y-3">
            {room.myBills.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-amber-900">
                  📜 我的个人账单明细
                </div>
                {room.myBills
                  .slice()
                  .reverse()
                  .map((b) => (
                    <div
                      key={b.round}
                      className="bg-amber-500/5 border border-amber-500/25 rounded-xl p-2.5 space-y-1"
                    >
                      <div className="flex justify-between text-[11px] font-bold text-amber-900">
                        <span>第 {b.round} 轮账单</span>
                        <span className="font-mono">
                          {b.startChips} → {b.endChips} 筹码
                        </span>
                      </div>
                      {b.lines.map((line, i) => (
                        <div key={i} className="text-[11px] text-slate-700">
                          • {line}
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-600">
                ⚔️ 公共战报日志
              </div>
              {battleLogs.map((l) => (
                <div
                  key={l.id}
                  className={`px-2.5 py-1.5 rounded-lg leading-relaxed ${
                    l.type === 'host_audit'
                      ? 'bg-purple-500/10 border border-purple-500/30 text-purple-900 flex items-start gap-1.5'
                      : l.type === 'battle'
                      ? 'bg-inset border border-line text-slate-800'
                      : 'text-amber-900 text-[11px]'
                  }`}
                >
                  {l.type === 'host_audit' && (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-purple-700" />
                  )}
                  <span>{l.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input Footer */}
      {activeTab === 'public' && (
        <form
          onSubmit={handleSend}
          className="p-2 border-t border-line bg-inset flex gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="在公屏发言（所有人可见）..."
            className="flex-1 bg-inset border border-line focus:border-amber-500 rounded-xl px-3 py-1.5 text-xs text-slate-950 outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="px-3 py-1.5 rounded-xl bg-amber-500 text-zinc-950 font-bold text-xs hover:bg-amber-400 disabled:opacity-40 transition"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      {activeTab === 'private' && room.mode === 'player' && activePeerId && (
        <form
          onSubmit={handleSend}
          className="p-2 border-t border-line bg-inset flex gap-2 items-center"
        >
          {isPrivateLocked ? (
            <div className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs text-red-900 bg-red-500/10 border border-red-500/30 rounded-xl">
              <Lock className="w-3.5 h-3.5" />
              静默出价阶段已锁定 1v1 私聊
            </div>
          ) : (
            <>
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="发送私密消息（公屏将提示正在传话）..."
                className="flex-1 bg-inset border border-line focus:border-amber-500 rounded-xl px-3 py-1.5 text-xs text-slate-950 outline-none"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="px-3 py-1.5 rounded-xl bg-amber-500 text-zinc-950 font-bold text-xs hover:bg-amber-400 disabled:opacity-40 transition"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
};
