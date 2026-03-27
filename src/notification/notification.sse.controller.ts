import {
  Controller,
  MessageEvent,
  Req,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { interval, map, merge, Observable, Subject } from 'rxjs';
import { NotificationService } from './services/notification.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { Request } from 'express';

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

  @Sse('sse')
  @UseGuards(AuthGuard)
  async sse(@Req() req: Request): Promise<Observable<MessageEvent>> {
    const userId = req.user!.sub;
    const heartbeat$ = interval(15000).pipe(
      map(() => ({ data: { type: 'heartbeat' } })),
    );
    const stream$ = getUserStream(userId).asObservable();
    // Preload recent notifications
    const recent = await this.notifications.list(userId, {
      page: 1,
      limit: 20,
    });
    const preload$ = new Subject<MessageEvent>();
    setTimeout(() => {
      preload$.next({
        data: { type: 'bootstrap', notifications: recent.items },
      });
      preload$.complete();
    }, 0);
    return merge(preload$, stream$, heartbeat$);
  }
}


