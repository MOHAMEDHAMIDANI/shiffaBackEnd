import { Controller, MessageEvent, Param, ParseUUIDPipe, Sse } from '@nestjs/common';
import { interval, map, merge, Observable, Subject } from 'rxjs';
import { NotificationService } from './notification.service';

// Simple in-memory subjects per user for SSE fanout
const userStreams = new Map<string, Subject<MessageEvent>>();

function getUserStream(userId: string): Subject<MessageEvent> {
  let s = userStreams.get(userId);
  if (!s) {
    s = new Subject<MessageEvent>();
    userStreams.set(userId, s);
  }
  return s;
}

export function pushSseToUser(userId: string, data: any) {
  const s = userStreams.get(userId);
  if (s) s.next({ data });
}

@Controller('notifications')
export class NotificationSseController {
  constructor(private readonly notifications: NotificationService) {}

  @Sse('sse/:userId')
  async sse(@Param('userId', new ParseUUIDPipe()) userId: string): Promise<Observable<MessageEvent>> {
    const heartbeat$ = interval(15000).pipe(map(() => ({ data: { type: 'heartbeat' } })));
    const stream$ = getUserStream(userId).asObservable();
    // Optionally preload recent notifications
    const recent = await this.notifications.list(userId);
    const preload$ = new Subject<MessageEvent>();
    setTimeout(() => {
      preload$.next({ data: { type: 'bootstrap', notifications: recent } });
      preload$.complete();
    }, 0);
    return merge(preload$, stream$, heartbeat$);
  }
}


