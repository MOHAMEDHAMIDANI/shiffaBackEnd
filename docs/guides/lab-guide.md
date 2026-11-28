# Shiffa Laboratory (LIS) — step-by-step guide

This guide shows how to set up a medical laboratory on Shiffa and walk through every flow once: request, tubes and labels, results, biologist signature, critical values, billing, quality control, analyzers and the patient's side. Follow it in order the first time: each scenario lists what you do and what you should see. The same steps make a good live demo for a buyer.

Screen names below are the English labels of the interface (the French and Arabic interfaces have the same menus in the same order).

---

## 1. Accounts you need

| Who | What it is | How to get it |
|---|---|---|
| Lab owner | Owns the lab, sets it up, sees billing and analytics | Sign up as a laboratory (or a clinic / hospital owner adds a lab department) |
| Biologist | A **doctor account** linked to the lab; the only one who validates biologically and **signs** reports | Biologists page: invite a doctor, or "Add myself" if the owner is a doctor |
| Lab technician | Staff: receives requests, collects tubes, enters results, validates technically | Staff Management: invite with role Lab technician |
| Prescribing doctor | A doctor at a clinic on Shiffa | Any clinic doctor account |
| Patient | A patient account (phone number) | Sign up on Shiffa, or registered by the lab |

A doctor can work in several places with **one account** (e.g. doctor at his clinic and biologist at his lab). At login he chooses the workspace ("Biologist" for the lab); the top-bar switcher changes it at any time.

---

## 2. Setting up the lab (once)

1. **Catalog**: "Enable everything" (or "Add tests") from the shared catalog of tests and panels (CBC, glucose, lipid panel…), then set **your prices**.
   - "Create a test" adds a test that the shared catalog does not have (your code, unit, reference ranges, price).
   - "Reference ranges" on any test sets **your own** ranges (your analyzer, your method); they replace the shared ones for your lab only.
   - Reference ranges and critical limits shipped with Shiffa must be reviewed by your biologist.
2. **Biologists**: link the doctor(s) who sign.
3. **Staff Management**: invite technicians and reception (chat is included for everyone).
4. **Billing › Conventions**: CNAS, CASNOS, companies… with the share covered (%) and an optional cap per request. **Price list** for extra lines in manual invoices.
5. **Lab setup**:
   - **Home sampling**: turn on if you go to patients' homes; patients can then request it.
   - **Analyzers** (optional): see section 4.
6. **Closures**: closed days.

---

## 3. Test scenarios

### A. Walk-in patient
1. **Lab orders** › "New walk-in": name, phone, date of birth, **sex (required: reference ranges depend on it)**, priority, prescriber (if paper prescription), tests from your catalog.
   - From **Patient Management**, open an existing patient › Tests & requests › "New lab request": same window, the patient is already filled in.
2. Expected: the request is created, tubes are grouped automatically by tube type (EDTA, dry tube, citrate…), with the total price.

### B. Request from a Shiffa doctor (electronic)
1. As the prescribing doctor, in the patient's file › Prescriptions & requests › **Lab**: search the shared catalog (codes and names), send to your partner lab.
2. As the lab: **Lab orders** shows it; open it and **Receive**: the tests are matched to your catalog by code.
3. Expected: the doctor sees "Taken by the laboratory"; from then on the lab manages the tests (the doctor can no longer edit them).

### C. Paper request (patient goes anywhere)
1. As the doctor, send the lab request **on paper** and print it.
   - Expected: the printed order has **two QR codes**: "Vérifiable en ligne" (authenticity, when signed) and "Déposer le résultat" (result deposit portal).
2. Patient side: the patient's portal shows **"Where to do your tests?"**: nearby labs on Shiffa that do **all** the prescribed tests, with the total price (and labs doing part of them). One click sends the request to the chosen lab; it appears in that lab's **Lab orders**.
3. A Shiffa lab can also find a paper request by its number (Lab orders › Find a request) and take it over.
4. A lab **not on Shiffa** scans "Déposer le résultat", enters its name and phone, receives an SMS code, uploads the result (PDF/photos).
   - Expected: the doctor and the patient receive it, labelled "external result, not verified".

### D. Tubes and labels
1. **Specimens**: print the labels (barcode per tube), stick them, mark each tube **collected**.
2. A bad tube (haemolysed, clotted…): **Reject** with a reason; a new tube is needed.

