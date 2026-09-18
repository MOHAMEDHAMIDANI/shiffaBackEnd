import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Extracts the authenticated user's ID from the request.
 */
export const GetUserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    return request.user?.id ?? request.user?.userId ?? request.user?.sub;
  },
);

/**
 * Extracts the authenticated user's active clinic/facility ID from the request.
 * The JWT payload stores this as `activeFacilityId` after the user selects context.
 * Falls back to legacy `clinicId` field for backward compatibility.
 */
export const GetUserClinicId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    return (
      request.user?.activeFacilityId ??
      request.user?.clinicId ??
      request.headers?.['x-clinic-id'] ??
      request.query?.clinicId ??
      undefined
    );
  },
);
