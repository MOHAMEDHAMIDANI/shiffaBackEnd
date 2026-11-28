import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ACTING_PATIENT_HEADER,
  ACTING_PATIENT_KEY,
  ActingLevel,
} from './acting-patient.decorator';
import { ActingPatientService } from './acting-patient.service';

/**
 * Global guard. On routes marked @ActingPatientAware it resolves
 * req.actingPatient (403 when the caller may not act for the requested
 * patient). On every other route the header is ignored, and the response says
 * so, so an unmigrated route can never be mistaken for a family member's data.
 */
@Injectable()
export class ActingPatientGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly acting: ActingPatientService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const header = req.headers?.[ACTING_PATIENT_HEADER];
    const level = this.reflector.getAllAndOverride<ActingLevel>(ACTING_PATIENT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!level) {
      if (header) context.switchToHttp().getResponse()?.setHeader?.('x-acting-patient-ignored', '1');
      return true;
    }
    const userId = req.user?.sub;
    if (!userId) return true; // public route; AuthGuard decides
    req.actingPatient = await this.acting.resolve(userId, header ? String(header) : undefined, level);
    if (req.actingPatient && !req.actingPatient.isSelf) {
      this.acting.audit(userId, req.actingPatient, String(req.method), String(req.route?.path ?? req.path ?? ''));
    }
    return true;
  }
}
