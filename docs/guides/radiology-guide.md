# Shiffa Radiology (RIS) — step-by-step guide

This guide shows how to set up an imaging center on Shiffa and walk through every flow once, from the doctor's request to the signed report, billing and the patient's side. Follow it in order the first time: each scenario lists what you do and what you should see. The same steps make a good live demo for a buyer.

Screen names below are the English labels of the interface (the French and Arabic interfaces have the same menus in the same order).

---

## 1. Accounts you need

| Who | What it is | How to get it |
|---|---|---|
| Center owner | Owns the imaging center, sets it up, sees billing | Sign up as a radiology center (or an existing clinic owner adds a radiology department) |
| Radiologist | A **doctor account** linked to the center; reads and signs reports | Radiologists page: invite a doctor, or "Add myself" if the owner is a doctor |
| Technician / receptionist | Staff of the center | Staff Management: invite with role Radiology technician or Receptionist |
| Prescribing doctor | A doctor at a clinic on Shiffa | Any clinic doctor account |
| Patient | A patient account (phone number) | Sign up on Shiffa, or created by the reception |

A doctor can work in several places with **one account**: for example a doctor at his clinic and radiologist at his imaging center. When he logs in he chooses the workspace ("Radiologist" for the center, "Doctor" for the clinic); the top-bar switcher changes workspace at any time.

---

## 2. Setting up the center (once)

1. **Center setup › Exams**: add each exam you perform (name, modality such as CT / MRI / X-ray / Ultrasound, body region, duration in minutes, price, preparation text, "bookable online").
2. **Center setup › Hours**: for each modality, the days and hours it works and how many patients at the same time (number of machines).
   - Expected: a warning appears for any modality that has exams but no hours ("these exams cannot be booked") with a one-click "Add Sun–Thu 08:00–16:00".
   - An exam can only be booked on a day that has hours **for its modality**.
3. **Radiologists**: link the doctors who read and sign. "Add myself" works even if you are already a doctor at a clinic (same account, one more workplace).
4. **Staff Management**: invite technicians and reception. Chat is included for everyone (not a checkbox). If the center has a single site, no branch choice is asked.
5. **Billing › Conventions**: add CNAS, CASNOS, companies… with the share they cover (%) and an optional cap per exam.
6. **Billing › Price list**: optional prices for extra lines used in manual invoices.
7. **Settings › Imaging gateway**: download the Shiffa Gateway installer on the PC connected to the machines, then "Connect this computer" (one click, no code). It sends the worklist to the machines and brings the images back.
8. **Closures**: holidays and closed days; patients cannot book on those days.

---

## 3. Test scenarios

### A. Walk-in patient at the desk
1. **Reception** › "New appointment".
2. Step 1 – Patient: search by name or phone; if not found, "New patient" (last name, first name, phone, date of birth, sex) without leaving the window.
3. Step 2 – Exam and day. Step 3 – pick a time (morning / afternoon).
   - If no time appears, the window says why: closed that day, **no hours for this modality on that weekday** (with a "Set the hours" link), exam longer than the hours, day over, or fully booked.
4. Step 4 – Referring doctor (paper prescription) and indication, then **Book**.
5. Expected: the appointment is in the day list. On the day, **Check-in** gives a queue ticket and charges the patient (convention chosen at check-in, amount paid can be partial).

### B. Request from a Shiffa doctor (electronic)
1. As the prescribing doctor, in the patient's file › Prescriptions & requests › **Imaging**: pick the exam from the catalog (a card confirms the choice), choose your partner imaging center, send.
2. As the center: **Exam requests** shows it; schedule it or let the patient book online.
3. Expected: the doctor sees the request status change; the patient sees it in **My exams**.

### C. Paper request (patient goes anywhere)
1. As the doctor, send the imaging request **on paper** and print it.
   - Expected: the printed order has **two QR codes**: "Vérifiable en ligne" (authenticity, when signed) and "Déposer le résultat" (result deposit portal).
2. Patient side: right after, the patient's portal shows **"Where to do your exam?"**: nearby imaging centers on Shiffa that do this exam, with price and next free time. The patient can **book that time** or **send without a time**.
3. If the patient goes to a center **not on Shiffa**: that center scans "Déposer le résultat", enters its name and phone, receives an SMS code, uploads the report (PDF/photos).
   - Expected: the doctor and the patient receive it, labelled "external result, not verified". The doctor can mark it as read.
4. A Shiffa center can also find a paper request by its number (Exam requests › Find a request) and take it over.

### D. Performing and reporting
1. **Queue**: call the patient; **Worklist**: the exam goes to the machine (through the gateway).
2. **Reading room / Reports**: the radiologist writes the report (templates available), then **signs**.
3. Expected: the patient and the prescribing doctor are notified; the signed report has a QR code that anyone can verify online. A change after signature needs a new signed version.

### E. Billing
1. **Billing › Today**: payments of the day by method; **Unpaid**: open balances; collect any amount.
2. **New invoice**: a manual invoice like in the clinic (patient, free lines or price list, discount, payment).
3. **View invoice** opens the same invoice viewer as the clinic (print / download).
4. **Conventions › Statement**: monthly statement per convention (what CNAS owes you).
5. Expected: with a convention at 80%, an exam at 10 000 DA shows 8 000 DA covered and 2 000 DA for the patient (or less if a cap applies).

### F. Patient side
- **My exams**: upcoming exams, preparation instructions, booking or cancelling online; a paper request without a center shows "Choose a center".
- **Medical history** and the **Health booklet** keep the signed reports; family members (children, parents) are followed from the avatar chip in the top bar.

---

## 4. Test the gateway on site

1. Open the gateway status page on the PC: `http://127.0.0.1:47820`. It must say **Connected**, with
   Orthanc running.
2. Check in a patient for an exam, then note the **accession number** of the request.
3. On the gateway PC, in the gateway folder: `npm run simulate -- <accession number>`.
   A sample CT image is sent to the local Orthanc with that accession number.
4. Expected: the gateway uploads it, and the images open from the request (reading room / patient).
5. Then with the real machine: in its DICOM settings, the gateway PC's IP, port 4242 and the AE title
   shown in **Imaging > Gateway**; use **Test connection (echo)** from Shiffa.

The same gateway also serves the analyzers of a lab department of the same facility (see the lab
guide): images are matched by accession number, lab results by analyzer port and tube barcode.

## 5. Troubleshooting

| Problem | Cause and fix |
|---|---|
| "No free time this day" | The window gives the reason. Most often: no hours for that modality on that weekday → Center setup › Hours. |
| A doctor lands in the clinic portal instead of the center | He is not linked to the center yet → Radiologists page. Then choose "Radiologist" at login or in the top-bar switcher. |
| Gateway "offline" | The gateway PC is off or has no internet; open http://127.0.0.1:47820 on that PC to see its status. |
| Patient cannot book online | The exam is not "bookable online", or the day is closed / full. |
| Outside center cannot deposit | It scanned the wrong QR (use "Déposer le résultat"), the request was already done on Shiffa, or it is older than 90 days. |
