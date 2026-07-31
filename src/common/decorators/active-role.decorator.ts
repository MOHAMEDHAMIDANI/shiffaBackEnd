import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Extracts the activeRole from the current user session context.
 * Requires the user to have selected a context via POST /auth/select-context.
 */
export const ActiveRole = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.user?.activeRole;
  },
);
