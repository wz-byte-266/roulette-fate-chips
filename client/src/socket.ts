import { io, Socket } from 'socket.io-client';

export const socket: Socket = io({
  autoConnect: true,
  transports: ['websocket', 'polling'],
});

export interface AckResponse<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
  data?: T;
}

export function emitAck<T = Record<string, unknown>>(
  event: string,
  payload?: unknown
): Promise<AckResponse & T> {
  return new Promise((resolve, reject) => {
    const cb = (res: AckResponse & T) => {
      if (res?.ok) {
        resolve(res);
      } else {
        reject(new Error(res?.error || '操作失败'));
      }
    };
    if (payload !== undefined) {
      socket.emit(event, payload, cb);
    } else {
      socket.emit(event, cb);
    }
  });
}
