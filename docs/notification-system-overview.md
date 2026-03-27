# Shiffa — Notification System Overview

## What We're Building

A robust, multi-channel notification system that keeps patients, doctors, and clinic owners informed in real-time across every feature in the app. Built on PostgreSQL, Redis, BullMQ, and Socket.io, with fallback to SSE for real-time delivery.

---

## Delivery Channels

| Channel    | How It Works                                                                                           | When It's Used                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| **In-App** | Notification bell inside the app (real-time via WebSocket `/notifications` namespace, fallback to SSE) | Every notification                                                |
| **Email**  | HTML emails with Shiffa branding (Nodemailer, Handlebars templates)                                    | Critical alerts (prescription expiry, security, document sharing) |
| **SMS**    | Text messages via SendSMSGate (Djezzy, Mobilis, Ooredoo)                                               | Urgent actions (appointment reminders, queue ticket called)       |

---

## What Gets Notified

### Appointments

- New appointment booked → patient & doctor notified
- Appointment confirmed, cancelled, or rescheduled → counterpart notified
- **Automated reminders** — 24 hours before and 1 hour before (SMS)
- Appointment completed or no-show

### Queue System

- **Ticket called** → patient gets SMS instantly
- Turn approaching (2-3 people ahead) → In-App notification
- Queue session opened/closed → all waiting patients notified
- Position updates in real-time

### Prescriptions

- New prescription issued → patient notified
- Prescription dispensed → patient notified
- **Expiry warnings** — 7 days before expiration → patient & doctor notified via email
- Prescription expired

### Chat

- New message received → In-App notification to participants
- Message pinned

### Clinic Management

- Doctor join request received → doctor notified
- Join request approved/rejected → clinic owner notified

### Medical Documents

- Document shared with patient → email notification
- Permission granted or revoked

### Doctor Leave

- Leave approved/rejected → doctor notified
- Leave created → **affected patients notified** (their appointments may need rescheduling)

### Video Consultation

- Consultation starting now → In-App notification
- 15-minute reminder → SMS

### Stock Alerts

- Medication stock running low → clinic owner notified via email

### Security

- Login from a new device → In-App alert
- Password changed → email confirmation

---

## User Control & Preferences

Users have full control over their notifications:

- **Per-category toggles** — turn off notifications for specific types (e.g., disable queue position updates but keep ticket-called alerts)
- **Per-channel control** — choose which channels to receive on (In-App, Email, SMS)
- **Quiet hours / Do Not Disturb** — set hours when SMS are silenced (default: 10 PM – 7 AM Algeria time). In-app notifications still accumulate silently
- **SMS is opt-in only** — users explicitly enable SMS notifications (since it costs per message)
- **Device registration** — users can register multiple devices for push notifications (future)

---

## Multi-Language Support

All notifications are available in **Arabic**, **French**, and **English** — based on each user's language preference in their profile.

---

## Technical Highlights

- **Real-time delivery** — notifications appear instantly via WebSocket (`/notifications` namespace) or SSE fallback
- **Reliable delivery** — notifications go through a persistent BullMQ job queue with automatic retry (3 attempts, exponential backoff)
- **Smart deduplication** — prevents duplicate notifications for the same event within a 5-minute window (groupKey + Redis)
- **Non-blocking** — notification processing doesn't slow down API responses; everything is queued and processed in the background
- **No new infrastructure needed** — built on our existing PostgreSQL, Redis, and BullMQ stack
- **Delivery pipeline** — NotificationOrchestrator, channel strategies, and delivery processor
- **API secured** — all endpoints protected by AuthGuard (JWT)

---

## API Endpoints (for mobile/web team)

| Action                          | Endpoint                            |
| ------------------------------- | ----------------------------------- |
| List my notifications           | `GET /notifications`                |
| Unread count                    | `GET /notifications/unread-count`   |
| Mark as read                    | `PATCH /notifications/:id/read`     |
| Mark all read                   | `PATCH /notifications/read-all`     |
| Dismiss notification            | `DELETE /notifications/:id`         |
| Get my preferences              | `GET /notifications/preferences`    |
| Update preferences              | `PUT /notifications/preferences`    |
| Get quiet hours                 | `GET /notifications/quiet-hours`    |
| Set quiet hours                 | `PUT /notifications/quiet-hours`    |
| Register device (future)        | `POST /notifications/devices`       |
| Unregister device (future)      | `DELETE /notifications/devices/:id` |
| List registered devices         | `GET /notifications/devices`        |
| Real-time stream (WebSocket)    | `ws://host/notifications`           |
| Real-time stream (SSE fallback) | `GET /notifications/sse`            |
