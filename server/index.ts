import express from 'express';
import http from 'node:http';
import cors from 'cors';
import { Server } from 'socket.io';
import { RoomManager } from './roomManager.js';
import { BotLLMConfig, RoomSettings, SkillKey, ViewMode } from './types.js';
import { BidSubmissionOptions, SpecialDecisionPayload } from './gameEngine.js';

const PORT = Number(process.env.PORT ?? 3001);

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'roulette-fate-chips' });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const roomManager = new RoomManager(io);

function safeHandler<T extends unknown[]>(
  fn: (...args: T) => void | Promise<void>
) {
  return async (...args: T) => {
    const maybeAck = args[args.length - 1];
    const ack = typeof maybeAck === 'function' ? maybeAck : null;
    try {
      await fn(...args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '操作失败';
      if (ack) {
        ack({ ok: false, error: msg });
      }
    }
  };
}

io.on('connection', (socket) => {
  socket.on(
    'room:join',
    safeHandler(
      (
        payload: {
          nickname: string;
          mode: ViewMode;
          hostPassword?: string;
          existingUserId?: string;
        },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.joinMainRoom(
          socket.id,
          payload.nickname || '玩家',
          payload.mode || 'player',
          payload.hostPassword,
          payload.existingUserId
        );
        ack?.({ ok: true, ...res });
      }
    )
  );

  // Host actions
  socket.on(
    'host:updateSettings',
    safeHandler(
      (
        payload: { patch: Partial<RoomSettings>; hostNickname?: string },
        ack?: (res: unknown) => void
      ) => {
        roomManager.updateSettings(socket.id, payload.patch, payload.hostNickname);
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'host:fillBots',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.fillBots(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:removeBots',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.removeBots(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:updateBotConfig',
    safeHandler(
      (
        payload: { botId: string; patch: Partial<BotLLMConfig> },
        ack?: (res: unknown) => void
      ) => {
        roomManager.updateBotConfig(socket.id, payload.botId, payload.patch);
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'host:updateGlobalBotPrompt',
    safeHandler(
      (payload: { prompt: string }, ack?: (res: unknown) => void) => {
        roomManager.updateGlobalBotPrompt(socket.id, payload.prompt ?? '');
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'host:testBotConfig',
    safeHandler(
      async (
        payload: { botId: string; patch?: Partial<BotLLMConfig> },
        ack?: (res: unknown) => void
      ) => {
        const result = await roomManager.testBotConfig(
          socket.id,
          payload.botId,
          payload.patch
        );
        ack?.(result);
      }
    )
  );

  socket.on(
    'host:removeUser',
    safeHandler((payload: { targetId: string }, ack?: (res: unknown) => void) => {
      roomManager.hostRemoveUser(socket.id, payload.targetId);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:switchUserRole',
    safeHandler(
      (
        payload: { targetId: string; targetMode: 'player' | 'spectator' },
        ack?: (res: unknown) => void
      ) => {
        roomManager.hostSwitchUserRole(socket.id, payload.targetId, payload.targetMode);
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'host:startGame',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostStartGame(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:togglePause',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostTogglePause(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:extendTime',
    safeHandler((payload: { seconds?: number }, ack?: (res: unknown) => void) => {
      roomManager.hostExtendTime(socket.id, payload?.seconds ?? 30);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:endPhaseEarly',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostEndPhaseEarly(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:forceNextRound',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostForceNextRound(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:endGame',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostEndGame(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:resetToLobby',
    safeHandler((ack?: (res: unknown) => void) => {
      roomManager.hostResetToLobby(socket.id);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'host:adjustPlayer',
    safeHandler(
      (
        payload: {
          targetId: string;
          chipDelta: number;
          skillKey?: SkillKey;
          skillDelta?: number;
        },
        ack?: (res: unknown) => void
      ) => {
        roomManager.hostAdjustPlayer(
          socket.id,
          payload.targetId,
          payload.chipDelta,
          payload.skillKey,
          payload.skillDelta
        );
        ack?.({ ok: true });
      }
    )
  );

  // Player actions
  socket.on(
    'game:peek',
    safeHandler((ack?: (res: unknown) => void) => {
      const card = roomManager.playerPeek(socket.id);
      ack?.({ ok: true, card });
    })
  );

  socket.on(
    'game:probe',
    safeHandler((payload: { targetId: string }, ack?: (res: unknown) => void) => {
      const target = roomManager.playerProbe(socket.id, payload.targetId);
      ack?.({ ok: true, chips: target.chips, targetId: target.id });
    })
  );

  socket.on(
    'game:setSteal',
    safeHandler(
      (payload: { targetId: string | null }, ack?: (res: unknown) => void) => {
        roomManager.playerSetSteal(socket.id, payload.targetId);
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'game:setGuard',
    safeHandler(
      (payload: { targetId: string | null }, ack?: (res: unknown) => void) => {
        roomManager.playerSetGuard(socket.id, payload.targetId);
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'game:submitBid',
    safeHandler(
      (
        payload: { amount: number; options?: BidSubmissionOptions },
        ack?: (res: unknown) => void
      ) => {
        roomManager.playerSubmitBid(socket.id, payload.amount, payload.options ?? {});
        ack?.({ ok: true });
      }
    )
  );

  socket.on(
    'game:resolveSpecial',
    safeHandler((payload: SpecialDecisionPayload, ack?: (res: unknown) => void) => {
      roomManager.playerResolveSpecial(socket.id, payload);
      ack?.({ ok: true });
    })
  );

  // Chat
  socket.on(
    'chat:public',
    safeHandler((payload: { text: string }, ack?: (res: unknown) => void) => {
      roomManager.sendPublicChat(socket.id, payload.text);
      ack?.({ ok: true });
    })
  );

  socket.on(
    'chat:private',
    safeHandler(
      (payload: { targetId: string; text: string }, ack?: (res: unknown) => void) => {
        roomManager.sendPrivateMessage(socket.id, payload.targetId, payload.text);
        ack?.({ ok: true });
      }
    )
  );

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🎲 Roulette: Fate Chips server running on http://0.0.0.0:${PORT}`);
});
