# Shiffa Frontend Testing Scenario for Render

This document is a practical manual QA guide for testing the Shiffa frontend after deployment on Render. It is written to make testing fast, repeatable, and easy to record.

Use it as a checklist during smoke testing, regression testing, or UAT.

## 1. Test Goal

Validate that the live frontend:

- [ ] Loads correctly on Render
- [ ] Connects to the backend API
- [ ] Handles authentication and role routing
- [ ] Supports the main patient, doctor, and clinic workflows
- [ ] Displays and saves real content correctly
- [ ] Protects restricted pages and data

## 2. Test Environment

| Item         | Value                      |
| ------------ | -------------------------- |
| Frontend URL | Your Render frontend URL   |
| Backend URL  | Your Render backend URL    |
| Browser      | Chrome, Edge, Firefox      |
| Device       | Desktop first, then mobile |
| Test type    | Manual frontend testing    |

## 3. Before You Start

Confirm these items before testing:

- [ ] The frontend is deployed successfully on Render.
- [ ] The backend API is reachable from the frontend.
- [ ] `NUXT_PUBLIC_API_BASE` points to the correct backend URL.
- [ ] Cookies are enabled in the browser.
- [ ] You have at least one test account for each role.

## 4. Recommended Test Accounts

Create or prepare these accounts before testing:

| Role         | Example Name     | Example Phone / Identifier | Notes                                              |
| ------------ | ---------------- | -------------------------- | -------------------------------------------------- |
| Patient      | Nadir Bensalem   | +213 555 000 111           | Use for patient signup, login, prescriptions       |
| Patient      | Sara Haddad      | +213 555 000 222           | Use for patient list and access control            |
| Doctor       | Dr. Sofia Benali | +213 555 100 001           | Use for queue, consultation, prescription          |
| Doctor       | Dr. Amir Khelif  | +213 555 100 002           | Use for role switching and doctor dashboard checks |
| Clinic Owner | Dr. Yacine Rahal | +213 555 200 001           | Use for clinic dashboard and patient management    |
| Clinic Staff | Ines Boudiaf     | +213 555 300 001           | Use for staff permissions and restricted flows     |

If you do not have all these accounts, create equivalent test users with the same role coverage.

## 5. Sample Content Library

Use this content consistently during testing so results are easy to recognize.

### Clinic data

- Clinic name: `Clinique El Amel`
- Branch name: `Hydra`
- Address: `12 Rue Didouche Mourad, Alger`
- Phone: `021 23 45 67`

### Patient data

- Patient 1: `Nadir Bensalem`
- Patient 2: `Sara Haddad`
- Patient 3: `Meriem Toumi`
- Date of birth: `1995-04-18`
- Emergency contact: `Khaled Haddad`
- Emergency phone: `+213 555 000 222`
- Blood type: `O+`

### Doctor data

- Doctor 1: `Dr. Sofia Benali`
- Specialization: `Cardiologie`
- Doctor 2: `Dr. Amir Khelif`
- Specialization: `Médecine générale`

### Queue and appointment content

- Queue reason: `Fièvre`
- Appointment reason: `Consultation de suivi`
- Other reasons: `Douleur abdominale`, `Toux persistante`, `Contrôle de routine`

### Prescription content

- Diagnosis: `Rhinopharyngite aiguë`
- Notes: `Repos, hydratation, contrôle dans 5 jours`
- Medication 1: `Paracétamol 500 mg`
- Medication 2: `Amoxicilline 1 g`
- Medication 3: `Ibuprofène 400 mg`

### Message content

- Chat message: `Bonjour, merci de confirmer votre rendez-vous de demain à 10h30.`
- Notification text: `Votre rendez-vous du 10 avril a été confirmé.`

## 6. Test Pass Criteria

A scenario is considered passed when:

