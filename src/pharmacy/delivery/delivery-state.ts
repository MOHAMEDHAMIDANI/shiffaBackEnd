/** Delivery state machine (plan step 09 §2). Pure, so every transition is unit-tested. */

export enum DeliveryStatus {
  PENDING_ASSIGNMENT = 'PENDING_ASSIGNMENT',
  ASSIGNED = 'ASSIGNED',
  PICKED_UP = 'PICKED_UP',
  EN_ROUTE = 'EN_ROUTE',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  RETURNED = 'RETURNED',
}

export enum DeliveryFailureReason {
  NOT_HOME = 'NOT_HOME',
  WRONG_ADDRESS = 'WRONG_ADDRESS',
  REFUSED = 'REFUSED',
  OTHER = 'OTHER',
}

const TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  [DeliveryStatus.PENDING_ASSIGNMENT]: [DeliveryStatus.ASSIGNED, DeliveryStatus.CANCELLED],
  [DeliveryStatus.ASSIGNED]: [DeliveryStatus.ASSIGNED, DeliveryStatus.PICKED_UP, DeliveryStatus.CANCELLED],
  [DeliveryStatus.PICKED_UP]: [DeliveryStatus.EN_ROUTE, DeliveryStatus.DELIVERED, DeliveryStatus.FAILED],
  [DeliveryStatus.EN_ROUTE]: [DeliveryStatus.DELIVERED, DeliveryStatus.FAILED],
  [DeliveryStatus.FAILED]: [DeliveryStatus.RETURNED],
  [DeliveryStatus.DELIVERED]: [],
  [DeliveryStatus.CANCELLED]: [],
  [DeliveryStatus.RETURNED]: [],
};

export const MAX_OTP_ATTEMPTS = 5;

export function canTransition(from: DeliveryStatus, to: DeliveryStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Timestamp column written for each status. */
export const STATUS_TIMESTAMP: Partial<Record<DeliveryStatus, 'assignedAt' | 'pickedUpAt' | 'deliveredAt' | 'failedAt' | 'cancelledAt' | 'returnedAt'>> = {
  [DeliveryStatus.ASSIGNED]: 'assignedAt',
  [DeliveryStatus.PICKED_UP]: 'pickedUpAt',
  [DeliveryStatus.DELIVERED]: 'deliveredAt',
  [DeliveryStatus.FAILED]: 'failedAt',
  [DeliveryStatus.CANCELLED]: 'cancelledAt',
  [DeliveryStatus.RETURNED]: 'returnedAt',
};

export type OtpCheck = { ok: true } | { ok: false; reason: 'LOCKED' | 'WRONG'; attemptsLeft: number };

/** OTP attempts: after MAX_OTP_ATTEMPTS wrong codes, only an audited override can confirm. */
export function checkOtpAttempt(attempts: number, matches: boolean): OtpCheck {
  if (attempts >= MAX_OTP_ATTEMPTS) return { ok: false, reason: 'LOCKED', attemptsLeft: 0 };
  if (matches) return { ok: true };
  return { ok: false, reason: 'WRONG', attemptsLeft: Math.max(0, MAX_OTP_ATTEMPTS - attempts - 1) };
}
