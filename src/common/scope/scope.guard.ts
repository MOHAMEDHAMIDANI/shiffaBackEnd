import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from 'src/common/decorators';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { SCOPE_KEY, ScopeRule } from './scope.decorator';
import { ScopeResolver } from './scope-resolver.service';

/**
 * Global guard for @Scope(...): every rule's resource must belong to a
 * facility the caller works for (canAccessClinic / canManageClinic, which
 * also apply branch scoping). Unknown or foreign resources get the same 403,
 * so ids cannot be probed. Routes without @Scope are untouched.
 */
@Injectable()
export class ScopeGuard implements CanActivate {
  private readonly logger = new Logger(ScopeGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly resolver: ScopeResolver,
    private readonly access: PatientAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const rules = [
      ...(this.reflector.get<ScopeRule[]>(SCOPE_KEY, context.getHandler()) ?? []),
      ...(this.reflector.get<ScopeRule[]>(SCOPE_KEY, context.getClass()) ?? []),
    ];
    if (!rules?.length) return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user?.sub) throw new ForbiddenException('Authentication required');
    if (this.access.isPlatformAdmin(user)) return true;

    for (const rule of rules) {
      if (rule.in === 'context') {
        // Facility picked by @GetUserClinicId(): token values are trusted
        // (set server-side); a header / query override must be one of theirs.
        const tokenFacility = user.activeFacilityId ?? user.clinicId;
        const override = tokenFacility ? null : req.headers?.['x-clinic-id'] ?? req.query?.clinicId;
        if (!override) continue;
        const ok = await this.access.canAccessClinic(user, String(override)).catch(() => false);
        if (!ok) throw new ForbiddenException('You do not have permission to access this resource');
        continue;
      }
      const key = rule.key ?? (rule.kind === 'clinic' ? 'clinicId' : 'id');
      const src = rule.in ?? 'param';
      const container = src === 'body' ? req.body : src === 'query' ? req.query : req.params;
      const raw = container?.[key];
      const values: string[] = Array.isArray(raw) ? raw : raw != null && raw !== '' ? [raw] : [];
      if (!values.length) {
        if (rule.optional) continue;
        throw new ForbiddenException('You do not have permission to access this resource');
      }
      for (const value of values) {
        let ok = false;
        try {
          if (rule.kind === 'patient' || rule.kind.startsWith('patient_')) {
            ok = await this.checkPatient(user, rule, String(value));
            if (!ok) throw new ForbiddenException('You do not have permission to access this resource');
            continue;
          }
          if (rule.kind === 'doctor' || rule.kind === 'print_config') {
            const doctorId =
              rule.kind === 'doctor' ? String(value) : await this.resolver.doctorOfPrintConfig(String(value));
            ok = !!doctorId && (await this.checkDoctor(user, rule, doctorId));
            if (!ok) throw new ForbiddenException('You do not have permission to access this resource');
            continue;
          }
          const owners = await this.resolver.ownerUsersOf(rule.kind, String(value));
          if (owners.includes(user.sub)) continue;
          const facility = await this.resolver.facilityOf(rule.kind, String(value));
          if (facility) {
            ok =
              rule.level === 'manage'
                ? await this.access.canManageClinic(user, facility)
                : await this.access.canAccessClinic(user, facility);
          }
        } catch (e: any) {
          if (e instanceof ForbiddenException) throw e;
          this.logger.warn(`Scope check failed (${rule.kind}:${value}): ${e.message}`);
          ok = false;
        }
        if (!ok) {
          throw new ForbiddenException('You do not have permission to access this resource');
        }
      }
    }
    return true;
  }

  private async checkDoctor(user: any, rule: ScopeRule, doctorId: string): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(doctorId)) return false;
    const links = await this.access.getDoctorLinks(doctorId);
    if (links.userId && links.userId === user.sub) return true;
    for (const clinicId of links.clinicIds) {
      const ok =
        rule.level === 'access'
          ? await this.access.canAccessClinic(user, clinicId)
          : await this.access.canManageClinic(user, clinicId);
      if (ok) return true;
    }
    return false;
  }

  private async checkPatient(user: any, rule: ScopeRule, value: string): Promise<boolean> {
    let patientId: string | null = null;
    switch (rule.kind) {
      case 'patient':
        patientId = value;
        break;
      case 'patient_record':
        patientId = await this.access.resolvePatientFromRecord(value);
        break;
      case 'patient_document':
        patientId = await this.access.resolvePatientFromDocument(value);
        break;
      case 'patient_visit':
        patientId = await this.access.resolvePatientFromVisit(value);
        break;
      case 'patient_note':
        patientId = await this.access.resolvePatientFromNote(value);
        break;
      case 'patient_letter':
        patientId = await this.resolver.patientOfLetter(value);
        break;
      case 'patient_user':
        if (value === user.sub) return true;
        patientId = await this.access.resolvePatientFromUser(value);
        break;
    }
    if (!patientId) return false;
    switch (rule.patient ?? 'read') {
      case 'contribute':
        return this.access.canContributePatient(user, patientId);
      case 'clinical':
        return this.access.canClinicalPatient(user, patientId);
      case 'manage':
        return this.access.canManagePatient(user, patientId);
      default:
        return this.access.canReadPatient(user, patientId);
    }
  }
}