- [ ] The page loads without a blank screen or fatal error.
- [ ] The expected UI elements appear.
- [ ] Form validation behaves correctly.
- [ ] Data is saved and still visible after refresh.
- [ ] The correct role sees the correct page.
- [ ] Unauthorized access is blocked.
- [ ] Toasts, modals, and PDFs open correctly when expected.

## 7. Quick Smoke Test Checklist

Use this first to verify the deployment is alive.

- [ ] Open the home page.
- [ ] Open the login page.
- [ ] Open the signup page.
- [ ] Log in as a patient.
- [ ] Log in as a doctor.
- [ ] Log in as a clinic owner.
- [ ] Open a protected page without login.
- [ ] Confirm redirect or access denial.
- [ ] Open prescriptions from the patient side.
- [ ] Open queue and patient management from the staff side.

## 8. Detailed Frontend Testing Scenarios

### Scenario 1: Public pages load correctly

| Step | Action             | Expected result                                 | Status            |
| ---- | ------------------ | ----------------------------------------------- | ----------------- |
| 1    | Open the home page | Landing page loads with branding and navigation | [ ] Pass [ ] Fail |
| 2    | Open `/login`      | Login form appears normally                     | [ ] Pass [ ] Fail |
| 3    | Open `/signup`     | Signup page appears normally                    | [ ] Pass [ ] Fail |
| 4    | Open `/OurClinics` | Public clinic listing page loads                | [ ] Pass [ ] Fail |
| 5    | Open `/joinUs`     | Clinic application page loads                   | [ ] Pass [ ] Fail |

Test notes:

- [ ] Check for blank screens, layout breakage, or console errors.
- [ ] Confirm images and background assets load.

### Scenario 2: Patient signup

| Field                           | Example value                 |
| ------------------------------- | ----------------------------- |
| Nom                             | Bensalem                      |
| Prénom                          | Nadir                         |
| Numéro d'identification patient | 12345678                      |
| Date de naissance               | 1995-04-18                    |
| Adresse                         | 12 Rue Didouche Mourad, Alger |
| Email                           | nadir.bensalem@example.com    |
| Téléphone                       | +213 555 000 111              |

Test steps:

- [ ] Open the signup page.
- [ ] Fill all fields with valid content.
- [ ] Submit the form.
- [ ] Confirm the account is created or the next verification step appears.
- [ ] Refresh the page and confirm the data was accepted.

Negative checks:

- [ ] Leave the name empty.
- [ ] Enter an invalid phone number.
- [ ] Use an invalid email format.
- [ ] Use a future or impossible date of birth.

Expected result:

- [ ] Validation messages appear clearly in French.
- [ ] Invalid data is blocked.
- [ ] Valid data continues the flow.

### Scenario 3: Login and OTP

| Field      | Example value    |
| ---------- | ---------------- |
| Last name  | Bensalem         |
| First name | Nadir            |
| Phone      | +213 555 000 111 |

Test steps:

- [ ] Open the login page.
- [ ] Enter valid credentials.
- [ ] Confirm the OTP modal appears if the account requires it.
- [ ] Test resend OTP.
- [ ] Test cancel OTP.
- [ ] Complete OTP verification.

Expected result:

- [ ] Login succeeds.
- [ ] The user is routed to the correct role dashboard.
- [ ] OTP retry and cancel behaviors work without breaking the session.

### Scenario 4: Role-based redirect

Test steps:

- [ ] Log in as a patient.
- [ ] Log in as a doctor.
- [ ] Log in as a clinic owner.
- [ ] Log out and try to open a private URL directly.

Expected result:

- [ ] Patient lands in `/User/`.
- [ ] Doctor lands in `/Doctor/`.
- [ ] Clinic owner lands in `/Clinic/`.
- [ ] Unauthorized role access is blocked.

### Scenario 5: Clinic owner dashboard

Test steps:

- [ ] Log in as the clinic owner.
- [ ] Open the owner dashboard.
- [ ] Verify clinic and branch context.
- [ ] Switch menus and confirm the layout remains stable.