### E. Results
1. **Worklist**: tests to run, by section (haematology, biochemistry…).
2. **Lab results**: enter the values. Shiffa flags low / high / critical values with the reference range for the patient's age and sex, computes calculated tests (eGFR from creatinine, LDL…) and compares with the patient's previous value.
   - If the patient's sex is unknown, a banner lets you set it once; the flags are recomputed.
3. **Technical validation** (technician). A critical value immediately alerts the prescribing doctor, who must acknowledge it; without acknowledgement it is escalated.
4. **Reports**: the biologist checks and **signs** (whole request or a partial report).
5. Expected: the patient and the doctor are notified; the PDF report shows previous values and a QR code that anyone can verify online. A correction after signature creates a new signed version.

### F. Billing
1. In the request: the cashier panel shows the lines, the convention share and the patient share; **Collect** (any amount, partial payment allowed) or **Pay later**.
2. **Billing**: today's cash by method, unpaid list, **New invoice** (manual invoice like in the clinic), **View** opens the invoice (print / download), monthly **statement** per convention.

### G. Quality control
1. **Quality control**: add your control materials (test, level, lot, target mean and SD), record each run.
2. Expected: Levey-Jennings chart with Westgard rules; a **rejected** control blocks the technical validation of that test until a good run is recorded.

### H. Home sampling
1. Patient: on your lab's page (My clinics › your lab) › "Home sampling": address, preferred day and time of day.
2. Lab: **Home sampling** lists the requests; confirm a time, mark done, or cancel with a reason (the patient is told).

### I. Patient side
- **Lab results**: requests, signed reports (PDF), trend chart per test with the reference band.
- **My clinics › your lab**: requests and results done at your lab, home sampling.
- Family: a parent follows a child's results from the avatar chip in the top bar.

---

## 4. Analyzers (optional)

1. **Lab setup**: download the **Shiffa Gateway** installer on the lab PC that is on the same network as the analyzers, then "Connect this computer" (one click).
2. **Add analyzer**: name and protocol (ASTM or HL7). A listening port is assigned (5001, 5002…).
3. On the analyzer, in its LIS / Host settings: the IP address of the gateway PC, the port shown in Shiffa, automatic result sending on.
4. Map the analyzer's test codes (HGB, GLU…) to Shiffa tests (with a factor if units differ).
5. Run a tube labelled by Shiffa. Expected: the result appears in **Lab results**, entered but not validated; a technician validates it as usual.

The gateway fetches the analyzer list from Shiffa every 5 minutes; there is no file to edit.

### One gateway for a whole site

A facility and its departments share **one gateway PC**: a gateway connected to the clinic (or to
its radiology unit) also serves the analyzers of its lab department, and the other way round.
It knows what is what without any setting:

- **Lab results** arrive on the analyzer's own port. The port tells which analyzer (and so which lab)
  sent them, and the tube barcode tells which request.
- **Images** (DICOM) carry the exam's accession number, which tells which request (and so which
  imaging unit) they belong to.

Ports are numbered across the whole facility, so two analyzers never share one.

### Test on site without the machine

1. Open the gateway status page on the PC: `http://127.0.0.1:47820`. It must say **Connected**.
2. In **Lab > Configuration**, check the analyzer is listed with its port, and map at least one code
   (for example `GLU` to Glycémie).
3. Create a request with that test, receive it, and note the tube barcode (**Lab > Specimens**).
4. On the gateway PC, in the gateway folder:
   `npm run simulate:lab -- 5001 <barcode> astm GLU=0.95`
   (or `hl7` for an HL7 analyzer; add `--host <ip>` to send from another PC on the network).
5. Expected: "Sent", the message shows on the status page, and the value appears in **Lab results**
   as entered (not validated).
6. Then do the same with the real analyzer: set the gateway PC's IP and the port in the analyzer's
   LIS / Host settings, and run a labelled tube.

---

## 5. Troubleshooting

| Problem | Cause and fix |
|---|---|
| "Patient sex unknown" banner | Set the sex on the banner (or in the patient's file); flags are recomputed. |
| The biologist cannot sign | He is not linked to the lab → Biologists page; then choose the "Biologist" workspace. |
| Validation blocked for a test | Its last quality control run was rejected → record a good run in Quality control. |
| A test is missing from the catalog | "Create a test" in Catalog. |
| Analyzer results do not arrive | Gateway PC off or not connected; wrong IP / port on the analyzer; test code not mapped; tube barcode not from Shiffa. |
| Patient sees no lab in "Where to do your tests?" | No lab within 20 km does all the tests, or the patient shared no location / address. |
