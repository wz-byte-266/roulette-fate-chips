import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, MessageSquare, AlertCircle } from 'lucide-react';
import { emitAck, socket } from './socket';
import { ClientRoomState, PlayerView, ViewMode } from './types';
import { LobbyScreen } from './components/LobbyScreen';
import { TopBar } from './components/TopBar';
import { PlayerTable } from './components/PlayerTable';
import { ActionConsole } from './components/ActionConsole';
import { HostConsole } from './components/HostConsole';
import { ChatPanel, ChatTab } from './components/ChatPanel';
import { GameOverModal, RulesModal, SpecialChoiceModal } from './components/Modals';

export function App() {
  const [room, setRoom] = useState<ClientRoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHostConsole, setShowHostConsole] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const prevPhaseRef = useRef<string | null>(null);

  const [chatTab, setChatTab] = useState<ChatTab>('public');
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const prevThreadCountsRef = useRef<Record<string, number>>({});
  const chatTabRef = useRef(chatTab);
  const activePeerRef = useRef(activePeerId);
  chatTabRef.current = chatTab;
  activePeerRef.current = activePeerId;

  const showError = (msg: string) => {
    setError(msg);
    setTimeout(() => {
      setError((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  useEffect(() => {
    const onRoomState = (next: ClientRoomState) => {
      // Detect new incoming private messages for unread badge
      const prevCounts = prevThreadCountsRef.current;
      const newUnread: Record<string, number> = {};
      for (const [peerId, msgs] of Object.entries(next.privateThreads)) {
        const prevLen = prevCounts[peerId] ?? 0;
        if (msgs.length > prevLen) {
          const added = msgs.slice(prevLen).filter((m) => m.fromId !== next.viewerId).length;
          if (
            added > 0 &&
            !(chatTabRef.current === 'private' && activePeerRef.current === peerId)
          ) {
            newUnread[peerId] = added;
          }
        }
        prevCounts[peerId] = msgs.length;
      }
      if (Object.keys(newUnread).length > 0) {
        setUnreadByPeer((prev) => {
          const copy = { ...prev };
          for (const [pid, cnt] of Object.entries(newUnread)) {
            copy[pid] = (copy[pid] ?? 0) + cnt;
          }
          return copy;
        });
      }

      if (next.phase === 'finished' && prevPhaseRef.current !== 'finished') {
        setSummaryOpen(true);
      } else if (next.phase !== 'finished') {
        setSummaryOpen(false);
      }
      prevPhaseRef.current = next.phase;

      setRoom(next);

      const rawSession = sessionStorage.getItem('rfc_session');
      if (rawSession) {
        try {
          const parsed = JSON.parse(rawSession) as {
            roomCode?: string;
            userId?: string;
            nickname?: string;
            mode?: ViewMode;
          };
          if (parsed.mode !== next.mode) {
            sessionStorage.setItem(
              'rfc_session',
              JSON.stringify({ ...parsed, mode: next.mode })
            );
          }
        } catch {
          // ignore invalid session json
        }
      }
    };

    const onKicked = (payload?: { reason?: string }) => {
      sessionStorage.removeItem('rfc_session');
      setRoom(null);
      setShowHostConsole(false);
      showError(payload?.reason || '你已被房主移出房间');
    };

    socket.on('room:state', onRoomState);
    socket.on('room:kicked', onKicked);

    const restoreSession = async () => {
      const raw = sessionStorage.getItem('rfc_session');
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as {
          roomCode?: string;
          userId?: string;
          nickname?: string;
          mode?: ViewMode;
        };
        if (!saved.userId || !saved.nickname || !saved.mode) return;
        const res = await emitAck<{ roomCode: string; userId: string; mode: ViewMode }>('room:join', {
          nickname: saved.nickname,
          mode: saved.mode,
          existingUserId: saved.userId,
        });
        sessionStorage.setItem(
          'rfc_session',
          JSON.stringify({
            roomCode: res.roomCode,
            userId: res.userId,
            nickname: saved.nickname,
            mode: res.mode,
          })
        );
      } catch {
        sessionStorage.removeItem('rfc_session');
      }
    };

    if (socket.connected) {
      void restoreSession();
    }
    socket.on('connect', restoreSession);

    return () => {
      socket.off('room:state', onRoomState);
      socket.off('room:kicked', onKicked);
      socket.off('connect', restoreSession);
    };
  }, []);

  const handleJoinMainRoom = async (
    nickname: string,
    mode: ViewMode,
    hostPassword?: string
  ) => {
    try {
      const res = await emitAck<{ roomCode: string; userId: string; mode: ViewMode }>('room:join', {
        nickname,
        mode,
        hostPassword,
      });
      sessionStorage.setItem(
        'rfc_session',
        JSON.stringify({ roomCode: res.roomCode, userId: res.userId, nickname, mode: res.mode })
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : '进入大厅失败');
    }
  };

  const handleSelectPrivateChat = (player: PlayerView) => {
    setActivePeerId(player.id);
    setChatTab('private');
    setMobileDrawerOpen(true);
    setUnreadByPeer((prev) => {
      const copy = { ...prev };
      delete copy[player.id];
      return copy;
    });
  };

  const handleSelectPeer = (peerId: string) => {
    setActivePeerId(peerId);
    setUnreadByPeer((prev) => {
      const copy = { ...prev };
      delete copy[peerId];
      return copy;
    });
  };

  const handleTabChange = (tab: ChatTab) => {
    setChatTab(tab);
    if (tab === 'private' && activePeerId) {
      setUnreadByPeer((prev) => {
        const copy = { ...prev };
        delete copy[activePeerId];
        return copy;
      });
    }
  };

  if (!room) {
    return (
      <LobbyScreen
        onJoinMainRoom={handleJoinMainRoom}
        error={error}
      />
    );
  }

  const totalUnread = Object.values(unreadByPeer).reduce((a, b) => a + b, 0);

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <TopBar
        room={room}
        onOpenRules={() => setShowRules(true)}
        onToggleHostConsole={
          room.isHost ? () => setShowHostConsole((v) => !v) : undefined
        }
        showHostConsole={showHostConsole}
      />

      {/* Toast Error */}
      {error && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-red-950/95 border border-red-500/60 text-red-200 px-4 py-2 rounded-xl text-xs font-medium shadow-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-4 flex flex-col lg:flex-row gap-4 pb-20 lg:pb-4">
        {/* Left: Table + Host Console + Action Console */}
        <div className="flex-1 min-w-0 space-y-3 sm:space-y-4">
          {room.isHost && showHostConsole && (
            <HostConsole
              room={room}
              onClose={() => setShowHostConsole(false)}
              onError={showError}
            />
          )}

          <PlayerTable
            room={room}
            onSelectPrivateChat={handleSelectPrivateChat}
          />

          <ActionConsole
            room={room}
            onError={showError}
            onOpenSummary={() => setSummaryOpen(true)}
          />
        </div>

        {/* Right (Desktop): Chat & Battle Log */}
        <aside className="hidden lg:block w-[370px] xl:w-[400px] shrink-0 h-[calc(100vh-5.5rem)] sticky top-16">
          <ChatPanel
            room={room}
            activeTab={chatTab}
            onTabChange={handleTabChange}
            activePeerId={activePeerId}
            onSelectPeer={handleSelectPeer}
            unreadByPeer={unreadByPeer}
            onError={showError}
          />
        </aside>
      </main>

      {/* Mobile Pull-up Drawer for Chat & Battle Log */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-40">
        {mobileDrawerOpen && (
          <div className="h-[62vh] bg-[#0b0b0f] border-t border-amber-500/40 shadow-2xl px-2 pt-2 pb-12">
            <ChatPanel
              room={room}
              activeTab={chatTab}
              onTabChange={handleTabChange}
              activePeerId={activePeerId}
              onSelectPeer={handleSelectPeer}
              unreadByPeer={unreadByPeer}
              onError={showError}
            />
          </div>
        )}

        <button
          onClick={() => setMobileDrawerOpen((v) => !v)}
          className="w-full bg-[#14131a]/95 backdrop-blur-md border-t border-amber-500/30 px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-amber-200"
        >
          <span className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-amber-400" />
            <span>公屏 / 私聊密谈 / 系统战报</span>
            {totalUnread > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold">
                {totalUnread} 条新私聊
              </span>
            )}
          </span>
          {mobileDrawerOpen ? (
            <ChevronDown className="w-4 h-4 text-zinc-400" />
          ) : (
            <ChevronUp className="w-4 h-4 text-zinc-400" />
          )}
        </button>
      </div>

      {/* Modals */}
      <SpecialChoiceModal room={room} onError={showError} />
      <GameOverModal
        room={room}
        open={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        onRestart={
          room.isHost
            ? () => {
                emitAck('host:startGame').catch((err) =>
                  showError(err instanceof Error ? err.message : '重启失败')
                );
              }
            : undefined
        }
        onResetToLobby={
          room.isHost
            ? () => {
                emitAck('host:resetToLobby').catch((err) =>
                  showError(err instanceof Error ? err.message : '重置失败')
                );
              }
            : undefined
        }
      />
      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
    </div>
  );
}

export default App;
