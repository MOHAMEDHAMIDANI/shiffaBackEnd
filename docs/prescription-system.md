# 📋 Shiffa — Prescription System Documentation

> **Version:** 1.0 — February 2026
> **Target Market:** Algerian Private Clinics
> **Approach:** Digital workflow + printed paper prescription (doctor stamps & signs manually)

---

## 🎯 What This System Does

The prescription module digitizes the **entire prescription lifecycle** for Algerian private clinics — from the moment a doctor writes a prescription to when the pharmacist dispenses it. The system generates **professional printed "Ordonnances"** that match the standard Algerian format, while keeping a full digital record for the clinic.

**Key principle:** The doctor types the prescription digitally, the system prints a beautiful PDF, and the doctor **stamps + signs it by hand**. This avoids all e-signature legal complications while giving the clinic 90% of digital benefits.

---

## 🏗️ System Components

### 1. Prescription Management (Core)
### 2. Medication Catalog (Algerian Drug Database)
### 3. Prescription Templates (Quick Prescribe)
### 4. PDF Generation (Algerian "Ordonnance" Format)
### 5. Legal Guards (Algerian Law Compliance)
### 6. Stock Integration (Automatic Inventory Sync)

---

## 📡 All Available Endpoints

### 1️⃣ CREATE PRESCRIPTIONS

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `POST /prescription` | Doctor | Creates a new prescription with medications |
| `POST /prescription/:id/clone` | Doctor | Duplicates an existing prescription (for ALD chronic renewals) |

#### How Creation Works:
1. Doctor selects a patient
2. Doctor adds medications (manually or from auto-complete)
3. System runs **legal safety checks** automatically
4. Prescription is saved with a unique number (`RX-20260209-A3F2B1`)
5. Stock reservation event fires → inventory is updated
6. Doctor can print, stamp, and sign

#### Example — Create Prescription:
```json
POST /prescription
{
  "patientId": "uuid-of-patient",
  "doctorId": "uuid-of-doctor",
  "clinicId": "uuid-of-clinic",
  "prescriptionType": "SIMPLE",
  "isALD": false,
  "diagnosis": "Angine bactérienne",
  "isRenewable": false,
  "validityPeriodDays": 30,
  "items": [
    {
      "medicationName": "AUGMENTIN COMP. 1G",
      "dosage": "1G",
      "posology": "01 Cp 2 fois par jour pendant 7 jours",
      "route": "Orale",
      "quantity": 1,
      "unit": "BOITES",
      "durationDays": 7,
      "sequenceNumber": 1
    },
    {
      "medicationName": "DOLIPRANE COMP. 1G",
      "dosage": "1G",
      "posology": "01 Cp 3 fois par jour si douleur",
      "route": "Orale",
      "quantity": 1,
      "unit": "BOITES",
      "durationDays": 7,
      "sequenceNumber": 2
    }
  ]
}
```

#### Clone (ALD Renewal):
When a diabetic or hypertensive patient comes back every 3 months, the doctor doesn't retype everything. They hit **Clone** and get a fresh prescription with today's date and all the same medications.

```
POST /prescription/{original-prescription-id}/clone
→ Returns a new prescription with new ID, new date, same medications
```

---

### 2️⃣ READ / QUERY PRESCRIPTIONS

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `GET /prescription/patient/:patientId` | Doctor, Pharmacist | All prescriptions for a patient |
| `GET /prescription/doctor/:doctorId` | Doctor | All prescriptions written by a doctor |
| `GET /prescription/clinic/:clinicId` | Admin, Doctor | All prescriptions for a clinic |
| `GET /prescription/appointment/:appointmentId` | Doctor | Prescription linked to a specific visit |
| `GET /prescription/:id/history` | Doctor, Admin | Full audit trail of changes |

#### Filters Available:
- **By status:** `?status=ACTIVE` or `FILLED`, `CANCELLED`, `EXPIRED`
- **By date range:** `?startDate=2026-01-01&endDate=2026-02-28`
- **Pagination:** `?page=1&limit=20`

---

