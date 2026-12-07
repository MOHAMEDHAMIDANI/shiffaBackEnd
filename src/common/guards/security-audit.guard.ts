import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from 'src/common/decorators/public.decorator';
import { PATIENT_ACCESS_KEY } from 'src/patient/patient-access.guard';
import { CLINIC_ACCESS_KEY } from 'src/patient/clinic-access.guard';
import { ROLES_KEY } from 'src/common/decorators/roles.decorator';
import { ACTING_PATIENT_KEY } from 'src/patient/acting-patient/acting-patient.decorator';
import { FACILITY_SCOPED_KEY } from 'src/common/decorators/facility-scoped.decorator';
import { PHARMACY_PERMISSIONS_KEY } from 'src/pharmacy/common/pharmacy-access.guard';
import { AUTHORIZED_IN_HANDLER_KEY } from 'src/common/decorators/authorized-in-handler.decorator';
import { SCOPE_KEY, ScopeRule } from 'src/common/scope/scope.decorator';

/**
 * Report-only security audit guard.
 * Inspects all executed routes and logs a warning for any endpoint that
 * lacks explicit domain-level authorization metadata (@PatientAccess, @ClinicAccess, @Roles, @Action,
 * @PharmacyPermission, @ActingPatientAware, @Scope, @FacilityScoped, @AuthorizedInHandler, @Public).
 * Never blocks requests (always returns true).
 */
@Injectable()
export class SecurityAuditGuard implements CanActivate {
  private readonly logger = new Logger('SecurityAudit');
  private readonly warnedRoutes = new Set<string>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler();
    const controller = context.getClass();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      handler,
      controller,
    ]);
    if (isPublic) return true;

    // Skip personal self-scoped user-level controllers (e.g. personal profile, notifications, chat)
    const selfScopedControllers = [
      'UserController',
      'NotificationController',
      'ConversationController',
      'AuthController',
      'CsrfController',
      'CommunityRequestController', // user-self-scoped: users manage their own requests
    ];
    if (selfScopedControllers.includes(controller.name)) {
      return true;
    }

    const patientAccess = this.reflector.getAllAndOverride(PATIENT_ACCESS_KEY, [
      handler,
      controller,
    ]);
    const clinicAccess = this.reflector.getAllAndOverride(CLINIC_ACCESS_KEY, [
      handler,
      controller,
    ]);
    const roles = this.reflector.getAllAndOverride(ROLES_KEY, [
      handler,
      controller,
    ]);
    const action = this.reflector.getAllAndOverride('action', [
      handler,
      controller,
    ]);
    // Pharmacy routes: PharmacyAccessGuard checks membership of the active
    // pharmacy + the declared staff permission(s) (an empty list = any member).
    const pharmacyPermissions = this.reflector.getAllAndOverride(PHARMACY_PERMISSIONS_KEY, [
      handler,
      controller,
    ]);

    // Self / family-scoped patient routes: ActingPatientGuard resolves the patient (own record
    // or an ACTIVE family link with the declared level) before the handler runs.
    const actingPatient = this.reflector.getAllAndOverride(ACTING_PATIENT_KEY, [handler, controller]);

    const facilityScoped = this.reflector.getAllAndOverride(FACILITY_SCOPED_KEY, [handler, controller]);
    const inHandler = this.reflector.getAllAndOverride(AUTHORIZED_IN_HANDLER_KEY, [handler, controller]);

    // @Scope(...) is enforced by the global ScopeGuard. A rule read from the request context
    // (in: 'context') only verifies an overriding header, so it does not count on its own.
    const scopeRules = [
      ...(this.reflector.get<ScopeRule[]>(SCOPE_KEY, handler) ?? []),
      ...(this.reflector.get<ScopeRule[]>(SCOPE_KEY, controller) ?? []),
    ];
    const scoped = scopeRules.some((r) => r.in !== 'context');

    const hasExplicitAuth = !!(
      patientAccess || clinicAccess || roles || action || pharmacyPermissions ||
      actingPatient || facilityScoped || inHandler || scoped
    );

    if (!hasExplicitAuth) {
      const request = context.switchToHttp().getRequest();
      const method = request?.method ?? 'UNKNOWN';
      const path = request?.route?.path ?? request?.url ?? 'UNKNOWN';
      const routeKey = `${method} ${path}`;

      // Deduplicate warnings in memory so console isn't flooded
      if (!this.warnedRoutes.has(routeKey)) {
        this.warnedRoutes.add(routeKey);
        this.logger.warn(
          `[AUDIT] Route '${routeKey}' (${controller.name}.${handler.name}) has no domain authorization decorator (@PatientAccess, @ClinicAccess, @Roles, @Action, @Scope, @FacilityScoped, @AuthorizedInHandler, @Public). Ensure route performs authoritative checks.`,
        );
      }
    }

    return true; // Always allow in report-only mode
  }
}
