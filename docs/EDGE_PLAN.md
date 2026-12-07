# Shiffa Edge — hospitals that keep working without internet

Status: proposal, nothing built. Decide the open questions (end of file) before Phase 1.

## Goal

A hospital keeps working (queue, appointments, consultations, results, billing)
when its internet line is down, **without leaving the multi-tenant platform**.

- The **cloud stays the single source of truth**, one multi-tenant platform.
- An **edge box** in the hospital is a local branch of the cloud. It holds only
  that tenant's slice and syncs both ways.
- Staff use the edge on the hospital network (`https://shiffa.local`). Patients,
  other facilities and the admin portal keep using the cloud.

Non-goals: a standalone Shiffa per hospital; offline access to other tenants' data.

## Architecture

```
            Cloud (api.shiffa.online, unchanged authority)
               ▲  sync API (HTTPS, edge credential)  │
               │  push: edge-owned changes           ▼  pull: cloud-owned changes + catalogs
        ┌──────┴───────────────────────────────────────────┐
        │ Edge box (same Docker images, EDGE_MODE=true)     │
        │ backend + frontend + Postgres + sync worker       │
        │ TENANT = one clinic/hospital (+ its branches)     │
        └──────┬───────────────────────────────────────────┘
               │ LAN
        staff PCs · queue display · DICOM gateway (points to the edge)
```

- **Same code:** `EDGE_MODE` and `EDGE_TENANT_ID` switch features off or redirect them (table below).
- **Pairing:** like the imaging gateway, a one-time code from the admin portal gives the box its
  credential. Only a hash is stored in the cloud.
- **Fleet:** the edge heartbeats to the cloud. The admin portal shows version, last sync, backlog
  and disk (reuse the imaging-fleet page).

## Who owns what (avoids most conflicts)

| Data | Owner | Direction |
|---|---|---|
| Queue, tickets, appointments of the tenant | Edge | edge → cloud |
| Consultations, prescriptions, orders, results, reports, invoices | Edge | edge → cloud |
| Staff schedules, availability, facility settings | Edge (edited on site) | edge → cloud |
| Online bookings, patient-app actions, family links, booklet shares | Cloud | cloud → edge |
| Global catalogs (medicines, vaccines, exams, plans) | Cloud | cloud → edge (read-only) |
| Patient demographics (one patient, many tenants) | Shared | field-level merge, see below |
| Users / accounts of the tenant's staff | Cloud | cloud → edge (cached for offline login) |

Rule: **the owner wins**. A non-owner edit of an owned row becomes a request to the owner. For
example, a patient cancelling online creates a cancellation request that the edge applies.

## Sync design

- **Change log on both sides:** table `sync_change` (seq bigserial, entity, row_id, op, payload jsonb,
  row_version, origin, created_at). It is written in the same transaction as the change, via TypeORM
  subscribers on the synced entities and an explicit call for raw-SQL writes.
- **Cursors:** each side keeps `last_seq` per stream. Pull and push in batches; applying is
  idempotent (upsert on `row_id` + `row_version`).
- **Ids:** already UUIDs, so no clashes. Human numbers (ticket numbers, invoice and pharmacy
  sequences) are allocated by the edge for its tenant. Cloud allocation for that tenant is
  disabled while it has an edge.
- **Files** (documents, PDFs, DICOM): content-addressed (sha256), uploaded in the background,
  metadata synced first.
- **Visibility:** a "Sync" badge in the staff navbar (online / offline / N waiting), and an
  "items needing a decision" list for conflicts and patient merges.

## Patients created offline

- **Provisional:** created on the edge with `provisional = true`.
- **On sync:** the cloud matches with `patient-match.ts` (civil ID, then phone + full name +
  date of birth).
  - **Exact civil ID:** auto-merge into the existing global patient. Edge rows are re-pointed;
    `linkPatientToUser` logic is reused.
  - **Probable match:** goes to the "needs a decision" list for reception. Never auto-merged,
    because a wrong merge is a privacy incident.
  - **No match:** becomes a normal global patient.

