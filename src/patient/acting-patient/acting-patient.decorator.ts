import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export type ActingLevel = 'VIEW' | 'BOOK' | 'MANAGE';

export const ACTING_PATIENT_KEY = 'acting_patient_level';
export const ACTING_PATIENT_HEADER = 'x-acting-patient-id';

/** Resolved by ActingPatientGuard on routes marked @ActingPatientAware. */
export interface ActingPatientContext {
  patientId: string;
  isSelf: boolean;
  linkId: string | null;
  permission: ActingLevel | 'SELF';
}

/**
 * Marks a patient-facing "my …" route as able to act for a family member.
 * The `x-acting-patient-id` header is honoured only on these routes and only
 * when the caller holds an ACTIVE family link with at least `level`.
 * Routes without this marker ignore the header.
 */
export const ActingPatientAware = (level: ActingLevel = 'VIEW') =>
  SetMetadata(ACTING_PATIENT_KEY, level);

/**
 * The patient the caller acts for, or `undefined` when acting for themself.
 * `undefined` keeps every existing "my …" code path unchanged.
 */
export const ActingPatientId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest();
    const acting: ActingPatientContext | undefined = req.actingPatient;
    return acting && !acting.isSelf ? acting.patientId : undefined;
  },
);

/** Full acting context (self included) for routes that need it. */
export const ActingPatient = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ActingPatientContext | undefined =>
    ctx.switchToHttp().getRequest().actingPatient,
);
