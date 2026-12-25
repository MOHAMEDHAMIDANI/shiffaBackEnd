import { EventEmitter2 } from '@nestjs/event-emitter';
import { of } from 'rxjs';
import { currentActorId, RequestActorInterceptor, runAsActor } from 'src/common/request-actor';
import { isOwnAction } from './own-action';

const http = (sub?: string) =>
  ({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ user: sub ? { sub } : undefined }) }) }) as any;

describe('own actions are not notified', () => {
  it('skips the person who acted, only them', () => {
    expect(isOwnAction('appointment.created', 'u1', 'u1')).toBe(true);
    expect(isOwnAction('prescription.created', 'u1', 'u1')).toBe(true);
    expect(isOwnAction('appointment.created', 'u2', 'u1')).toBe(false);
  });

  it('delivers everything when nobody acts (cron, queue worker)', () => {
    expect(currentActorId()).toBeNull();
    expect(isOwnAction('appointment.reminder', 'u1', currentActorId())).toBe(false);
  });

  it('keeps alerts about a state', () => {
    for (const t of ['security.new_login', 'stock.low', 'subscription.expiring', 'calendar.reminder', 'booklet.vaccine.due', 'program.step.due', 'test.notification'])
      expect(isOwnAction(t, 'u1', 'u1')).toBe(false);
  });

  it('the actor survives awaits and event listeners, without leaking between requests', async () => {
    const ee = new EventEmitter2({ wildcard: true });
    const seen: Record<string, string | null> = {};
    let done!: () => void;
    const all = new Promise<void>((r) => (done = r));
    ee.on('x.**', async (id: string) => {
      await new Promise((r) => setTimeout(r, id === 'a' ? 15 : 5));
      seen[id] = currentActorId();
      if (Object.keys(seen).length === 2) done();
    });
    for (const id of ['a', 'b'])
      runAsActor(id, () => void Promise.resolve().then(() => ee.emit('x.y', id)));
    await all;
    expect(seen).toEqual({ a: 'a', b: 'b' });
    expect(currentActorId()).toBeNull();
  });

  it('the interceptor exposes the signed-in user to the handler', (ok) => {
    let inside: string | null = 'none';
    new RequestActorInterceptor()
      .intercept(http('u9'), { handle: () => { inside = currentActorId(); return of(1); } })
      .subscribe({ complete: () => { expect(inside).toBe('u9'); ok(); } });
  });
});
