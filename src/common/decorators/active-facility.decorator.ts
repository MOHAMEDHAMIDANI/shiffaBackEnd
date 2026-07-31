import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Extracts the activeFacilityId from the current user session context.
 * Requires the user to have selected a context via POST /auth/select-context.
 * Usually used alongside @UseGuards(FacilityContextGuard).
 */
export const ActiveFacility = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.user?.activeFacilityId;
  },
);
