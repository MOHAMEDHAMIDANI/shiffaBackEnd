import { SetMetadata } from '@nestjs/common';

export const REQUIRE_FEATURE_KEY = 'requireFeature';

/**
 * Guards a controller or route handler behind a subscription feature flag.
 *
 * Usage:
 *   @RequireFeature('appointments')
 *
 * The SubscriptionPlanGuard will check that the resolved subscription plan has
 * `plan.features[featureKey] === true`. If not, a 403 Forbidden is thrown.
 *
 * This replaces the old @RequirePlan([tier1, tier2, ...]) decorator, which
 * coupled endpoint access to plan tier names rather than actual feature flags.
 */
export const RequireFeature = (featureKey: string) =>
  SetMetadata(REQUIRE_FEATURE_KEY, featureKey);
