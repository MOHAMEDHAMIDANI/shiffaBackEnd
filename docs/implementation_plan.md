# WebSocket Queue Updates & In-App Notification Fixes

Fix the queue page to update automatically via WebSocket (no manual "Actualiser" needed), and fix in-app notifications to work reliably across the entire app.

## Proposed Changes

### Queue Real-Time Updates

#### [MODIFY] [UserClinicStore.ts](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/stores/UserClinicStore.ts)

**Problem:** [setupQueueSocket()](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/stores/UserClinicStore.ts#482-545) has `if (this.sockets[branchId]) return` which means once a socket is created for a branch, it never updates the `ticketId` query parameter. If a user gets a new ticket, the socket stays joined to the old ticket room.

**Fix:**
- When `ticketId` changes, disconnect the existing socket and reconnect with the new `ticketId`
- Add a `forceReconnect` flag: if the current socket exists but `ticketId` differs from what was previously passed, tear down and reconnect
- Store the connected `ticketId` alongside the socket reference for comparison

---

#### [MODIFY] [queue.vue](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/pages/User/clinic/%5BclinicId%5D/queue.vue)

**Problem:** No socket cleanup on unmount. Manual "Actualiser" button is the only way to refresh.

**Fix:**
- Add `onUnmounted()` to call `store.disconnectQueueSocket(clinicId)` when the queue page is left
- Keep the "Actualiser" button but add a subtle "Live" indicator showing the WebSocket connection is active  
- Add a visual micro-animation when data updates from WebSocket (e.g., a brief highlight on changed values)

---

### In-App Notifications

#### [NEW] [useNotificationSocket.ts](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/composables/useNotificationSocket.ts)

**Problem:** The notification socket lives inside [notification.vue](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/components/notification.vue) component. It connects/disconnects every time the user opens/closes the panel, or navigates between layouts that mount/unmount the component. This causes:
- Missed notifications during transitions
- Multiple duplicate connections
- `notification:count` event from the gateway is never listened to

**Fix:** Create a composable `useNotificationSocket()` that:
- Maintains a single global socket connection (singleton pattern via a module-level variable)
- Connects once when the user is authenticated
- Listens for `notification:new` → adds to store + shows toast
- Listens for `notification:count` → updates `unreadCount` in store
- Auto-reconnects on disconnect
- Provides [connect()](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/components/notification.vue#20-59) / [disconnect()](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/stores/UserClinicStore.ts#546-552) methods

---

#### [MODIFY] [notification.vue](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/components/notification.vue)

**Fix:** Remove all socket.io logic from the component. Instead, call the global `useNotificationSocket()` composable. The component becomes purely a UI panel that reads from the store.

---

#### [MODIFY] [app.vue](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/app.vue)

**Fix:** Initialize the global notification socket in [app.vue](file:///c:/Users/chemso/Desktop/shiffa/shiffaFront/app/app.vue) once the auth state is verified. This ensures the notification socket is always connected regardless of which layout is active.

## Verification Plan

### Manual Verification

1. **Queue WebSocket test:**
   - Open `http://localhost:3001/User/clinic/{clinicId}/queue` with an active ticket
   - From the doctor/clinic dashboard, call the next ticket or change the current ticket's status
   - Verify that the queue page updates **automatically** without clicking "Actualiser"
   - Navigate away and back — verify socket reconnects

2. **Notification test:**
   - Open any page in the app while logged in
   - From another tab or the backend, trigger a test notification via `POST /notifications/test`
   - Verify the toast notification appears
   - Verify the unread count badge updates in the navbar
   - Navigate between different sections (User, Clinic, etc.) — verify notifications continue to arrive