### 3️⃣ UPDATE & MANAGE

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `PATCH /prescription/:id` | Doctor | Edit diagnosis, notes, add/remove medications |
| `PATCH /prescription/:id/print` | Doctor, Admin | Mark as printed (tracks print date) |
| `PATCH /prescription/:id/dispense` | Pharmacist | Mark as dispensed (deducts stock automatically) |
| `PATCH /prescription/:id/refill` | Doctor, Pharmacist | Process a refill for renewable prescriptions |
| `PATCH /prescription/:id/cancel` | Doctor | Cancel with a reason |

#### Prescription Lifecycle:
```
CREATED → PRINTED → DISPENSED → (REFILLED if renewable)
                                → EXPIRED (auto, daily check)
    ↓
CANCELLED (with reason)
```

---

### 4️⃣ PDF DOWNLOAD

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `GET /prescription/:id/pdf` | Doctor, Pharmacist | Downloads the printed "Ordonnance" PDF |

#### What The PDF Looks Like:

**Regular prescription:**
```
╔══════════════════════════════════════════════════════╗
║  [Clinic Logo]     CABINET MÉDICAL BENALI            ║
║  Dr. Ahmed Benali — Médecine Générale               ║
║  N° Ordre: 12345                                      ║
║  12 Rue Didouche Mourad, Alger                       ║
╠══════════════════════════════════════════════════════╣
║  Patient: Karim Meziane        Date: 09/02/2026      ║
║  Âge: 34 ans                   N° CNAS: 1234567890   ║
╠══════════════════════════════════════════════════════╣
║                                                        ║
║              ℞  ORDONNANCE MÉDICALE                   ║
║                                                        ║
║  1. AUGMENTIN COMP. 1G                                ║
║     01 Cp 2 fois/jour pendant 7 jours                ║
║                               Qté: 01 BOITES         ║
║                                                        ║
║  2. DOLIPRANE COMP. 1G                                ║
║     01 Cp 3 fois/jour si douleur                     ║
║                               Qté: 01 BOITES         ║
║                                                        ║
╠══════════════════════════════════════════════════════╣
║  Arrêté la présente ordonnance à 02 médicaments      ║
║  ☐ Non renouvelable    Validité: 30 jours            ║
║                                                        ║
║  [QR Code]              ┌──────────────────┐         ║
║  RX-20260209-A3F2B1     │                  │         ║
║                         │  Cachet et       │         ║
║                         │  Signature       │         ║
║                         │  du Médecin      │         ║
║                         │                  │         ║
║                         └──────────────────┘         ║
╚══════════════════════════════════════════════════════╝
```

**For psychotropic medications (Lyrica, Xanax, etc.):**
- Title changes to: **"ORDONNANCE DE MÉDICAMENTS PSYCHOTROPES"**
- Maximum 90 days enforced by system

---

### 5️⃣ MEDICATION CATALOG (Auto-Complete)

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `GET /medication-catalog/search?q=doli&limit=10` | Doctor | Auto-complete search as doctor types |
| `GET /medication-catalog/therapeutic-class/:class` | Doctor | Browse by category |
| `GET /medication-catalog/:id` | Anyone | Full medication details |
| `POST /medication-catalog` | Admin | Add new medication |
| `PATCH /medication-catalog/:id` | Admin | Update medication info |

#### What's In Each Medication:

| Field | Example | Purpose |
|-------|---------|---------|
| `name` | DOLIPRANE COMP. 1G | Commercial name |
| `nameAr` | دوليبران أقراص 1غ | Arabic name |
| `dciName` | Paracétamol | Generic international name (DCI) |
| `nomenclatureCode` | ALG-MED-001 | Algerian drug code |
| `ppaPrice` | 250.00 | Government-set price in DZD |
| `reimbursementRate` | 80 | CNAS reimbursement % |
| `isPsychotropic` | false | Triggers legal guards if true |
| `minAge` | 15 | Minimum patient age |
| `isContraindicatedPregnancy` | false | Pregnancy warning |
| `isLocallyManufactured` | false | Made in Algeria (SAIDAL, etc.) |

