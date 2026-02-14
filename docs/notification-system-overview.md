# Shiffa — Notification System Overview

## What We're Building

A complete multi-channel notification system that keeps patients, doctors, and clinic owners informed in real-time across every feature in the app.

---

## Delivery Channels

| Channel    | How It Works                                                      | When It's Used                                                    |
| ---------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| **In-App** | Notification bell inside the app (real-time via WebSocket)        | Every notification                                                |
| **Push**   | Mobile/web push notifications via Firebase                        | When the app is in background                                     |
| **Email**  | HTML emails with Shiffa branding                                  | Critical alerts (prescription expiry, security, document sharing) |
| **SMS**    | Text messages via SendSMSGate (supports Djezzy, Mobilis, Ooredoo) | Urgent actions (appointment reminders, queue ticket called)       |

---

## What Gets Notified

### Appointments

- New appointment booked → patient & doctor notified
- Appointment confirmed, cancelled, or rescheduled → counterpart notified
- **Automated reminders** — 24 hours before (push) and 1 hour before (push + SMS)
- Appointment completed or no-show

### Queue System

- **Ticket called** → patient gets push + SMS instantly
- Turn approaching (2-3 people ahead) → push notification
- Queue session opened/closed → all waiting patients notified
- Position updates in real-time

### Prescriptions

- New prescription issued → patient notified
- Prescription dispensed → patient notified
- **Expiry warnings** — 7 days before expiration → patient & doctor notified via push + email
- Prescription expired

### Chat

- New message received → push notification to participants
- Message pinned

### Clinic Management

- Doctor join request received → doctor notified
- Join request approved/rejected → clinic owner notified

### Medical Documents

- Document shared with patient → push + email notification
- Permission granted or revoked

### Doctor Leave

- Leave approved/rejected → doctor notified
- Leave created → **affected patients notified** (their appointments may need rescheduling)

### Video Consultation

- Consultation starting now → push notification
- 15-minute reminder → push + SMS

### Stock Alerts

- Medication stock running low → clinic owner notified via email

### Security

- Login from a new device → push alert
- Password changed → email confirmation

---

## User Control & Preferences

Users have full control over their notifications:

- **Per-category toggles** — turn off notifications for specific types (e.g., disable queue position updates but keep ticket-called alerts)
- **Per-channel control** — choose which channels to receive on (e.g., push only, no email)
- **Quiet hours / Do Not Disturb** — set hours when push and SMS are silenced (default: 10 PM – 7 AM Algeria time). In-app notifications still accumulate silently
- **SMS is opt-in only** — users explicitly enable SMS notifications (since it costs per message)

---

## Multi-Language Support

All notifications are available in **Arabic**, **French**, and **English** — based on each user's language preference in their profile.

---

## Multi-Device Support

Users can register multiple devices (phone, tablet, web browser). Push notifications are delivered to **all active devices** simultaneously. Old/invalid tokens are automatically cleaned up.

---

## Technical Highlights

- **Real-time delivery** — notifications appear instantly via WebSocket (same tech as our queue and appointment live updates)
- **Reliable delivery** — notifications go through a persistent job queue with automatic retry (3 attempts) if delivery fails
- **Smart deduplication** — prevents duplicate notifications for the same event within a 5-minute window
- **Non-blocking** — notification processing doesn't slow down API responses; everything is queued and processed in the background
- **No new infrastructure needed** — built on our existing PostgreSQL, Redis, and BullMQ stack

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
| Register device (FCM token)     | `POST /notifications/devices`       |
| Remove device                   | `DELETE /notifications/devices/:id` |
| Real-time stream (WebSocket)    | `ws://host/notifications`           |
| Real-time stream (SSE fallback) | `GET /notifications/sse`            |