Expected result:

- [ ] The selected clinic context is visible.
- [ ] Navigation works correctly.
- [ ] Owner-only pages are accessible.

Example content to verify:

- Clinic: `Clinique El Amel`
- Branch: `Hydra`
- Owner: `Dr. Yacine Rahal`

### Scenario 6: Clinic patient management

Use this page to validate the core administrative workflow.

Test steps:

- [ ] Open `Clinic > Patient Management`.
- [ ] Switch between `Patients avec compte` and `Patients sans compte`.
- [ ] Search by name.
- [ ] Search by phone.
- [ ] Filter by status.
- [ ] Create a new account patient.
- [ ] Create a new patient without account.
- [ ] Open a patient profile drawer.
- [ ] Start a chat from the patient row if available.

Expected result:

- [ ] Counts update correctly.
- [ ] Search and filters work.
- [ ] Newly created patients appear in the correct tab.
- [ ] Profile drawer opens with correct data.

Example data:

- With account: `Sara Haddad`, `+213 555 000 222`, `sara.haddad@example.com`
- Without account: `Meriem Toumi`, age `34`, blood type `O+`, emergency contact `Khaled Haddad`

### Scenario 7: Doctor patient management

Test steps:

- [ ] Open `Doctor > Patient Management`.
- [ ] Search patients by name.
- [ ] Open a patient profile.
- [ ] Start a chat from the patient row.
- [ ] Switch doctor context if the UI allows it.

Expected result:

- [ ] Doctor sees only allowed data.
- [ ] Actions are available only where permitted.

Example content:

- Doctor: `Dr. Sofia Benali`
- Patient: `Nadir Bensalem`

### Scenario 8: Queue management

Test steps:

- [ ] Open queue management from the clinic or doctor dashboard.
- [ ] Create or open a ticket.
- [ ] Move a ticket through its status stages.
- [ ] Open the consultation action if available.

Expected result:

- [ ] Queue numbers and statuses update immediately.
- [ ] The correct consultation button appears at the right time.

Example queue tickets:

- `Q-001` - `Fièvre`
- `Q-002` - `Douleur abdominale`
- `Q-003` - `Contrôle de routine`

### Scenario 9: Appointment management

Test steps:

- [ ] Open the appointment page.
- [ ] Create a new appointment.
- [ ] Confirm the appointment appears in the list.
- [ ] Open and verify appointment details.

Example appointment:

- Patient: `Nadir Bensalem`
- Doctor: `Dr. Sofia Benali`
- Date: `2026-04-10`
- Time: `10:30`
- Reason: `Consultation de suivi`

Expected result:

- [ ] The appointment is saved.
- [ ] It remains visible after refresh.
- [ ] The date and time display correctly.

### Scenario 10: Prescription creation and PDF

Test steps:

- [ ] Open a consultation from queue or appointment.
- [ ] Create a prescription draft.
- [ ] Add medication items.
- [ ] Save diagnosis and notes.
- [ ] Finalize the prescription.
- [ ] Open the PDF preview.

Expected result:

- [ ] Draft creation works.
- [ ] Medication items are added and removed correctly.
- [ ] Finalization changes the status.
- [ ] PDF opens in a new tab.

Example prescription:

- Diagnosis: `Rhinopharyngite aiguë`
- Notes: `Repos, hydratation, contrôle dans 5 jours`
- Medication 1: `Paracétamol 500 mg`
- Medication 2: `Amoxicilline 1 g`
- Medication 3: `Ibuprofène 400 mg`

### Scenario 11: Medication catalog

Test steps:

- [ ] Open the medication catalog.
- [ ] Search by commercial name.
- [ ] Search by DCI.
- [ ] Open a medication detail if available.
- [ ] Verify labels such as non-renewable or withdrawn.

Expected result:

- [ ] Search results are accurate.
- [ ] Catalog labels display correctly.
- [ ] Long medication names do not break the layout.