#### 23 Medications Pre-Loaded:
- **Pain:** Doliprane 1G, Doliprane Sirop
- **Antibiotics:** Augmentin 1G, Amoxicilline 500mg, Ciprofloxacine 500mg
- **Gastro:** Inexium 20mg, Maalox
- **Cardio:** Amlodipine 5mg, Losartan 50mg, Tahor 20mg
- **Diabetes:** Metformine 850mg, Glimepiride 2mg
- **Thyroid:** Levothyrox 25µg
- **Vitamins:** Vitamine D3, Vitamine C, Fercefol
- **Respiratory:** Ventoline 100µg
- **Allergy:** Zyrtec 10mg
- **Anti-inflammatory:** Voltarène 75mg
- **🔴 Psychotropics:** Lyrica 75mg, Xanax 0.25mg
- **Cardiac:** Aspégic 100mg

---

### 6️⃣ PRESCRIPTION TEMPLATES (Quick Prescribe)

| Endpoint | Who Can Use | What It Does |
|----------|-------------|--------------|
| `GET /prescription-template` | Doctor | List all templates |
| `GET /prescription-template/search?q=diabète` | Doctor | Search templates |
| `GET /prescription-template/specialty/:specialty` | Doctor | Templates by specialty |
| `GET /prescription-template/doctor/:doctorId` | Doctor | Doctor's personal templates |
| `POST /prescription-template` | Doctor, Admin | Create new template |
| `PATCH /prescription-template/:id` | Doctor, Admin | Update template |
| `DELETE /prescription-template/:id` | Doctor, Admin | Delete template |

#### 11 Templates Pre-Loaded:

| Specialty | Template | ALD? |
|-----------|----------|------|
| 🟢 Gastro | RGO Standard (Inexium + Maalox) | No |
| 🟢 Gastro | Bilan hépatique | No |
| 🔴 Cardio | HTA Initial (Amlodipine + Losartan) | Yes |
| 🔴 Cardio | Dyslipidémie (Tahor) | Yes |
| 🔴 Endocrino | Diabète Type 2 (Metformine + Glimepiride) | Yes |
| 🔴 Endocrino | Hypothyroïdie (Levothyrox + Vit D3) | Yes |
| 🟢 Générale | Infection ORL (Augmentin + Doliprane) | No |
| 🟢 Générale | Carence Vitamines (D3 + C + Fer) | No |
| 🔴 Pneumo | Asthme fond (Ventoline + Zyrtec) | Yes |
| 🟡 Neuro | Douleur neuropathique (Lyrica) | No |
| 🟡 Psychiatrie | Anxiété court (Xanax) | No |

**ALD = Affection de Longue Durée** (chronic disease → 100% CNAS reimbursement)

#### How Templates Work:
1. Doctor opens "New Prescription"
2. Clicks "From Template"
3. Selects "Diabète Type 2 - Initial"
4. System pre-fills: Metformine 850mg + Glimepiride 2mg with correct posology
5. Doctor adjusts if needed, then saves
6. Prints → stamps → signs → done in **30 seconds**

---

## 🛡️ Legal Safety Guards (Automatic)

Every time a prescription is created, the system automatically checks:

| Rule | What Happens | Legal Reference |
|------|--------------|-----------------|
| **Psychotropic > 90 days** | ❌ **BLOCKED** — Cannot create | Algerian Decree 19-379 |
| **Patient too young** | ⚠️ Warning added to prescription notes | Safety check |
| **Pregnancy risk** | ⚠️ Warning added to prescription notes | Safety check |

**Example:** If a doctor tries to prescribe Xanax for 120 days:
```
400 Bad Request
"Médicament psychotrope XANAX COMP. 0.25MG limité à 90 jours max
(Décret 19-379). Durée demandée: 120 jours"
```

---

## 📦 Stock Integration

| Event | What Happens Automatically |
|-------|---------------------------|
| Prescription created | Stock levels checked, warnings if low |
| Prescription dispensed | Stock quantities **deducted** from inventory |
| Stock runs out | Warning logged for clinic admin |

---

## 🔐 Access Control (Who Can Do What)

