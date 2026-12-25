import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Observable } from 'rxjs';

/**
 * Who is doing the current action: the signed-in user of the HTTP request, also inside
 * event listeners and un-awaited work the request started. Null in cron jobs and queue
 * workers (nobody is acting). Used to never notify a person of what they just did.
 */
const storage = new AsyncLocalStorage<{ userId: string | null }>();

export function currentActorId(): string | null {
  return storage.getStore()?.userId ?? null;
}

export function runAsActor<T>(userId: string | null, fn: () => T): T {
  return storage.run({ userId }, fn);
}

/** Global, runs after the guards: request.user is already set. */
@Injectable()
export class RequestActorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') return next.handle();
    const userId: string | null = context.switchToHttp().getRequest()?.user?.sub ?? null;
    return new Observable((subscriber) => runAsActor(userId, () => next.handle().subscribe(subscriber)));
  }
}