Example search terms:

- `Paracétamol`
- `Amoxicilline`
- `Ibuprofène`

### Scenario 12: Patient prescriptions view

Test steps:

- [ ] Log in as the patient.
- [ ] Open the clinic prescription page.
- [ ] Confirm finalized prescriptions appear.
- [ ] Open the PDF button.

Expected result:

- [ ] Only visible prescriptions are the ones the patient can access.
- [ ] The PDF opens correctly.
- [ ] Status badges are readable.

Example record to verify:

- Date: `8 avril 2026`
- Doctor: `Dr. Sofia Benali`
- Diagnosis: `Rhinopharyngite aiguë`

### Scenario 13: Medical records

Test steps:

- [ ] Open medical records from the doctor or clinic area.
- [ ] View the patient history.
- [ ] Add a note or record if the UI supports it.

Expected result:

- [ ] Records load correctly.
- [ ] Restricted records are not visible to unauthorized roles.

Example record:

- Title: `Consultation cardiologie`
- Note: `TA stable, ECG sans anomalie majeure`

### Scenario 14: Chat and notifications

Test steps:

- [ ] Open the chat page.
- [ ] Send a message to a patient.
- [ ] Open the notifications page.
- [ ] Trigger a notification by changing an appointment or sending a message.

Expected result:

- [ ] Messages appear instantly.
- [ ] Notifications update correctly.
- [ ] Unread state behaves normally.

Example message:

- `Bonjour, merci de confirmer votre rendez-vous de demain à 10h30.`

Example notification:

- `Votre rendez-vous du 10 avril a été confirmé.`

### Scenario 15: Settings and profile updates

Test steps:

- [ ] Open settings for each role.
- [ ] Update safe profile fields.
- [ ] Save changes.
- [ ] Refresh the page and confirm the changes persist.

Expected result:

- [ ] Settings save successfully.
- [ ] Updated values remain after refresh.

Example content:

- Clinic phone: `021 23 45 67`
- Contact email: `contact@clinique-amel.dz`

### Scenario 16: Access control and denial paths

Test steps:

- [ ] Open a doctor page as a patient.
- [ ] Open an owner page as a doctor.
- [ ] Open a protected page while logged out.
- [ ] Try a route that should not be available to your role.

Expected result:

- [ ] Access is denied cleanly.
- [ ] The user is redirected or shown a no-access page.
- [ ] No sensitive data leaks into the UI.

## 9. Suggested Test Order

Run the scenarios in this order for the fastest validation:

- [ ] Public pages
- [ ] Signup
- [ ] Login and role redirect
- [ ] Clinic owner dashboard
- [ ] Patient management
- [ ] Queue and appointment flow
- [ ] Prescription flow
- [ ] Patient prescription view
- [ ] Chat and notifications
- [ ] Access control checks

## 10. Bug Report Template

Use this format when a test fails:

| Field              | Value |
| ------------------ | ----- |
| Scenario           |       |
| Page URL           |       |
| Role used          |       |
| Browser            |       |
| Steps to reproduce |       |
| Expected result    |       |
| Actual result      |       |
| Screenshot / video |       |
| Console error      |       |
| Network error      |       |

## 11. Final Sign-Off Checklist

- [ ] Frontend opens on Render.
- [ ] Login works.
- [ ] Role routing works.
- [ ] Patient management works.
- [ ] Queue and appointment flows work.
- [ ] Prescription flow works.
- [ ] Patient prescription view works.
- [ ] Chat and notifications work.
- [ ] Access control works.
- [ ] No blocking UI errors remain.

## 12. Notes for Real Testing

- [ ] Test with hard refresh after login to confirm cookie session persistence.
- [ ] Test at least one mobile viewport to catch layout issues.
- [ ] Use the browser network tab to confirm failed requests and incorrect API base URLs.
- [ ] Keep one browser window for each role to avoid cookie confusion.
