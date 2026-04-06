# Clinic Platform Roadmap

## Overview
A robust clinic management system supporting both full clinics (multi-role, multi-branch) and solo doctor mode (independent practitioners), with dynamic billing, access control, analytics, security, notifications, and a guided onboarding experience. The system allows seamless transition from solo doctor to full clinic mode.

---

## Implementation Phases

### Phase 1: Core Entities & Multi-Tenancy
1. Design/extend Clinic entity:
   - Add `mode` field (ClinicMode: SOLO, FULL)
   - Add `ownerId` (nullable for solo, required for full)
   - Add `deletedAt` for soft delete
2. Design/extend Doctor, Patient, Branch entities:
   - Each references `clinicId`
   - Add `deletedAt` for soft delete
   - Branch: nullable for solo mode
3. Implement ClinicMode enum (SOLO, FULL)
4. Multi-tenancy enforcement:
   - Create TypeORM base repository or subscriber to filter all queries by `clinicId`
   - Ensure all queries/entities use this pattern
5. Global soft delete:
   - All queries filter out `deletedAt` by default
6. Migration scripts for all new/updated entities
7. Unit tests for entity creation, update, deletion, and multi-tenancy

### Phase 2: Visit & Inpatient Modules
1. Design Visit entity:
   - Fields: patient, doctor, branch (nullable for solo), visit type, chief complaint, vitals, notes, diagnosis, medications, procedures, referrals, attachments, follow-up, status, duration, audit fields, `deletedAt`
   - Integrate S3-compatible file storage for attachments
2. Design Inpatient module:
   - Admission entity (visit, patient, doctor, branch/room/bed)
   - Treatment plan, medication schedule, daily notes, discharge, audit
3. Migration scripts for new entities
4. Unit tests for visit/inpatient flows

### Phase 3: Role & Access Control
1. Implement Permission enum & RolePermissions map
2. Implement RolesGuard & PermissionsGuard
3. Design SubscriptionPlan, ClinicSubscription, Payment (structure only)
4. Implement SubscriptionGuard, grace period logic
5. Implement cron job for subscription expiry, job execution log, Sentry on failure
6. Migration scripts and unit tests

### Phase 4: Billing & Invoicing
1. Design PriceList, Invoice, InvoiceItem, Payment, Insurance, CorporateAccount entities
2. Implement invoice auto-draft on visit completion, manual confirmation
3. PDF export for invoices
4. Migration scripts and unit tests

### Phase 5: Guided Onboarding
1. Build overlay onboarding component (dual track: full/solo)
2. Registry of step targets (selectors/refs)
3. OnboardingProgress entity, onboarding API
4. Onboarding redirect logic on first login
5. Migration scripts and unit tests

### Phase 6: Analytics, Notifications, Error Tracking
1. UsageLog entity, async queue, Mixpanel/PostHog integration
2. Feature flags via PostHog (define flagged features at project start)
3. Notification, NotificationPreference entities
4. Email service (Resend/Nodemailer), trigger points (subscription expiry, appointment reminder, admission confirmation, invoice generated)
5. Sentry integration, global exception filter, context enrichment
6. Migration scripts and unit tests

### Phase 7: SEO & Public Pages
1. Nuxt meta tags, robots.txt, sitemap.xml, JSON-LD, canonical URLs
2. Backend endpoints as needed

### Phase 8: Upgrade Path
1. UI and backend logic to upgrade ClinicMode from SOLO to FULL
2. Assign/transfer owner, enable branches/staff
3. Migrate all existing data to upgraded clinic

---

## Decisions/Scope
- Solo doctor always gets a lightweight Clinic entity
- Onboarding: overlay component, dual track (full/solo)
- Stripe/payment integration: excluded for now
- UsageLog: async/queue or analytics provider as primary store
- File storage: S3/Cloudflare R2, store URLs/IDs
- Multi-tenancy: strict clinicId filtering
- Cron jobs: scheduled subscription expiry checks, with logging and Sentry on failure
- Soft delete: global policy
- Feature flags: defined at project start

---

## Progress Tracking
- [x] Phase 1: Core Entities & Multi-Tenancy
- [x] Phase 2: Visit & Inpatient Modules
- [x] Phase 3: Role & Access Control
- [x] Phase 4: Billing & Invoicing
- [x] Phase 5: Guided Onboarding
- [x] Phase 6: Analytics, Notifications, Error Tracking
- [x] Phase 7: SEO & Public Pages
- [x] Phase 8: Upgrade Path