## Offline login

- **Cached accounts:** the edge caches the tenant's staff accounts (password hashes,
  roles/permissions, revocations) from the cloud.
- **Tokens:** the edge signs its own JWTs. Tokens are only valid on that edge.
- **No SMS/OTP offline:** fall back to password plus a per-user PIN set while online.
- **Revocations:** pulled first on every sync. When offline for more than X days, the edge refuses
  new logins of accounts not seen recently (X configurable).

## Encryption (multi-tenant constraint)

Patient names and phones are encrypted with platform keys (`ENCRYPTION_KEY_V*`, see
encryption-keys memory). The edge **must not** hold keys that also decrypt other tenants' patients.

- **Per-tenant data key,** wrapped by the cloud key service. The edge receives only its own key.
- **Re-encryption at the boundary:** the cloud re-encrypts what it sends to the edge with the
  tenant key, and decrypts what it receives.
- **Edge disk:** encrypted full-disk (BitLocker / LUKS). Backups are encrypted with the tenant key.

## What works offline

| Works offline | Waits for the internet |
|---|---|
| Login (password + PIN), queue, queue display | SMS / OTP, email |
| Appointments of the tenant, walk-ins | New online bookings (arrive when back online) |
| Consultations, prescriptions, orders, reports, signatures | Booklet share links, family access changes |
| Lab and radiology worklists, DICOM from local devices | Referrals / take-over with other facilities |
| Billing, cash, pharmacy inside the hospital | Subscription renewal, admin portal changes |

Signatures stay valid: signing keys are per doctor. Decide whether a doctor's signing key may live
on the edge (open question 3).

## Install and operations

- **Hardware:** mini server (16 GB RAM, SSD, UPS) and a 4G backup router.
- **Software:** one installer (Linux + Docker preferred, Windows supported), built in CI like the
  gateway installer.
- **Updates:** the edge pulls versions announced by the cloud. Migrations run on start (already
  idempotent). The edge refuses to sync if its schema version is too old.
- **Backups:** nightly local encrypted backups, plus the cloud copy via sync.

## Phases (each shippable, each verified)

0. **Resilience now (small).** 4G backup router guidance. A short-outage mode on the queue and
   consultation screens: queue writes locally in the browser for a few minutes and replays them.
1. **Sync foundation, read-only edge.** Change log and cursors in the cloud, edge pairing, pull of
   the tenant slice and catalogs. Staff can **read** offline. Fleet page in the admin portal.
2. **Edge-owned writes.** Queue, appointments, consultations, results and billing written on the
   edge and pushed. Sequence allocation moves to the edge. Sync badge.
3. **Patients offline and offline login.** Provisional patients, the merge and review list, cached
   accounts and PIN.
4. **Per-tenant keys and hardening.** Key wrapping, re-encryption at the boundary, encrypted
   backups, installer, update channel.

Doctor booking and the doctor queue keep working at every phase: Phase 2 changes where they are
written, not how they behave.

## Verification

- **Sync unit tests:** idempotent apply, out-of-order batches, owner-wins conflicts, sequences.
- **Chaos test:** edge plus cloud locally. Cut the network for 1 h of scripted activity (queue,
  consultations, new patients), reconnect, and compare both databases row by row.
- **Merge tests:** exact civil ID merges; a probable match is never auto-merged.
- **Security test:** the edge DB and its key cannot decrypt a patient of another tenant.

## Open questions for the owner

1. First target: a hospital with **no internet**, or one with **unreliable** internet?
2. Is one edge per hospital enough, or do branches need their own?
3. May doctors' signing keys live on the edge, or must signing wait for the cloud?
4. Pricing: is the edge a paid add-on (hardware plus monthly)?
5. Who installs the hardware: you, a partner, or the hospital's IT?
