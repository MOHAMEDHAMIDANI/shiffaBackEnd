## Plan: Clinic Queue System

A full-featured queue system where **each doctor at a branch on a given day** gets their own queue. Patients join via **walk-in or online (remote join from app)**. Tickets use the format `U-003-DrAhmed` (priority prefix + sequential number + doctor name). The system supports **custom priority categories per clinic**, **HOLD/PAUSE states** with configurable behavior per branch, **shared branch queues** (optional), and full **real-time updates** via WebSocket + push notifications + a TV display endpoint. Queues auto-reset at midnight via cron, with manual open/close override. Full analytics with trends and efficiency scores. Appointments and queues are separate but interconnected — an appointment can optionally generate a queue ticket at check-in.

---

### Phase 1 — Entity & Database Layer

1. **Delete the conflicting DTO-entity** in `src/clinic_queue/dto/clinic_queue.dto.ts` — it's actually a duplicate entity definition that conflicts with the real entity.

2. **Create `QueueSessionEntity`** — new entity representing "a queue for a specific doctor at a specific branch on a specific date":
   - Fields: `id` (UUID), `doctorId` (FK → `DoctorEntity`), `branchId` (FK → `ClinicBranchEntity`), `clinicId` (FK → `ClinicEntity`), `date` (date), `status` (enum: `OPEN`, `PAUSED`, `CLOSED`), `currentTicketNumber` (int, auto-increment counter for the day), `totalServed` (int), `totalNoShow` (int), `totalSkipped` (int), `avgServiceTimeMinutes` (float, updated in real-time), `openedAt` (timestamp), `closedAt` (timestamp, nullable), `openedBy` (FK → `UserEntity`), `holdBehavior` (enum: `KEEP_POSITION` / `GO_TO_END` / `NEW_TICKET` — configurable per branch preference)
   - **Unique constraint**: `[doctorId, branchId, date]`
   - Relations: `OneToMany` → `QueueTicketEntity[]`, `ManyToOne` → `DoctorEntity`, `ClinicBranchEntity`, `ClinicEntity`