| Action | Doctor | Pharmacist | Admin | Patient |
|--------|--------|------------|-------|---------|
| Create prescription | ✅ | ❌ | ❌ | ❌ |
| Read prescriptions | ✅ | ✅ | ✅ | Own only |
| Update prescription | ✅ | ❌ | ❌ | ❌ |
| Print prescription | ✅ | ✅ | ✅ | ❌ |
| Dispense prescription | ❌ | ✅ | ❌ | ❌ |
| Cancel prescription | ✅ | ❌ | ✅ | ❌ |
| Clone prescription | ✅ | ❌ | ❌ | ❌ |
| Download PDF | ✅ | ✅ | ✅ | ❌ |
| Manage templates | ✅ | ❌ | ✅ | ❌ |
| Manage medication catalog | ❌ | ❌ | ✅ | ❌ |

---

## 📊 Prescription Types

| Type | French | When Used |
|------|--------|-----------|
| `SIMPLE` | Ordonnance Simple | Regular prescriptions (antibiotics, pain, etc.) |
| `BIZONE` | Ordonnance Bizone | Chronic diseases with 100% CNAS coverage (ALD) |
| `SECURISEE` | Ordonnance Sécurisée | Psychotropic/narcotic medications |
| `HOSPITALIZATION` | Ordonnance Hospitalière | Hospital-only medications |

---

## 🔄 Prescription Statuses

```
ACTIVE ──────→ FILLED (fully dispensed)
  │               │
  │               ↓
  │          REFILLED (renewable prescriptions)
  │
  ├──────→ PARTIALLY_FILLED (some items dispensed)
  │
  ├──────→ CANCELLED (by doctor, with reason)
  │
  └──────→ EXPIRED (automatic daily check at midnight)
```

---

## 🧪 Testing

A complete **Postman collection with 39 requests** is available at:
```
postman/Shiffa — Prescription System Tests.postman_collection.json
```

Before testing, run the seed script:
```bash
npx ts-node -r tsconfig-paths/register scripts/seed-prescription-test.ts
```

This creates test users (doctor, patient, pharmacist), a clinic, stock entries, and all 23 medications + 11 templates.

---

## 🚀 What's NOT Built Yet (Future Roadmap)

| Feature | Priority | Description |
|---------|----------|-------------|
| Drug-drug interaction checking | High | Warn if two medications conflict |
| CNAS electronic billing | Medium | Direct billing to social security |
| SMS/WhatsApp notifications | Medium | "Your prescription is ready" |
| Analytics dashboard | Medium | Most prescribed meds, trends, costs |
| Offline mode | Low | Work without internet |
| Pharmacy network | Low | Connect with external pharmacies |
| Frontend UI | **Needed** | All endpoints are backend-only for now |

---

## 📁 File Structure

```
src/prescription/
├── controllers/
│   └── prescription.controller.ts          # 12 endpoints
├── services/
│   ├── prescription.service.ts             # Core logic + legal guards
│   └── prescription-pdf.service.ts         # Algerian PDF generation
├── repositories/
│   └── prescription.repository.ts          # Custom queries
├── entities/
│   ├── prescription.entity.ts              # Main prescription
│   ├── prescription-item.entity.ts         # Line items
│   └── prescription-history.entity.ts      # Audit trail
├── dto/
│   ├── create-prescription.dto.ts
│   ├── update-prescription.dto.ts
│   └── create-prescription-item.dto.ts
├── listeners/
│   └── stock-reservation.listener.ts       # Auto stock deduction
├── events/
│   └── prescription-created.event.ts
└── prescription.module.ts

src/prescription_template/
├── controllers/
│   └── prescription-template.controller.ts # 7 endpoints
├── services/
│   └── prescription-template.service.ts
├── entities/
│   ├── prescription-template.entity.ts
│   └── prescription-template-item.entity.ts
└── dto/
    ├── create-prescription-template.dto.ts
    └── update-prescription-template.dto.ts

src/medication_catalog/
├── controllers/
│   └── medication-catalog.controller.ts    # 5 endpoints
├── services/
│   └── medication-catalog.service.ts
├── entities/
│   └── medication-catalog.entity.ts
└── dto/
    └── create-medication-catalog.dto.ts

scripts/
├── seed-algerian-medications.ts            # 23 medications + 11 templates
└── seed-prescription-test.ts               # Full test data
```