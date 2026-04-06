# Postman Testing Guide - Auto Chat Creation

## Quick Start

### 1. Import the Collection
- Open Postman
- Click **Import** button (top left)
- Select `Shiffa — Auto Chat Creation Flow.postman_collection.json`
- Collection will appear in your Postman workspace

### 2. Set Environment Variables
Before running requests, configure these variables:

```
base_url = http://localhost:3000/api
```

(Other variables auto-populate during test execution)

### 3. Create Test Users (If Needed)
You'll need two users in your system:

**Clinic Owner:**
- Email: `clinic.owner@shiffa.com`
- Password: `SecurePassword123!`
- Type: CLINIC_OWNER

**Doctor:**
- Email: `doctor@shiffa.com`
- Password: `DoctorPass123!`
- Type: DOCTOR

---

## Test Flow (Step-by-Step)

### Phase 1️⃣: Authentication & Setup
```
📍 Clinic Owner Login
   └─ Saves: owner_token, owner_id, owner_email

📍 Doctor Login  
   └─ Saves: doctor_token, doctor_id, doctor_email
```
**What to check**: Both responses should have `status: 200` and return tokens

---

### Phase 2️⃣: Create Clinic & Branches (Auto-Creates Chats)
```
📍 Create Clinic with First Branch
   └─ Auto-creates: Clinic Staff Chat
   └─ Auto-creates: Branch Staff Chat
   └─ Saves: clinic_id, branch_id
   └─ Check logs for: "Clinic staff chat created"
                       "Branch staff chat created"

📍 Create Additional Branch
   └─ Auto-creates: Another Branch Staff Chat
   └─ Saves: branch_2_id
   └─ Check logs for: "Branch staff chat created"
```
**What to check**: Both responses should have `status: 200/201`

---

### Phase 3️⃣: Verify Auto-Created Chats
```
📍 Get Clinic Owner's Conversations
   └─ Should see: Clinic staff chat + Branch staff chats
   └─ Expected count: 2-3 conversations
   
📍 Get Doctor's Conversations  
   └─ Should be EMPTY (not added yet)
   └─ Expected count: 0 conversations
```
**What to check**: Clinic owner has chats, doctor does not (yet)

---

### Phase 4️⃣: Join Request Flow
```
📍 Send Join Request to Doctor
   └─ Clinic owner invites doctor to all branches
   └─ Saves: request_id
   
📍 Get Received Requests
   └─ Doctor retrieves pending requests
   └─ Should see the request from clinic owner
```
**What to check**: Status should be `PENDING`

---

### Phase 5️⃣: Doctor Approves (Auto-Adds to Chats) ⭐
```
📍 Approve Join Request
   └─ Doctor accepts the request
   └─ Auto-adds to: Clinic staff chat
   └─ Auto-adds to: All branch staff chats (2 branches)
   └─ Check logs for: "Doctor XXX added to clinic staff chat"
                      "Doctor XXX added to branch staff chat"
```
**What to check**: Status should be `APPROVED`

---

### Phase 6️⃣: Verify Doctor Auto-Added to Chats
```
📍 Get Doctor's Conversations After Approval
   └─ Should now see: Clinic staff chat + Branch staff chats
   └─ Expected count: 3 conversations
   └─ Compare with Phase 3️⃣ (was 0, now is 3)
```
**What to check**: Doctor conversation count increased from 0 to 3

---

## Expected Logs

When running the approval request, watch your application logs:

```
[ChatEventsListener] Creating clinic staff chat for clinic 1a2b3c... (attempt 1/3)
[ChatEventsListener] ✓ Clinic staff chat created for clinic 1a2b3c...

[ChatEventsListener] Creating branch staff chat for branch 4d5e6f... (attempt 1/3)
[ChatEventsListener] ✓ Branch staff chat created for branch 4d5e6f...

[ClinicJoinRequestService] Created association: Doctor abc -> Branch 4d5e6f
[ClinicJoinRequestService] ✓ Doctor abc added to clinic staff chat
[ClinicJoinRequestService] ✓ Doctor abc added to branch staff chat 4d5e6f
[ClinicJoinRequestService] ✓ Doctor abc added to branch staff chat 7g8h9i
```