3. **Create `QueueTicketEntity`** — replaces the existing broken `ClinicQueueEntity` in `src/clinic_queue/entity/clinic_queue.entity.ts`:
   - Fields: `id` (UUID), `queueSessionId` (FK → `QueueSessionEntity`), `patientId` (FK → `PatientEntity`, nullable for anonymous walk-ins), `userId` (FK → `UserEntity`, nullable), `appointmentId` (FK → `AppointmentEntity`, nullable — links appointment to queue), `ticketNumber` (int — sequential within session), `ticketDisplay` (varchar — formatted: e.g. `U-003-DrAhmed`), `priorityCategoryId` (FK → `QueuePriorityCategoryEntity`), `priorityScore` (int — computed from category, used for ordering), `status` (enum: `WAITING`, `CALLED`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`, `NO_SHOW`, `ON_HOLD`, `CANCELLED`, `TRANSFERRED`), `entryType` (enum: `WALK_IN`, `APPOINTMENT`, `ONLINE_REMOTE`), `patientName` (varchar, nullable — for walk-ins without account), `patientPhone` (varchar, nullable — for walk-ins), `joinedAt` (timestamp), `calledAt` (timestamp, nullable), `serviceStartAt` (timestamp, nullable), `serviceEndAt` (timestamp, nullable), `holdAt` (timestamp, nullable), `holdReason` (varchar, nullable), `estimatedWaitMinutes` (int, nullable), `notes` (text, nullable), `calledBy` (FK → `UserEntity`, nullable), `isOnlineJoin` (boolean, default false), `hasArrived` (boolean, default true — false for online joins until check-in), `counterNumber` (int, nullable — for multi-counter setups), `positionInQueue` (int — dynamic, recalculated)
   - Relations: `ManyToOne` → `QueueSessionEntity`, `PatientEntity`, `UserEntity`, `AppointmentEntity`, `QueuePriorityCategoryEntity`
   - Indexes: on `[queueSessionId, status]`, on `[queueSessionId, priorityScore, joinedAt]` (for ordering)

4. **Create `QueuePriorityCategoryEntity`** — custom priorities per clinic:
   - Fields: `id` (UUID), `clinicId` (FK → `ClinicEntity`), `name` (varchar — e.g. "Urgent", "Elderly", "Pregnant", "VIP", "Normal"), `code` (varchar — e.g. "U", "E", "P", "V", "N"), `priorityScore` (int — lower = higher priority, e.g. Urgent=1, Normal=5), `color` (varchar, nullable — for UI), `icon` (varchar, nullable), `isDefault` (boolean — one per clinic), `isActive` (boolean), `description` (text, nullable)
   - **Unique constraint**: `[clinicId, code]`
   - Seed defaults: "Urgent" (U, score=1), "High" (H, score=2), "Normal" (N, score=3, default), "Low" (L, score=4)

5. **Create `BranchQueueEntity`** (optional shared branch queue):
   - Fields: `id` (UUID), `branchId` (FK → `ClinicBranchEntity`), `clinicId` (FK → `ClinicEntity`), `date` (date), `isSharedQueue` (boolean, default true), `status` (enum), `dispatchMode` (enum: `MANUAL`, `ROUND_ROBIN`, `LEAST_BUSY`), `currentTicketNumber` (int)
   - **Unique constraint**: `[branchId, date]`
   - Links to doctor queues in branch for dispatching

6. **Add `branchQueueSettings` JSON column to `ClinicBranchEntity`** in `src/clinic_branch/entity/clinic_branch.entity.ts`:
   - Schema: `{ holdBehavior: 'KEEP_POSITION' | 'GO_TO_END' | 'NEW_TICKET', useSharedQueue: boolean, dispatchMode: 'MANUAL' | 'ROUND_ROBIN' | 'LEAST_BUSY', autoCallNext: boolean, maxQueueSize: number | null, onlineJoinEnabled: boolean, displayConfig: { showDoctorName: boolean, showEstimatedWait: boolean, showQueueLength: boolean } }`

---

### Phase 2 — DTOs

7. **Create DTOs** in `src/clinic_queue/dto/`:
   - `CreateQueueSessionDto`: `doctorId`, `branchId`, `date?` (defaults today)
   - `JoinQueueDto`: `queueSessionId` or `{ doctorId, branchId, date }`, `patientId?`, `appointmentId?`, `priorityCategoryId?`, `patientName?`, `patientPhone?`, `entryType`, `notes?`
   - `OnlineJoinQueueDto`: extends `JoinQueueDto` with `isOnlineJoin: true`
   - `CallNextDto`: `queueSessionId`
   - `UpdateTicketStatusDto`: `ticketId`, `status`, `notes?`, `holdReason?`
   - `TransferTicketDto`: `ticketId`, `targetQueueSessionId`, `reason?`
   - `QueueFilterDto`: `branchId?`, `doctorId?`, `date?`, `status?` — for listing
   - `CreatePriorityCategoryDto`: `clinicId`, `name`, `code`, `priorityScore`, `color?`, `icon?`
   - `UpdateBranchQueueSettingsDto`: mirrors the JSON schema from step 6
   - `QueueStatsQueryDto`: `branchId?`, `doctorId?`, `dateFrom`, `dateTo`, `groupBy?` (day/week/month)

---

### Phase 3 — Repository Layer

8. **Create `QueueRepository`** in `src/clinic_queue/clinic_queue.repository.ts`:
   - `findOrCreateSession(doctorId, branchId, date)` — atomic upsert
   - `getNextTicketNumber(sessionId)` — uses `INCREMENT` with row lock to avoid race conditions
   - `findNextInQueue(sessionId)` — orders by `priorityScore ASC, joinedAt ASC`, filters `status = WAITING AND hasArrived = true`
   - `getQueuePosition(ticketId)` — counts tickets ahead with better priority or earlier join
   - `getActiveTickets(sessionId, statuses?)` — filtered list
   - `getDailyStats(sessionId)` — aggregated counts and averages
   - `getAnalytics(branchId?, doctorId?, dateRange)` — historical analytics query with grouping
   - `recalculatePositions(sessionId)` — updates `positionInQueue` for all WAITING tickets
   - `bulkExpireNoShows(sessionId, threshold)` — mark tickets as NO_SHOW after timeout

---

### Phase 4 — Service Layer

9. **Implement `ClinicQueueService`** in `src/clinic_queue/clinic_queue.service.ts`:
   - **Session management**: `openQueue(doctorId, branchId, date, userId)`, `pauseQueue(sessionId)`, `resumeQueue(sessionId)`, `closeQueue(sessionId)`
   - **Ticket operations**: `joinQueue(dto)` — validates, generates ticket number, formats display string as `{priorityCode}-{number}-Dr{lastName}`, calculates estimated wait, emits real-time event; `joinOnline(dto)` — same but `hasArrived=false`, `isOnlineJoin=true`; `checkInOnlinePatient(ticketId)` — sets `hasArrived=true`, recalculates position
   - **Queue flow**: `callNext(sessionId, calledBy)` — finds next ticket by priority+time, updates status to `CALLED`, emits notification+WebSocket; `startService(ticketId)` — `CALLED → IN_PROGRESS`; `completeService(ticketId)` — `IN_PROGRESS → COMPLETED`, records service time, updates `avgServiceTimeMinutes` on session; `markNoShow(ticketId)` — `CALLED → NO_SHOW`, auto-calls next; `skipTicket(ticketId)` — `WAITING/CALLED → SKIPPED`; `putOnHold(ticketId, reason)` — applies branch holdBehavior setting; `resumeFromHold(ticketId)` — returns to queue per holdBehavior
   - **Transfer**: `transferTicket(ticketId, targetSessionId, reason)` — moves ticket to another doctor's queue
   - **Estimation**: `calculateEstimatedWait(sessionId, position)` — uses `avgServiceTimeMinutes * position` with fallback to branch `appointmentDuration`
   - **Shared queue**: `joinBranchQueue(dto)` — joins branch-level queue; `dispatchToDoctor(ticketId, doctorId)` — manual dispatch; `autoDispatch(branchId)` — round-robin or least-busy auto-assignment

10. **Create `QueuePriorityService`** — CRUD for clinic priority categories with validation (at least one default, unique codes)

11. **Create `QueueAnalyticsService`** — statistical queries:
    - `getDailyReport(sessionId)`: patient count, avg wait, avg service time, no-show count, peak hour
    - `getDoctorPerformance(doctorId, dateRange)`: avg patients/day, avg service time, efficiency score (served/total)
    - `getBranchReport(branchId, dateRange)`: aggregated across doctors, trends, busiest days
    - `getPeakHoursAnalysis(branchId, dateRange)`: hour-by-hour distribution
    - `getWaitTimeTrends(branchId, dateRange, groupBy)`: trend data for charts
    - `getPredictedWaitTime(sessionId)`: ML-light prediction based on historical averages for same day-of-week and time

---

### Phase 5 — Controller & Endpoints

12. **Implement `ClinicQueueController`** in `src/clinic_queue/clinic_queue.controller.ts` at route `clinic-queue`:

    | Method | Route                           | Role(s)                            | Description                                  |
    | ------ | ------------------------------- | ---------------------------------- | -------------------------------------------- |
    | POST   | `session/open`                  | DOCTOR, RECEPTIONIST, CLINIC_ADMIN | Open queue for doctor+branch+date            |
    | PATCH  | `session/:id/pause`             | DOCTOR, RECEPTIONIST, CLINIC_ADMIN | Pause queue                                  |
    | PATCH  | `session/:id/resume`            | DOCTOR, RECEPTIONIST, CLINIC_ADMIN | Resume queue                                 |
    | PATCH  | `session/:id/close`             | DOCTOR, RECEPTIONIST, CLINIC_ADMIN | Close queue                                  |
    | GET    | `session/:id`                   | Auth'd                             | Get session with tickets                     |
    | GET    | `sessions`                      | Auth'd                             | List sessions (filter by branch/doctor/date) |
    | POST   | `join`                          | RECEPTIONIST, CLINIC_ADMIN         | Add walk-in patient to queue                 |
    | POST   | `join/online`                   | PATIENT                            | Remote join queue from app                   |
    | PATCH  | `ticket/:id/check-in`           | PATIENT, RECEPTIONIST              | Online patient arrives                       |
    | POST   | `call-next/:sessionId`          | DOCTOR, RECEPTIONIST               | Call next patient                            |
    | PATCH  | `ticket/:id/start`              | DOCTOR                             | Start service                                |
    | PATCH  | `ticket/:id/complete`           | DOCTOR                             | Complete service                             |
    | PATCH  | `ticket/:id/no-show`            | DOCTOR, RECEPTIONIST               | Mark no-show                                 |
    | PATCH  | `ticket/:id/skip`               | DOCTOR, RECEPTIONIST               | Skip patient                                 |
    | PATCH  | `ticket/:id/hold`               | DOCTOR                             | Put on hold                                  |
    | PATCH  | `ticket/:id/resume-hold`        | DOCTOR                             | Resume from hold                             |
    | PATCH  | `ticket/:id/transfer`           | DOCTOR, RECEPTIONIST               | Transfer to another doctor                   |
    | PATCH  | `ticket/:id/cancel`             | PATIENT, RECEPTIONIST              | Cancel ticket                                |
    | GET    | `ticket/:id`                    | Auth'd                             | Get ticket detail                            |
    | GET    | `my-ticket`                     | PATIENT                            | Patient's active ticket(s)                   |
    | GET    | `display/:branchId`             | Public (no auth)                   | TV/display screen data — current + next N    |
    | GET    | `display/:branchId/:doctorId`   | Public (no auth)                   | Display for specific doctor                  |
    | GET    | `position/:ticketId`            | Auth'd                             | Real-time position & ETA                     |
    | POST   | `priority-category`             | CLINIC_ADMIN                       | Create priority category                     |
    | GET    | `priority-categories/:clinicId` | Auth'd                             | List categories                              |
    | PATCH  | `priority-category/:id`         | CLINIC_ADMIN                       | Update category                              |
    | DELETE | `priority-category/:id`         | CLINIC_ADMIN                       | Delete category                              |
    | PATCH  | `branch-settings/:branchId`     | CLINIC_ADMIN                       | Update branch queue settings                 |
    | GET    | `stats/session/:sessionId`      | DOCTOR, CLINIC_ADMIN               | Session stats                                |
    | GET    | `stats/doctor/:doctorId`        | DOCTOR, CLINIC_ADMIN               | Doctor performance                           |
    | GET    | `stats/branch/:branchId`        | CLINIC_ADMIN                       | Branch report                                |
    | GET    | `stats/peak-hours/:branchId`    | CLINIC_ADMIN                       | Peak hours analysis                          |
    | GET    | `stats/trends/:branchId`        | CLINIC_ADMIN                       | Wait time trends                             |

---

### Phase 6 — Real-time Layer

13. **Create `QueueGateway`** (WebSocket) at namespace `/queue` — new file `src/clinic_queue/queue.gateway.ts`:
    - Rooms: `queue:{sessionId}`, `branch-queue:{branchId}`, `ticket:{ticketId}`, `display:{branchId}`
    - Events emitted: `queue:updated` (full queue state), `ticket:called` (patient called), `ticket:statusChanged`, `position:updated` (position + ETA), `queue:sessionStatusChanged`
    - Client joins room on connect by providing `sessionId`, `branchId`, or `ticketId`

14. **Extend `EventPublisher`** in `src/events/event.publisher.ts` with a `queue` Redis channel. Add methods: `publishQueueUpdate(sessionId, data)`, `publishTicketCalled(ticketId, data)`, `publishPositionUpdate(ticketId, position, eta)`

15. **Extend `RealtimeSubscriber`** in `src/realtime/realtime.subscriber.ts` to subscribe to `queue` channel and forward to `QueueGateway`

16. **Push notifications** — use `NotificationEmitter.notifyAndStream()` in `src/notification/notification.emit.ts` for:
    - `QUEUE_TURN_APPROACHING` — when patient is N-1 in queue (configurable)
    - `QUEUE_CALLED` — when patient is called
    - `QUEUE_POSITION_UPDATE` — periodic position updates
    - Add these to the `notification_category` enum in `src/common/enum/all.enum.ts`

---

### Phase 7 — Scheduled Jobs & Background Processing

17. **Create `QueueScheduler`** — new file `src/clinic_queue/queue.scheduler.ts`:
    - Cron at midnight: close all `OPEN` sessions for past dates, set status to `CLOSED`
    - Cron every 5 minutes: mark `CALLED` tickets older than configurable timeout (e.g., 10min) as `NO_SHOW`
    - Cron every minute: recalculate estimated wait times for all active sessions and push updates
    - Optional: auto-open queues based on doctor `workingHours` from `DoctorBranchAssociationEntity`

18. **Create `QueueProcessor`** (BullMQ) — new file `src/clinic_queue/queue.processor.ts`:
    - Job: `recalculate-positions` — triggered after any ticket status change
    - Job: `send-approaching-notification` — delayed job to notify patient N minutes before estimated turn

---

### Phase 8 — Module Wiring

19. **Rewrite `ClinicQueueModule`** in `src/clinic_queue/clinic_queue.module.ts`:
    - Import `TypeOrmModule.forFeature([QueueSessionEntity, QueueTicketEntity, QueuePriorityCategoryEntity, BranchQueueEntity])`, `BullModule.registerQueue({ name: 'queue-processing' })`, `NotificationModule`, `EventsModule`
    - Declare providers: `ClinicQueueService`, `QueuePriorityService`, `QueueAnalyticsService`, `QueueRepository`, `QueueGateway`, `QueueScheduler`, `QueueProcessor`
    - Declare controllers: `ClinicQueueController`
    - Export: `ClinicQueueService`

20. **Update `AppModule`** in `src/app.module.ts`: remove the direct `ClinicQueueController` and `ClinicQueueService` from AppModule's controllers/providers (currently redundantly registered there). The module import is sufficient.

---

### Phase 9 — Appointment Integration

21. **Add appointment→queue bridge** in `AppointmentService`: when an appointment status transitions to `CHECKED_IN`, optionally auto-create a queue ticket (if queue session is open for that doctor+branch+date). This connects the two systems without coupling them.

22. **Add `queueTicketId` FK** to `AppointmentEntity` in `src/appointment/entity/appointment.entity.ts` — nullable back-reference so front-end can navigate appointment→queue ticket.

---

### Phase 10 — Seed Data & Migration

23. **Create seed script** at `scripts/seed-queue-priorities.ts`: seeds default priority categories (Urgent, High, Normal, Low) for all existing clinics.

---

### Verification

- Unit tests: `QueueService` ticket ordering (priority + FIFO), hold behavior variants, transfer, concurrent ticket number generation
- Integration tests: full flow — open session → join → call next → start → complete → stats
- WebSocket test: connect to `/queue`, join room, verify events on ticket status changes
- Load test: concurrent `joinQueue` calls to verify no duplicate ticket numbers (row-level lock)
- Postman collection: add queue endpoints to existing postman collection
- Cron verification: check midnight reset, no-show auto-marking, ETA recalculation

---

### Key Decisions

- **Ticket format**: `{PriorityCode}-{SequentialNumber}-Dr{LastName}` (e.g., `U-003-DrAhmed`) — shows both priority and doctor at a glance
- **Hold behavior**: configurable per branch via `branchQueueSettings.holdBehavior` — not hardcoded
- **Queue ↔ Appointment**: separate but connected — appointment check-in can auto-generate a queue ticket, linked via `appointmentId` FK on ticket and `queueTicketId` FK on appointment
- **Shared branch queue**: optional feature enabled via branch settings — when enabled, patients join a branch-wide queue and get dispatched to doctors (manual, round-robin, or least-busy)
- **Display endpoint**: public (no auth required) — designed for TV screens in waiting rooms
- **Entity cleanup**: delete the conflicting entity-as-DTO in `clinic_queue.dto.ts`, replace the broken entity with proper `QueueSessionEntity` + `QueueTicketEntity` (two-entity design instead of flat)

---

## Implementation Progress Checklist

### Phase 1 — Entity & Database Layer

- [x] 1. Delete conflicting DTO-entity in `dto/clinic_queue.dto.ts`
- [x] 2. Create `QueueSessionEntity`
- [x] 3. Create `QueueTicketEntity` (replaces old `ClinicQueueEntity`)
- [x] 4. Create `QueuePriorityCategoryEntity`
- [x] 5. Create `BranchQueueEntity`
- [x] 6. Add `branchQueueSettings` JSON column to `ClinicBranchEntity`
- [x] 7. Add queue enums to `all.enum.ts`

### Phase 2 — DTOs

- [x] 8. Create `CreateQueueSessionDto`
- [x] 9. Create `JoinQueueDto` / `OnlineJoinQueueDto`
- [x] 10. Create `CallNextDto`, `UpdateTicketStatusDto`, `TransferTicketDto`
- [x] 11. Create `QueueFilterDto`, `QueueStatsQueryDto`
- [x] 12. Create `CreatePriorityCategoryDto`, `UpdateBranchQueueSettingsDto`

### Phase 3 — Repository Layer

- [x] 13. Create `QueueRepository` with all methods

### Phase 4 — Service Layer

- [x] 14. Implement `ClinicQueueService` (session + ticket + flow)
- [x] 15. Create `QueuePriorityService`
- [x] 16. Create `QueueAnalyticsService`

### Phase 5 — Controller & Endpoints

- [x] 17. Implement `ClinicQueueController` with all routes

### Phase 6 — Real-time Layer

- [x] 18. Create `QueueGateway` (WebSocket)
- [x] 19. Extend `EventPublisher` with queue channel
- [x] 20. Extend `RealtimeSubscriber` for queue channel
- [x] 21. Add queue notification categories to enums

### Phase 7 — Scheduled Jobs & Background Processing

- [x] 22. Create `QueueScheduler` (cron jobs)
- [x] 23. Create `QueueProcessor` (BullMQ)

### Phase 8 — Module Wiring

- [x] 24. Rewrite `ClinicQueueModule`
- [x] 25. Clean up `AppModule` (remove redundant controller/provider)

### Phase 9 — Appointment Integration

- [x] 26. Add `queueTicketId` FK to `AppointmentEntity`

### Phase 10 — Seed Data

- [x] 27. Create seed script `scripts/seed-queue-priorities.ts`

---

_Last updated: 2026-02-09_
