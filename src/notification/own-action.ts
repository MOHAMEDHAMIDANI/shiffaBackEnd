/**
 * A person is not notified of their own action (they prescribe for themself, book their own
 * appointment…). These types are not about an action but about a state that needs attention
 * (account security, stock running low, something due): they always arrive, even when the
 * reader's own click revealed them.
 */
const ALWAYS_DELIVERED = [
  /^security\./,
  /^stock\./,
  /^subscription\.expir/,
  /^calendar\./,
  /^booklet\.vaccine\.due$/,
  /^program\.step\.due$/,
  /^test\./,
];

export function isOwnAction(type: string, recipientId: string, actorId: string | null): boolean {
  return !!actorId && recipientId === actorId && !ALWAYS_DELIVERED.some((re) => re.test(type));
}