---

## Troubleshooting

### ❌ Clinic Owner Login Fails
- Verify user exists in DB with role `CLINIC_OWNER`
- Check email and password are correct
- Ensure JWT secret is configured

### ❌ "Join request creation failed" 
- Verify doctor exists and has role `DOCTOR`
- Confirm doctor_email matches a registered user
- Check clinic_id and branch_id are valid

### ❌ Doctor's Conversations Still Empty After Approval
- Check application logs for errors
- Verify conversation service is working
- Confirm request status changed to `APPROVED`
- Wait a moment (event listeners are async)

### ❌ "Clinic staff chat not found" Error
- Chat should auto-create when clinic is created
- Check that Phase 2️⃣ completed successfully
- Verify chat_system module is loaded

---

## Performance Expectations

| Operation | Expected Time |
|-----------|---------------|
| Create clinic + branch | ~200ms |
| Send join request | ~100ms |
| Approve request (1 branch) | ~300ms |
| Approve request (5 branches) | ~400ms |

---

## Test Assertions (In Postman)

Each request includes **test scripts** that automatically verify:
- ✅ Response status code
- ✅ Required fields in response  
- ✅ Environment variables are saved correctly
- ✅ Conversation counts match expectations

Watch the **Test Results** tab (right side) after each request.

---

## Advanced Testing

### Test 1: Verify Retry Logic
1. Stop database/Redis temporarily during approval
2. Postman should show timeout or error
3. System should retry 3 times with 1-second delays
4. Restart database
5. Eventually chat creation should succeed

### Test 2: Multiple Branches (Parallel Execution)
1. Create clinic with first branch
2. Create 5 additional branches
3. Send join request for all 5 branches
4. Approve request
5. Doctor should be added to all 6 chats (1 clinic + 5 branches)
6. Execution should be ~250-400ms (parallel, not sequential)

### Test 3: Rejection Path
1. Follow Phase 4️⃣
2. Use the "Reject Join Request" (Phase 8️⃣)
3. Doctor should NOT be added to any chats
4. Request status should be `REJECTED`

---

## Response Structure Reference

### Clinic Creation Response
```json
{
  "id": "clinic-uuid",
  "name": "Central Medical Clinic",
  "branches": [
    {
      "id": "branch-uuid",
      "address": "123 Main Street"
    }
  ]
}
```

### Join Request Response
```json
{
  "id": "request-uuid",
  "status": "PENDING",
  "clinicId": "clinic-uuid",
  "branchIds": ["branch-uuid-1", "branch-uuid-2"],
  "doctorCode": "doctor@email.com",
  "proposedFee": 2500
}
```

### Conversation Response
```json
[
  {
    "id": "conversation-uuid",
    "type": "CLINIC_STAFF",
    "clinicId": "clinic-uuid",
    "name": "Clinic Staff Chat",
    "isGroup": true,
    "isPermanent": true,
    "participantCount": 3
  },
  {
    "id": "conversation-uuid",
    "type": "BRANCH_STAFF",
    "branchId": "branch-uuid",
    "name": "Branch Staff Chat",
    "isGroup": true,
    "isPermanent": true,
    "participantCount": 2
  }
]
```

---

## Tips for Success

✅ **Do This:**
- Run requests in order (top to bottom)
- Watch application logs while running tests
- Check variable values in Postman environment
- Review test results after each request

❌ **Don't Do This:**
- Skip login requests
- Change URLs without updating base_url
- Run approval twice (request already responded)
- Delete test users mid-test

---

## Next Steps

After confirming everything works:
1. Run automated tests (Unit + Integration)
2. Deploy to staging environment
3. Load test with multiple concurrent approvals
4. Monitor logs for any ERROR-level events

---

Happy Testing! 🚀
