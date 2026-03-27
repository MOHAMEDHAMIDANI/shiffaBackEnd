# Shiffa — Complete Notification System Plan

> Generated after full codebase scan — February 11, 2026

---

## Table of Contents

1. [Current State Analysis](#1-current-state-analysis)
2. [Architecture Overview](#2-architecture-overview)
3. [Phase 1 — Core Notification Engine](#3-phase-1--core-notification-engine)
4. [Phase 2 — Event-Driven Integration](#4-phase-2--event-driven-integration)
5. [Phase 3 — Scheduled Notifications & Reminders](#5-phase-3--scheduled-notifications--reminders)
6. [Phase 4 — i18n & Templates](#6-phase-4--i18n--templates)
7. [Phase 5 — Infrastructure & Dependencies](#7-phase-5--infrastructure--dependencies)
8. [Phase 6 — Migration & Cleanup](#8-phase-6--migration--cleanup)
9. [Final File Structure](#9-final-file-structure)
10. [Verification & Testing](#10-verification--testing)
11. [Key Decisions](#11-key-decisions)

---

## 1. Current State Analysis

### What Exists

| Component                 | File                                              | Status                                                                                                        |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Notification Entity       | `src/notification/entity/notification.entity.ts`  | Basic — has `userId`, `type`, `category`, `title` (encrypted), `message` (encrypted), `data` (JSON), `isRead` |
| Notification Service      | `src/notification/notification.service.ts`        | 3 methods only: `notify()`, `markRead()`, `list()` — no delivery pipeline                                     |
| Notification Repository   | `src/notification/notification.repository.ts`     | Basic CRUD                                                                                                    |
| SSE Controller            | `src/notification/notification.sse.controller.ts` | In-memory `Map<string, Subject>` per user, **NOT authenticated** (userId from URL param)                      |
| NotificationEmitter       | `src/notification/notification.emit.ts`           | Plain class, **never injected or used anywhere** — orphaned code                                              |
| NotificationModule        | `src/notification/notification.module.ts`         | **NOT imported in AppModule** — only imported by `ClinicJoinRequestModule`                                    |
| EventPublisher            | `src/events/event.publisher.ts`                   | Has `publishNotification()` method but **never called**                                                       |
| RealtimeSubscriber        | `src/realtime/realtime.subscriber.ts`             | Subscribes to Redis `notifications` channel → routes to SSE, but nothing publishes to it                      |
| User.deviceToken          | `src/user/entity/user.entity.ts`                  | Field exists (`varchar(100)`) but **no code reads it**                                                        |
| NotificationCategory enum | `src/common/enum/all.enum.ts`                     | 30+ categories already defined (appointments, chat, medical, queue, etc.)                                     |

### What's Used

Only **ClinicJoinRequestService** calls `NotificationService.notify()`:

- On request creation → notify doctor
- On approve → notify clinic owner
- On reject → notify clinic owner
- **DB persist only** — no real-time push, no SSE trigger, no WebSocket

### Existing Real-Time Infrastructure

| Component           | Tech                    | Namespace                                          |
| ------------------- | ----------------------- | -------------------------------------------------- |
| AppointmentsGateway | Socket.io WebSocket     | `/appointments`                                    |
| QueueGateway        | Socket.io WebSocket     | `/queue`                                           |
| RealtimeBroker      | Redis Pub/Sub (ioredis) | channels: `appointments`, `notifications`, `queue` |
| SSE (notifications) | Server-Sent Events      | `GET /notifications/sse/:userId`                   |

### Existing Event Patterns

| Source               | Pattern                                           | Consumer                                                 |
| -------------------- | ------------------------------------------------- | -------------------------------------------------------- |
| Appointment Service  | `EventPublisher` → Redis Pub/Sub (`appointments`) | `RealtimeSubscriber` → `AppointmentsGateway` (WebSocket) |
| Queue Service        | `EventPublisher` → Redis Pub/Sub (`queue`)        | `RealtimeSubscriber` → `QueueGateway` (WebSocket)        |
| Prescription Service | `EventEmitter2` (`prescription.created`)          | `StockReservationListener`                               |

### Existing Infrastructure (Docker)

| Service       | Port | Purpose                                     |
| ------------- | ---- | ------------------------------------------- |
| PostgreSQL 15 | 5432 | Primary DB (`shiffa`)                       |
| PostgreSQL 16 | 5433 | Global DB (`globaldb` — medication catalog) |
| Redis (cache) | 6379 | Caching, Pub/Sub, BullMQ default            |
| Redis (geo)   | 6380 | Geospatial data                             |
| Redis (queue) | 6381 | BullMQ persistence (AOF enabled)            |

### Existing Relevant Dependencies

| Package                                             | Purpose                                   |
| --------------------------------------------------- | ----------------------------------------- |
| `@nestjs/websockets` + `@nestjs/platform-socket.io` | WebSocket                                 |
| `@nestjs/event-emitter` (EventEmitter2)             | In-process event bus                      |
| `@nestjs/bullmq` + `bullmq`                         | Job queues                                |
| `@nestjs/schedule`                                  | Cron/interval scheduling                  |
| `ioredis`                                           | Redis client                              |
| `nodemailer`                                        | Email (currently OTP only)                |
| `twilio`                                            | SMS (installed but **unused**, TODO only) |

### Gaps Identified

1. **No push notifications** — no Firebase SDK, `deviceToken` field unused
2. **No notification preferences** — users can't opt in/out per category/channel
3. **Single device token** — no multi-device support
4. **No delivery pipeline** — notifications are fire-and-forget DB inserts
5. **SSE endpoint unauthenticated** — userId from URL, no JWT
6. **No notification preferences** — users can't opt in/out per category/channel
7. **Single device token** — no multi-device support
8. **No delivery pipeline** — notifications are fire-and-forget DB inserts
9. **SSE endpoint unauthenticated** — userId from URL, no JWT
10. **No batching/throttling/dedup** for high-frequency events
11. **No `read-all` / `unread-count`** endpoints
12. **No retry logic** for failed deliveries
13. **No appointment reminders** — `reminderSent` field exists but no scheduler
14. **NotificationModule not in AppModule** — most modules can't access it
15. **Chat system empty** — service skeleton, no methods
16. **No email notifications** — nodemailer only used for OTP

---

## 2. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Domain Services                              │
│  Appointment │ Queue │ Prescription │ Chat │ Clinic │ Document │ ...│
└──────┬───────┴───┬───┴──────┬───────┴──┬───┴────┬───┴────┬─────────┘
       │           │          │          │        │        │
       └───────────┴──────────┴──────────┴────────┴────────┘
                              │
                    EventEmitter2.emit()
                              │
                              ▼
              ┌───────────────────────────────┐
              │    NotificationListener       │
              │  @OnEvent('appointment.*')    │
              │  @OnEvent('queue.*')          │
              │  @OnEvent('prescription.*')   │
              │  @OnEvent('chat.*')           │
              │  @OnEvent('clinic.*')         │
              │  @OnEvent('document.*')       │
              │  @OnEvent('doctor.*')         │
              │  @OnEvent('video.*')          │
              │  @OnEvent('stock.*')          │
              │  @OnEvent('security.*')       │
              └───────────┬───────────────────┘
                          │
                          ▼
              ┌───────────────────────────────┐
              │  NotificationOrchestrator     │
              │                               │
              │  1. Resolve recipients        │
              │  2. Load user preferences     │
              │     (Redis-cached, 5min TTL)  │
              │  3. Check quiet hours / DND   │
              │  4. Dedup via groupKey+Redis  │
              │  5. Enqueue per channel       │
              └───────────┬───────────────────┘
                          │
                    BullMQ Queue
                 "notification-delivery"
                   (redis-queue:6381)
                          │
              ┌───────────┴───────────────────┐
              │  NotificationDeliveryProcessor │
              │  (3 retries, exponential backoff)│
             │        ││(FCM) ││      ││     │
             └───┬──┬─┘└──────┘└──────┘└─────┘
                 │  │                SendSMSGate
                 │  │                  HTTP API
                 ▼  ▼
              ┌────┐┌─────┐
              │ WS ││ SSE │
              │    ││(fallback)
              └────┘└─────┘
```

### Delivery Channels

| Channel    | Technology                                                           | Use Case                                                                       |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **In-App** | DB persist + WebSocket (`/notifications` namespace) + SSE (fallback) | Always-on, primary channel                                                     |
| **Email**  | Nodemailer (already installed)                                       | Critical notifications: prescription expiry, document sharing, security alerts |
| **SMS**    | SendSMSGate HTTP REST API                                            | Critical & urgent: appointment reminders, ticket called, security alerts       |

### Real-Time Transport

- **Primary**: Socket.io WebSocket on `/notifications` namespace (consistent with `/appointments` and `/queue`)
- **Fallback**: SSE at `GET /notifications/sse` (secured with JWT)

---

## 3. Phase 1 — Core Notification Engine

### 3.1 New Enums

Add to `src/common/enum/all.enum.ts`:

```typescript
export enum NotificationChannel {
  IN_APP = 'IN_APP',
  EMAIL = 'EMAIL',
  SMS = 'SMS',
}

export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export enum DevicePlatform {
  IOS = 'IOS',
  ANDROID = 'ANDROID',
  WEB = 'WEB',
}
```

### 3.2 Entities

#### Refactor: `notification.entity.ts`

Add these fields to the existing entity:

```typescript
@Column({ type: 'enum', enum: NotificationChannel, default: NotificationChannel.IN_APP })
channel: NotificationChannel;

@Column({ type: 'enum', enum: NotificationStatus, default: NotificationStatus.PENDING })
status: NotificationStatus;

@Column({ type: 'int', default: 0 })
retryCount: number;

@Column({ type: 'timestamp', nullable: true })
deliveredAt: Date;

@Column({ type: 'varchar', length: 500, nullable: true })
failedReason: string;

@Column({ type: 'timestamp', nullable: true })
expiresAt: Date;

@Column({ type: 'varchar', length: 255, nullable: true })
groupKey: string;  // for batching & dedup
```

#### New: `notification-preference.entity.ts`

```typescript
@Entity('notification_preference')
@Unique(['userId', 'category'])
export class NotificationPreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @Column({ type: 'enum', enum: NotificationCategory })
  category: NotificationCategory;

  @Column({ type: 'boolean', default: true })
  inAppEnabled: boolean;

  @Column({ type: 'boolean', default: true })
  emailEnabled: boolean;

  @Column({ type: 'boolean', default: false })
  smsEnabled: boolean; // SMS opt-in only (cost)

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

#### New: `user-device.entity.ts`

```typescript
@Entity('user_device')
@Index(['userId', 'isActive'])
export class UserDeviceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @Column({ type: 'varchar', length: 500 })
  deviceToken: string;

  @Column({ type: 'enum', enum: DevicePlatform })
  platform: DevicePlatform;

  @Column({ type: 'varchar', length: 255, nullable: true })
  deviceName: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamp', nullable: true })
  lastUsedAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
```

#### New: `notification-quiet-hours.entity.ts`

```typescript
@Entity('notification_quiet_hours')
export class NotificationQuietHoursEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { unique: true })
  userId: string;

  @OneToOne(() => UserEntity)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  @Column({ type: 'time', default: '22:00' })
  startTime: string;

  @Column({ type: 'time', default: '07:00' })
  endTime: string;

  @Column({ type: 'varchar', length: 50, default: 'Africa/Algiers' })
  timezone: string;

  @Column({ type: 'timestamp', nullable: true })
  dndUntil: Date; // manual Do Not Disturb override

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

### 3.3 Delivery Channel Services (Strategy Pattern)

Create `src/notification/channels/`:

#### `notification-channel.interface.ts`

```typescript
export interface ChannelPayload {
  notificationId: string;
  userId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  data?: Record<string, any>;
  // Channel-specific
  deviceTokens?: string[]; // push
  email?: string; // email
  phoneNumber?: string; // sms
  htmlBody?: string; // email
}

export interface DeliveryResult {
  success: boolean;
  channel: NotificationChannel;
  error?: string;
  metadata?: Record<string, any>;
}

export interface INotificationChannel {
  channel: NotificationChannel;
  send(payload: ChannelPayload): Promise<DeliveryResult>;
}
```

#### `in-app.channel.ts`

- Persists notification to DB
- Pushes via `NotificationGateway.emitToUser()` (WebSocket)
- Also pushes via `pushSseToUser()` (SSE fallback)

#### `push.channel.ts`

- Wraps `firebase-admin` SDK
- Fetches active device tokens from `UserDeviceEntity`
- Sends via `admin.messaging().sendEachForMulticast()`
- On `messaging/registration-token-not-registered` error → auto-deactivate token in DB
- Supports data-only messages (for custom notification rendering on client)

#### `email.channel.ts`

- Wraps `nodemailer` transporter (reuse config from OTP module)
- Renders HTML from Handlebars templates
- Supports plain-text fallback
- Rate limited to avoid spam classification

#### `sms.channel.ts`

- HTTP client for SendSMSGate REST API
- Config via env vars: `SMS_API_URL`, `SMS_API_KEY`, `SMS_SENDER_ID`
- Interface-based — swappable to any HTTP SMS provider
- 160 char message truncation with smart ellipsis
- Rate limiting per user (max 5 SMS/hour for non-OTP)

```typescript
// SMS Channel - SendSMSGate implementation
@Injectable()
export class SmsChannel implements INotificationChannel {
  channel = NotificationChannel.SMS;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}


### Gaps Addressed (as of 2026)

- **Push notifications**: Device registration and multi-device support planned (future)
- **Notification preferences**: Users can opt in/out per category and channel
- **Delivery pipeline**: All notifications go through NotificationOrchestrator and BullMQ delivery processor
- **SSE endpoint**: Now secured with AuthGuard (JWT)
- **Batching/throttling/dedup**: Implemented via groupKey and Redis
- **`read-all` / `unread-count`** endpoints: Implemented
- **Retry logic**: 3 attempts, exponential backoff
- **Appointment reminders**: Automated reminders via scheduled jobs
- **NotificationModule**: Now globally available
- **Email notifications**: Nodemailer used for all critical alerts
  async send(payload: ChannelPayload): Promise<DeliveryResult> {
    const apiUrl = this.configService.get('SMS_API_URL');
    const apiKey = this.configService.get('SMS_API_KEY');
    const senderId = this.configService.get('SMS_SENDER_ID', 'Shiffa');

    const response = await this.httpService.axiosRef.post(apiUrl + '/send', {

### Delivery Channels

| Channel    | Technology                                                           | Use Case                                                                       |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **In-App** | DB persist + WebSocket (`/notifications` namespace) + SSE (fallback) | Always-on, primary channel                                                     |
| **Email**  | Nodemailer + Handlebars templates                                    | Critical notifications: prescription expiry, document sharing, security alerts |
| **SMS**    | SendSMSGate HTTP REST API                                            | Critical & urgent: appointment reminders, ticket called, security alerts       |
      api_key: apiKey,

### Real-Time Transport

- **Primary**: Socket.io WebSocket on `/notifications` namespace (consistent with `/appointments` and `/queue`)
- **Fallback**: SSE at `GET /notifications/sse` (secured with JWT)
      message: payload.message.substring(0, 160),
    });

    return {
      success: response.data.status === 'success',
      channel: NotificationChannel.SMS,
      metadata: { messageId: response.data.message_id },
    };
  }
}
```

### 3.4 Notification Orchestrator

`src/notification/services/notification-orchestrator.service.ts`

```typescript
@Injectable()
export class NotificationOrchestrator {
  constructor(
    private readonly preferenceService: NotificationPreferenceService,
    private readonly quietHoursRepo: NotificationQuietHoursRepository,

### 3.1 New Enums

See `src/common/enum/all.enum.ts` for:

- `NotificationChannel` (IN_APP, EMAIL, SMS)
- `NotificationStatus` (PENDING, SENT, DELIVERED, FAILED, SKIPPED)
- `DevicePlatform` (IOS, ANDROID, WEB)
    @InjectQueue('notification-delivery') private deliveryQueue: Queue,
    @Inject('REDIS_CACHE') private redisClient: Redis,
  ) {}

  async dispatch(event: NotificationEvent): Promise<void> {
    for (const recipientId of event.recipientIds) {
      // 1. Load preferences (Redis-cached)
      const prefs = await this.preferenceService.getForUser(
        recipientId,
        event.category,
      );

      // 2. Check quiet hours
      const quietHours = await this.getQuietHours(recipientId);
      const isQuietTime = this.isInQuietPeriod(quietHours);

      // 3. Dedup check
      if (event.groupKey) {
        const dedupKey = `notif:dedup:${recipientId}:${event.groupKey}`;
        const exists = await this.redisClient.set(
          dedupKey,
          '1',
          'EX',
          300,

### 3.2 Entities

- `NotificationEntity`: Now includes channel, status, retryCount, deliveredAt, failedReason, expiresAt, groupKey
- `NotificationPreferenceEntity`: Per-user, per-category/channel preferences
- `UserDeviceEntity`: Multi-device support (future)
- `NotificationQuietHoursEntity`: Per-user quiet hours
          'NX',
        );
        if (!exists) continue; // duplicate within 5 min window
      }

      // 4. Enqueue per enabled channel
      const channels = this.resolveChannels(prefs, event.channels, isQuietTime);
      for (const channel of channels) {
        await this.deliveryQueue.add(
          'deliver',
          {
            channel,
            recipientId,
            ...event,
          },
          {
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
            removeOnComplete: 100,
            removeOnFail: 50,

### 3.3 Delivery Channel Services (Strategy Pattern)

- `InAppChannel`: Persists to DB, pushes via WebSocket/SSE
- `EmailChannel`: Nodemailer + Handlebars, rate-limited
- `SmsChannel`: SendSMSGate HTTP API, rate-limited, 160 char truncation
          },
        );
      }
    }
  }

  private resolveChannels(
    prefs,
    requestedChannels,

### 3.4 Notification Orchestrator

Central service that receives events, loads user preferences, checks quiet hours, deduplicates, and enqueues jobs for delivery processor.
    isQuietTime,
  ): NotificationChannel[] {

### 3.5 BullMQ Delivery Processor

- Registered on `notification-delivery` queue (Redis 6381)
- Delegates to channel service, updates status, retries 3x with exponential backoff
    if (prefs.emailEnabled && requestedChannels.includes('EMAIL'))
      channels.push(NotificationChannel.EMAIL);
    if (prefs.smsEnabled && requestedChannels.includes('SMS') && !isQuietTime)
      channels.push(NotificationChannel.SMS);
    return channels;
  }
}
```

### 3.5 BullMQ Delivery Processor

### 3.6 WebSocket Gateway

`/notifications` namespace, emits to user on delivery, fallback to SSE

`src/notification/processors/notification-delivery.processor.ts`

### 3.7 SSE Controller (Secured)

Secured with AuthGuard, userId from JWT, fallback for clients without WebSocket

- On success: update notification `status = DELIVERED`, `deliveredAt`
- On final failure (all retries exhausted): `status = FAILED`, `failedReason`
- Retry: 3 attempts, exponential backoff (1s → 5s → 30s)

### 3.6 WebSocket Gateway

`src/notification/notification.gateway.ts`

```typescript
@WebSocketGateway({ namespace: '/notifications', cors: { origin: '*' } })
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server: Server;

  async handleConnection(client: Socket) {

### 3.8 Notification REST Controller

| Method   | Endpoint                      | Description                                                        |
| -------- | ----------------------------- | ------------------------------------------------------------------ |
| `GET`    | `/notifications`              | List notifications (paginated, filterable by type/category/isRead) |
| `GET`    | `/notifications/unread-count` | Unread count with per-category breakdown                           |
| `PATCH`  | `/notifications/:id/read`     | Mark single as read                                                |
| `PATCH`  | `/notifications/read-all`     | Mark all as read (optionally by category)                          |
| `DELETE` | `/notifications/:id`          | Dismiss/soft-delete notification                                   |
| `GET`    | `/notifications/preferences`  | Get user's notification preferences                                |
| `PUT`    | `/notifications/preferences`  | Update preferences (bulk upsert)                                   |
| `GET`    | `/notifications/quiet-hours`  | Get quiet hours config                                             |
| `PUT`    | `/notifications/quiet-hours`  | Update quiet hours                                                 |
| `POST`   | `/notifications/devices`      | Register device token (future)                                     |
| `DELETE` | `/notifications/devices/:id`  | Unregister device (future)                                         |
| `GET`    | `/notifications/devices`      | List registered devices                                            |
    // Extract JWT from handshake, validate, join user:{userId} room

### 3.9 Module Wiring

- `NotificationModule` is now global and available to all modules
- BullMQ queue registered for delivery
- RealtimeModule imported for broker
- NotificationGateway registered
- NotificationOrchestrator exported
- Orphaned NotificationEmitter deleted
  emitToUser(userId: string, event: string, data: any) {
    this.server.to(`user:${userId}`).emit(event, data);
  }

  // Events: 'notification:new', 'notification:read', 'notification:count'

  @SubscribeMessage('markRead')
  async handleMarkRead(client: Socket, notificationId: string) {
    // mark as read and emit updated count
  }
}
```

### 3.7 SSE Controller (Secured)

Refactor existing `notification.sse.controller.ts`:

- Add `@UseGuards(AuthGuard)`
- Extract `userId` from `req.user.sub` instead of URL param
- Keep as fallback for clients that can't use WebSocket

### 3.8 Notification REST Controller

`src/notification/notification.controller.ts`

| Method   | Endpoint                      | Description                                                        |
| -------- | ----------------------------- | ------------------------------------------------------------------ |
| `GET`    | `/notifications`              | List notifications (paginated, filterable by type/category/isRead) |
| `GET`    | `/notifications/unread-count` | Unread count with per-category breakdown                           |
| `PATCH`  | `/notifications/:id/read`     | Mark single as read                                                |
| `PATCH`  | `/notifications/read-all`     | Mark all as read (optionally by category)                          |
| `DELETE` | `/notifications/:id`          | Dismiss/soft-delete notification                                   |
| `GET`    | `/notifications/preferences`  | Get user's notification preferences                                |
| `PUT`    | `/notifications/preferences`  | Update preferences (bulk upsert)                                   |
| `GET`    | `/notifications/quiet-hours`  | Get quiet hours config                                             |
| `PUT`    | `/notifications/quiet-hours`  | Update quiet hours                                                 |
| `POST`   | `/notifications/devices`      | Register device token (FCM)                                        |
| `DELETE` | `/notifications/devices/:id`  | Unregister device                                                  |
| `GET`    | `/notifications/devices`      | List registered devices                                            |

All endpoints protected with `@UseGuards(AuthGuard)`.

### 3.9 Module Wiring

- Register `NotificationModule` as a **global module** (`@Global()`) in `app.module.ts`
- Import `BullModule.registerQueue({ name: 'notification-delivery' })` in NotificationModule
- Import `RealtimeModule` for the broker
- Register `NotificationGateway`
- Export `NotificationOrchestrator` for direct use if needed
- Delete orphaned `NotificationEmitter` (`notification.emit.ts`)

---

## 4. Phase 2 — Event-Driven Integration

### 4.1 Notification Event Types

`src/notification/events/notification-events.ts`

```typescript
export interface NotificationEvent {
  type: string; // e.g. 'appointment.created'
  category: NotificationCategory;
  recipientIds: string[]; // target user IDs
  channels: NotificationChannel[]; // requested channels
  title: string; // or template key
  message: string; // or template key
  data?: Record<string, any>; // extra payload
  groupKey?: string; // dedup key
  templateContext?: Record<string, any>; // for i18n template rendering
}
```

### 4.2 Complete Event Catalog

| Event Name                    | Source Module                | Recipients                | Channels            | Priority |
| ----------------------------- | ---------------------------- | ------------------------- | ------------------- | -------- |
| **Appointments**              |                              |                           |                     |          |
| `appointment.created`         | AppointmentService           | patient, doctor           | in-app, push        | normal   |
| `appointment.confirmed`       | AppointmentService           | patient                   | in-app, push        | normal   |
| `appointment.cancelled`       | AppointmentService           | counterpart               | in-app, push, SMS   | high     |
| `appointment.rescheduled`     | AppointmentService           | counterpart               | in-app, push, SMS   | high     |
| `appointment.reminder`        | AppointmentReminderScheduler | patient                   | in-app, push, SMS   | high     |
| `appointment.completed`       | AppointmentService           | patient                   | in-app              | low      |
| `appointment.noshow`          | AppointmentService           | patient                   | in-app, push        | normal   |
| **Queue**                     |                              |                           |                     |          |
| `queue.ticket.called`         | QueueService                 | patient                   | in-app, push, SMS   | critical |
| `queue.turn.approaching`      | QueueProcessor               | patient                   | in-app, push        | high     |
| `queue.position.updated`      | QueueService                 | patient                   | in-app              | low      |
| `queue.session.opened`        | QueueService                 | waiting patients          | in-app, push        | normal   |
| `queue.session.paused`        | QueueService                 | waiting patients          | in-app              | normal   |
| `queue.session.closed`        | QueueService                 | waiting patients          | in-app, push        | high     |
| `queue.ticket.transferred`    | QueueService                 | patient                   | in-app, push        | normal   |
| **Prescriptions**             |                              |                           |                     |          |
| `prescription.created`        | PrescriptionService          | patient                   | in-app, push        | normal   |
| `prescription.dispensed`      | PrescriptionService          | patient                   | in-app, push        | normal   |
| `prescription.expiring`       | PrescriptionExpiryScheduler  | patient, doctor           | in-app, push, email | high     |
| `prescription.expired`        | PrescriptionExpiryScheduler  | patient                   | in-app              | normal   |
| **Chat**                      |                              |                           |                     |          |
| `chat.message.new`            | ChatService                  | conversation participants | in-app, push        | normal   |
| `chat.message.pinned`         | ChatService                  | conversation participants | in-app              | low      |
| **Clinic**                    |                              |                           |                     |          |
| `clinic.join.requested`       | ClinicJoinRequestService     | doctor                    | in-app, push        | normal   |
| `clinic.join.approved`        | ClinicJoinRequestService     | requester (clinic owner)  | in-app, push        | normal   |
| `clinic.join.rejected`        | ClinicJoinRequestService     | requester (clinic owner)  | in-app, push        | normal   |
| **Documents**                 |                              |                           |                     |          |
| `document.shared`             | MedicalDocumentService       | recipient                 | in-app, push, email | normal   |
| `document.permission.granted` | DocumentPermissionService    | patient                   | in-app              | normal   |
| `document.permission.revoked` | DocumentPermissionService    | patient                   | in-app              | normal   |
| **Doctor**                    |                              |                           |                     |          |
| `doctor.leave.approved`       | DoctorLeaveService           | doctor                    | in-app, push        | normal   |
| `doctor.leave.rejected`       | DoctorLeaveService           | doctor                    | in-app, push        | normal   |
| `doctor.leave.created`        | DoctorLeaveService           | affected patients         | in-app, push, SMS   | high     |
| **Video Consultation**        |                              |                           |                     |          |
| `video.consultation.starting` | VideoConsultationService     | patient, doctor           | in-app, push        | critical |
| `video.consultation.reminder` | Scheduler                    | patient, doctor           | in-app, push, SMS   | high     |
| **Stock**                     |                              |                           |                     |          |
| `stock.low`                   | ClinicMedicationStockService | clinic owner              | in-app, email       | normal   |
| **Security**                  |                              |                           |                     |          |
| `security.login.new_device`   | AuthService                  | user                      | in-app, push        | high     |
| `security.password.changed`   | AuthService                  | user                      | in-app, email       | high     |

### 4.3 Notification Event Listener

`src/notification/listeners/notification.listener.ts`

```typescript
@Injectable()
export class NotificationListener {
  constructor(
    private readonly orchestrator: NotificationOrchestrator,
    private readonly templateService: NotificationTemplateService,
    private readonly userService: UserService,
  ) {}

  @OnEvent('appointment.*')
  async handleAppointmentEvent(event: AppointmentNotificationPayload) {
    const eventType = event.eventName; // 'appointment.created', etc.
    const recipients = this.resolveAppointmentRecipients(event);

    for (const recipientId of recipients) {
      const user = await this.userService.findById(recipientId);
      const lang = user.preferredLanguage || 'ar';
      const { title, message } = this.templateService.render(
        eventType,
        lang,
        event.context,
      );

      await this.orchestrator.dispatch({
        type: eventType,
        category: NotificationCategory.APPOINTMENT_REMINDER, // or appropriate
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message,
        data: event.data,
        groupKey: `appointment:${event.appointmentId}:${eventType}`,
      });
    }
  }

  @OnEvent('queue.*')
  async handleQueueEvent(event: QueueNotificationPayload) {
    /* ... */
  }

  @OnEvent('prescription.*')
  async handlePrescriptionEvent(event: PrescriptionNotificationPayload) {
    /* ... */
  }

  @OnEvent('chat.*')
  async handleChatEvent(event: ChatNotificationPayload) {
    /* ... */
  }

  @OnEvent('clinic.*')
  async handleClinicEvent(event: ClinicNotificationPayload) {
    /* ... */
  }

  @OnEvent('document.*')
  async handleDocumentEvent(event: DocumentNotificationPayload) {
    /* ... */
  }

  @OnEvent('doctor.*')
  async handleDoctorEvent(event: DoctorNotificationPayload) {
    /* ... */
  }

  @OnEvent('video.*')
  async handleVideoEvent(event: VideoNotificationPayload) {
    /* ... */
  }

  @OnEvent('stock.*')
  async handleStockEvent(event: StockNotificationPayload) {
    /* ... */
  }

  @OnEvent('security.*')
  async handleSecurityEvent(event: SecurityNotificationPayload) {
    /* ... */
  }
}
```

### 4.4 Service Integration (changes per module)

Each service needs **one line** added per action to emit the event:

```typescript
// Example: appointment.service.ts → createAppointment()
async createAppointment(dto: CreateAppointmentDto) {
  const appointment = await this.appointmentRepo.create(dto);

  // Existing: publish to Redis for WebSocket (keep this)
  this.eventPublisher.publishAppointment('created', appointment);

  // NEW: emit for notification system
  this.eventEmitter.emit('appointment.created', {
    eventName: 'appointment.created',
    appointmentId: appointment.id,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,
    channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
    context: { doctorName: appointment.doctor.name, date: appointment.startTime },
    data: { appointmentId: appointment.id },
  });

  return appointment;
}
```

**Modules to modify** (inject `EventEmitter2`, add `.emit()` calls):

| Module                | File                             | Actions to emit                                                  |
| --------------------- | -------------------------------- | ---------------------------------------------------------------- |
| Appointment           | `appointment.service.ts`         | create, confirm, cancel, reschedule, complete, no-show           |
| ClinicQueue           | queue services                   | ticket called, position update, session state changes            |
| Prescription          | `prescription.service.ts`        | create (already emits `prescription.created` — extend), dispense |
| ClinicJoinRequest     | `clinic_join_request.service.ts` | Replace direct `notificationService.notify()` calls with events  |
| MedicalDocument       | service file                     | share document                                                   |
| DocumentPermission    | service file                     | grant/revoke permission                                          |
| DoctorLeave           | service file                     | create, approve, reject                                          |
| VideoConsultation     | service file                     | schedule, start, end                                             |
| ClinicMedicationStock | service file                     | stock threshold reached                                          |
| Auth                  | `auth.service.ts`                | login from new device, password change                           |

---

## 5. Phase 3 — Scheduled Notifications & Reminders

### 5.1 Appointment Reminder Scheduler

`src/appointment/schedulers/appointment-reminder.scheduler.ts`

```typescript
@Injectable()
export class AppointmentReminderScheduler {
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sendReminders() {
    // 24-hour reminder
    const in24h = await this.appointmentRepo.findUpcoming(24 * 60, false);
    for (const appt of in24h) {
      this.eventEmitter.emit('appointment.reminder', {
        appointmentId: appt.id,
        patientId: appt.patientId,
        reminderType: '24h',
        channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
      });
      await this.appointmentRepo.markReminderSent(appt.id);
    }

    // 1-hour reminder
    const in1h = await this.appointmentRepo.findUpcoming(60, true); // where 24h reminder already sent
    for (const appt of in1h) {
      this.eventEmitter.emit('appointment.reminder', {
        appointmentId: appt.id,
        patientId: appt.patientId,
        reminderType: '1h',
        channels: [
          NotificationChannel.IN_APP,
          NotificationChannel.PUSH,
          NotificationChannel.SMS,
        ],
      });
    }
  }
}
```

### 5.2 Enhanced Prescription Expiry Scheduler

Update existing prescription scheduler — when marking prescriptions as expiring/expired:

```typescript
// In existing daily cron
const expiringSoon = await this.prescriptionRepo.findExpiringSoon(7); // 7 days
for (const rx of expiringSoon) {
  this.eventEmitter.emit('prescription.expiring', {
    prescriptionId: rx.id,
    patientId: rx.patientId,
    doctorId: rx.doctorId,
    channels: [
      NotificationChannel.IN_APP,
      NotificationChannel.PUSH,
      NotificationChannel.EMAIL,
    ],
  });
}
```

### 5.3 Video Consultation Reminder

Hook into appointment reminder scheduler — for appointments with video consultation:

```typescript
if (appointment.type === AppointmentType.VIDEO_CONSULTATION) {
  this.eventEmitter.emit('video.consultation.reminder', {
    appointmentId: appointment.id,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,
    channels: [
      NotificationChannel.IN_APP,
      NotificationChannel.PUSH,
      NotificationChannel.SMS,
    ],
  });
}
```

---

## 6. Phase 4 — i18n & Templates

### 6.1 Notification Templates

`src/notification/templates/notification-templates.ts`

```typescript
export const NOTIFICATION_TEMPLATES: Record<
  string,
  Record<string, { title: string; body: string }>
> = {
  'appointment.created': {
    ar: {
      title: 'موعد جديد',
      body: 'تم حجز موعد مع د. {{doctorName}} في {{date}} الساعة {{time}}',
    },
    fr: {
      title: 'Nouveau rendez-vous',
      body: 'Rendez-vous pris avec Dr. {{doctorName}} le {{date}} à {{time}}',
    },
    en: {
      title: 'New Appointment',
      body: 'Appointment booked with Dr. {{doctorName}} on {{date}} at {{time}}',
    },
  },
  'appointment.cancelled': {
    ar: {
      title: 'تم إلغاء الموعد',
      body: 'تم إلغاء موعدك مع د. {{doctorName}} المقرر في {{date}}',
    },
    fr: {
      title: 'Rendez-vous annulé',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} prévu le {{date}} a été annulé',
    },
    en: {
      title: 'Appointment Cancelled',
      body: 'Your appointment with Dr. {{doctorName}} on {{date}} has been cancelled',
    },
  },
  'appointment.reminder': {
    ar: {
      title: 'تذكير بالموعد',
      body: 'موعدك مع د. {{doctorName}} بعد {{timeLeft}}',
    },
    fr: {
      title: 'Rappel de rendez-vous',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} est dans {{timeLeft}}',
    },
    en: {
      title: 'Appointment Reminder',
      body: 'Your appointment with Dr. {{doctorName}} is in {{timeLeft}}',
    },
  },
  'queue.ticket.called': {
    ar: {
      title: 'تم استدعاؤك!',
      body: 'رقم تذكرتك {{ticketNumber}} — توجه إلى {{roomName}} الآن',
    },
    fr: {
      title: 'Votre tour!',
      body: 'Ticket {{ticketNumber}} — Rendez-vous à {{roomName}} maintenant',
    },
    en: {
      title: "You're called!",
      body: 'Ticket {{ticketNumber}} — Go to {{roomName}} now',
    },
  },
  'queue.turn.approaching': {
    ar: {
      title: 'دورك يقترب',
      body: 'أنت رقم {{position}} في الطابور. استعد!',
    },
    fr: {
      title: 'Votre tour approche',
      body: 'Vous êtes le numéro {{position}} dans la file. Préparez-vous!',
    },
    en: {
      title: 'Your turn is approaching',
      body: "You're #{{position}} in the queue. Get ready!",
    },
  },
  'prescription.created': {
    ar: {
      title: 'وصفة طبية جديدة',
      body: 'أصدر د. {{doctorName}} وصفة طبية جديدة لك',
    },
    fr: {
      title: 'Nouvelle ordonnance',
      body: 'Dr. {{doctorName}} a émis une nouvelle ordonnance pour vous',
    },
    en: {
      title: 'New Prescription',
      body: 'Dr. {{doctorName}} has issued a new prescription for you',
    },
  },
  'prescription.expiring': {
    ar: {
      title: 'وصفة طبية على وشك الانتهاء',
      body: 'ستنتهي صلاحية وصفتك الطبية في {{daysLeft}} أيام',
    },
    fr: {
      title: 'Ordonnance bientôt expirée',
      body: 'Votre ordonnance expire dans {{daysLeft}} jours',
    },
    en: {
      title: 'Prescription Expiring',
      body: 'Your prescription expires in {{daysLeft}} days',
    },
  },
  'chat.message.new': {
    ar: { title: 'رسالة جديدة', body: '{{senderName}}: {{messagePreview}}' },
    fr: {
      title: 'Nouveau message',
      body: '{{senderName}}: {{messagePreview}}',
    },
    en: { title: 'New Message', body: '{{senderName}}: {{messagePreview}}' },
  },
  'clinic.join.requested': {
    ar: { title: 'طلب انضمام جديد', body: 'عيادة {{clinicName}} تطلب انضمامك' },
    fr: {
      title: "Demande d'adhésion",
      body: 'La clinique {{clinicName}} souhaite vous recruter',
    },
    en: {
      title: 'Join Request',
      body: '{{clinicName}} clinic wants you to join',
    },
  },
  'document.shared': {
    ar: {
      title: 'مستند جديد',
      body: 'تمت مشاركة مستند طبي معك من {{sharedBy}}',
    },
    fr: {
      title: 'Document partagé',
      body: 'Un document médical a été partagé avec vous par {{sharedBy}}',
    },
    en: {
      title: 'Document Shared',
      body: 'A medical document has been shared with you by {{sharedBy}}',
    },
  },
  'doctor.leave.created': {
    ar: {
      title: 'إشعار غياب الطبيب',
      body: 'د. {{doctorName}} سيكون غائباً من {{startDate}} إلى {{endDate}}. قد يتأثر موعدك.',
    },
    fr: {
      title: 'Absence du médecin',
      body: 'Dr. {{doctorName}} sera absent du {{startDate}} au {{endDate}}. Votre rendez-vous peut être affecté.',
    },
    en: {
      title: 'Doctor Leave Notice',
      body: 'Dr. {{doctorName}} will be away from {{startDate}} to {{endDate}}. Your appointment may be affected.',
    },
  },
  'video.consultation.starting': {
    ar: {
      title: 'بدء الاستشارة بالفيديو',
      body: 'استشارتك بالفيديو مع د. {{doctorName}} تبدأ الآن',
    },
    fr: {
      title: 'Consultation vidéo',
      body: 'Votre consultation vidéo avec Dr. {{doctorName}} commence maintenant',
    },
    en: {
      title: 'Video Consultation Starting',
      body: 'Your video consultation with Dr. {{doctorName}} is starting now',
    },
  },
  'stock.low': {
    ar: {
      title: 'تنبيه المخزون',
      body: 'مخزون {{medicationName}} منخفض ({{currentStock}} متبقي)',
    },
    fr: {
      title: 'Alerte stock',
      body: 'Stock de {{medicationName}} faible ({{currentStock}} restant)',
    },
    en: {
      title: 'Stock Alert',
      body: '{{medicationName}} stock is low ({{currentStock}} remaining)',
    },
  },
  'security.login.new_device': {
    ar: {
      title: 'تسجيل دخول جديد',
      body: 'تم تسجيل الدخول من جهاز جديد: {{deviceInfo}}',
    },
    fr: {
      title: 'Nouvelle connexion',
      body: 'Connexion depuis un nouvel appareil: {{deviceInfo}}',
    },
    en: { title: 'New Login', body: 'Login from a new device: {{deviceInfo}}' },
  },
  'security.password.changed': {
    ar: {
      title: 'تم تغيير كلمة المرور',
      body: 'تم تغيير كلمة مرور حسابك بنجاح',
    },
    fr: {
      title: 'Mot de passe modifié',
      body: 'Le mot de passe de votre compte a été modifié avec succès',
    },
    en: {
      title: 'Password Changed',
      body: 'Your account password has been successfully changed',
    },
  },
};
```

### 6.2 Email HTML Templates

`src/notification/templates/email/` — Handlebars templates:

| Template                   | Used By                                          |
| -------------------------- | ------------------------------------------------ |
| `base-layout.hbs`          | Base wrapper with Shiffa branding, header/footer |
| `appointment-reminder.hbs` | Appointment reminders                            |
| `prescription-expiry.hbs`  | Prescription expiry warnings                     |
| `document-shared.hbs`      | Document sharing notifications                   |
| `security-alert.hbs`       | Login alerts, password changes                   |

---

## 7. Phase 5 — Infrastructure & Dependencies

### 7.1 New npm Packages

```bash
npm install firebase-admin axios handlebars
npm install -D @types/handlebars
```

Remove `twilio` if not needed:

```bash
npm uninstall twilio
```

### 7.2 Environment Variables

```env
# Firebase Cloud Messaging
FIREBASE_PROJECT_ID=shiffa-xxxxx
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@shiffa-xxxxx.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# SMS (SendSMSGate)
SMS_API_URL=https://api.sendsmsgate.com
SMS_API_KEY=your_api_key_here
SMS_SENDER_ID=Shiffa

# Email Notifications (reuse OTP transport config)
EMAIL_NOTIFICATION_FROM=notifications@shiffa.dz

# Notification Defaults
NOTIFICATION_QUIET_HOURS_DEFAULT_START=22:00
NOTIFICATION_QUIET_HOURS_DEFAULT_END=07:00
NOTIFICATION_QUIET_HOURS_TIMEZONE=Africa/Algiers
NOTIFICATION_SMS_RATE_LIMIT=5  # max SMS per user per hour
```

### 7.3 BullMQ Queue Registration

```typescript
// In NotificationModule
BullModule.registerQueue({
  name: 'notification-delivery',
  connection: {
    host: process.env.REDIS_QUEUE_HOST || 'localhost',
    port: parseInt(process.env.REDIS_QUEUE_PORT) || 6381,
  },
});
```

### 7.4 Docker Compose

No new containers needed. Existing infrastructure is sufficient:

- PostgreSQL for notification/preference/device entities
- Redis (cache, port 6379) for Pub/Sub and preference caching
- Redis (queue, port 6381, AOF) for BullMQ notification delivery queue

---

## 8. Phase 6 — Migration & Cleanup

### 8.1 Refactor Existing Code

| Action                          | File                             | Details                                                                                    |
| ------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------ |
| **Replace** direct notify calls | `clinic_join_request.service.ts` | Replace `this.notificationService.notify()` with `this.eventEmitter.emit('clinic.join.*')` |
| **Deprecate** `deviceToken`     | `user.entity.ts`                 | Keep field for now, mark `@deprecated`. New `UserDeviceEntity` takes over                  |
| **Delete** orphan class         | `notification.emit.ts`           | Never instantiated, never used                                                             |
| **Update** RealtimeSubscriber   | `realtime.subscriber.ts`         | Route `notifications` channel to `NotificationGateway` instead of raw SSE                  |
| **Register** NotificationModule | `app.module.ts`                  | Add to imports (currently missing)                                                         |

### 8.2 Seed Script

`scripts/seed-notification-preferences.ts`

For existing users, create default preferences for all notification categories:

- All `inAppEnabled = true`
- All `pushEnabled = true`
- All `emailEnabled = true`
- All `smsEnabled = false` (opt-in only due to cost)

---

## 9. Final File Structure

```
src/notification/
├── notification.module.ts                          # @Global() module, BullMQ queue, all providers
├── notification.controller.ts                      # Full REST API (list, read, preferences, devices)
├── notification.gateway.ts                         # WebSocket /notifications namespace
├── notification.sse.controller.ts                  # Secured SSE fallback (refactored)
│
├── services/
│   ├── notification.service.ts                     # DB CRUD (refactored: pagination, unread count, read-all)
│   ├── notification-orchestrator.service.ts         # Dispatch engine: prefs, quiet hours, dedup, enqueue
│   ├── notification-preference.service.ts           # Preference CRUD with Redis caching
│   └── notification-template.service.ts             # i18n template rendering (ar/fr/en)
│
├── channels/
│   ├── notification-channel.interface.ts            # INotificationChannel interface
│   ├── in-app.channel.ts                            # DB persist + WebSocket + SSE push
│   ├── push.channel.ts                              # Firebase Admin SDK (FCM)
│   ├── email.channel.ts                             # Nodemailer + Handlebars templates
│   └── sms.channel.ts                               # SendSMSGate HTTP API
│
├── processors/
│   └── notification-delivery.processor.ts           # BullMQ worker: route to channel, retry, status update
│
├── listeners/
│   └── notification.listener.ts                     # @OnEvent handlers for all domain events
│
├── events/
│   └── notification-events.ts                       # Event type constants, payload interfaces
│
├── templates/
│   ├── notification-templates.ts                    # i18n template map (ar/fr/en)
│   └── email/
│       ├── base-layout.hbs
│       ├── appointment-reminder.hbs
│       ├── prescription-expiry.hbs
│       ├── document-shared.hbs
│       └── security-alert.hbs
│
├── dto/
│   ├── create-notification.dto.ts                   # Refactored
│   ├── list-notifications-query.dto.ts              # Pagination + filters
│   ├── notification-preference.dto.ts               # Preference upsert
│   ├── quiet-hours.dto.ts                           # Quiet hours config
│   └── register-device.dto.ts                       # FCM token registration
│
├── entity/
│   ├── notification.entity.ts                       # Refactored: + channel, status, retryCount, etc.
│   ├── notification-preference.entity.ts            # Per-user, per-category channel toggles
│   ├── user-device.entity.ts                        # Multi-device FCM tokens
│   └── notification-quiet-hours.entity.ts           # Quiet hours + DND
│
└── repositories/
    ├── notification.repository.ts                   # Refactored: pagination, unread count, read-all
    ├── notification-preference.repository.ts        # Preference CRUD
    └── user-device.repository.ts                    # Device token management
```

---

## 10. Verification & Testing

### Unit Tests

| Test Suite                      | What to Test                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `NotificationOrchestrator`      | Preference filtering, quiet hours logic, dedup via Redis, channel resolution |
| `InAppChannel`                  | DB persistence, WebSocket emit, SSE push                                     |
| `PushChannel`                   | FCM payload construction, token invalidation on error, multi-device          |
| `EmailChannel`                  | Template rendering, nodemailer transport                                     |
| `SmsChannel`                    | HTTP request to SendSMSGate, 160-char truncation, rate limiting              |
| `NotificationListener`          | Event-to-notification mapping, recipient resolution, template key selection  |
| `NotificationPreferenceService` | Redis caching, cache invalidation on update                                  |

### Integration Tests

- Emit `appointment.created` → verify: notification record in DB, WebSocket event received, push sent (mock FCM)
- Update preferences (disable push for appointments) → emit event → verify push NOT sent
- Set quiet hours → emit event during quiet period → verify push/SMS deferred, in-app delivered
- Register 3 devices → emit event → verify FCM sent to all 3 tokens
- Dedup: emit same event twice within 5 min → verify only 1 notification created

### E2E / Manual Testing (Postman)

Add `Shiffa — Notification System Tests.postman_collection.json`:

1. `POST /notifications/devices` — register FCM token
2. `GET /notifications/devices` — list devices
3. `PUT /notifications/preferences` — update preferences
4. `GET /notifications/preferences` — verify preferences
5. `PUT /notifications/quiet-hours` — set quiet hours
6. Trigger an appointment → verify `GET /notifications` shows it
7. `GET /notifications/unread-count` — check count
8. `PATCH /notifications/:id/read` — mark read
9. `PATCH /notifications/read-all` — mark all read
10. `DELETE /notifications/:id` — dismiss
11. WebSocket: connect to `/notifications`, join room, observe events
12. SSE: `GET /notifications/sse` with JWT, observe stream

---

## 11. Key Decisions

| Decision                              | Rationale                                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WebSocket primary + SSE fallback**  | Consistency with existing `/appointments` and `/queue` gateways. WebSocket supports bidirectional communication (read receipts). SSE for legacy/simple clients.                                   |
| **EventEmitter2 for internal events** | Decouples notification logic from business logic. Same pattern already used for `prescription.created` → stock reservation. Wildcard listeners reduce boilerplate.                                |
| **BullMQ delivery queue**             | Reliability (persistent on redis-queue:6381 with AOF). Retry with exponential backoff. Rate limiting for SMS/email. Non-blocking (notification doesn't slow down the API response).               |
| **SendSMSGate for SMS**               | Supports Algeria (Djezzy, Mobilis, Ooredoo). HTTP REST API. Pay-as-you-go. Wrapped behind `INotificationChannel` interface — swappable to any provider.                                           |
| **Multi-device tokens table**         | Real users have phone + tablet + web. Single `deviceToken` field on User is insufficient. `UserDeviceEntity` supports unlimited devices with platform tracking and auto-cleanup.                  |
| **Redis-cached preferences**          | Notification dispatch is high-frequency. DB lookup on every notification is wasteful. 5-min TTL cache with invalidation on preference update.                                                     |
| **@Global() NotificationModule**      | Every feature module needs to emit events. Making it global avoids importing `NotificationModule` in 10+ modules. Only `EventEmitter2` injection needed in services (already globally available). |
| **SMS opt-in only (default off)**     | SMS costs money per message. Default `smsEnabled = false` in preferences. Users explicitly opt in. Critical exceptions (ticket called, appointment in 1 hour) can override via channel priority.  |
| **3 languages (ar/fr/en)**            | Algeria's primary languages. User's `preferredLanguage` field already exists on UserEntity. Default `ar`.                                                                                         |
| **Handlebars for email**              | Lightweight, logic-less templates. Already proven pattern. Better than string interpolation for complex HTML.                                                                                     |
