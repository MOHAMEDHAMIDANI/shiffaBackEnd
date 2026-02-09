/**
 * Prescription System Test Seed
 *
 * Seeds EVERYTHING needed to test all prescription endpoints:
 * - Doctor user + Doctor entity
 * - Patient user + Patient entity
 * - Pharmacist user
 * - Clinic + Branch
 * - Clinic Owner
 * - Doctor-Branch Association
 * - Medication Catalog (6 meds including psychotropics)
 * - Clinic Stock for those meds
 * - Prescription Templates (2 templates with items)
 * - JWT tokens printed for immediate API testing
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/seed-prescription-test.ts
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';

import { UserEntity } from '../src/user/entity/user.entity';
import { DoctorEntity } from '../src/doctor/entity/doctor.entity';
import { PatientEntity } from '../src/patient/entity/patient.entity';
import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from '../src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from '../src/clinic_owner/entity/clinic_owner.entity';
import { DoctorBranchAssociationEntity } from '../src/doctor-branch-association/doctor_branch_associations.entity';
import { MedicationCatalogEntity } from '../src/medication_catalog/entity/medication_catalog.entity';
import { ClinicMedicationStockEntity } from '../src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { PrescriptionTemplateEntity } from '../src/prescription_template/entity/prescription_template.entity';
import { PrescriptionTemplateItemEntity } from '../src/prescription_template/entity/prescription_template_item.entity';

import {
  role_type,
  gender_type,
  blood_type,
  dosage_form,
  stock_status,
  prescription_type,
  medical_specialty,
} from '../src/common/enum/all.enum';

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const ds = app.get(DataSource);
  const jwt = app.get(JwtService);
  const config = app.get(ConfigService);

  const userRepo = ds.getRepository(UserEntity);
  const doctorRepo = ds.getRepository(DoctorEntity);
  const patientRepo = ds.getRepository(PatientEntity);
  const clinicRepo = ds.getRepository(ClinicEntity);
  const branchRepo = ds.getRepository(ClinicBranchEntity);
  const ownerRepo = ds.getRepository(ClinicOwnerEntity);
  const assocRepo = ds.getRepository(DoctorBranchAssociationEntity);
  const medRepo = ds.getRepository(MedicationCatalogEntity);
  const stockRepo = ds.getRepository(ClinicMedicationStockEntity);
  const templateRepo = ds.getRepository(PrescriptionTemplateEntity);
  const templateItemRepo = ds.getRepository(PrescriptionTemplateItemEntity);

  const hash = await bcrypt.hash('Test1234!', 10);

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🏥 PRESCRIPTION SYSTEM — TEST SEED');
  console.log('══════════════════════════════════════════════════\n');

  // ═══════════════════════════════════════════════════════════
  //  1. USERS
  // ═══════════════════════════════════════════════════════════

  // ── Doctor User ──
  let doctorUser = await userRepo.findOne({
    where: { email: 'dr.benali@shiffa.dz' },
  });
  if (!doctorUser) {
    doctorUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Karim',
        lastName: 'Benali',
        phoneNumber: '0555100200',
        email: 'dr.benali@shiffa.dz',
        password: hash,
        role: role_type.DOCTOR,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Doctor user created: dr.benali@shiffa.dz');
  } else {
    console.log('⏭  Doctor user exists');
  }

  // ── Patient User ──
  let patientUser = await userRepo.findOne({
    where: { email: 'patient.test@shiffa.dz' },
  });
  if (!patientUser) {
    patientUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Amina',
        lastName: 'Hadj',
        phoneNumber: '0555200300',
        email: 'patient.test@shiffa.dz',
        password: hash,
        role: role_type.PATIENT,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Patient user created: patient.test@shiffa.dz');
  } else {
    console.log('⏭  Patient user exists');
  }

  // ── Pharmacist User ──
  let pharmacistUser = await userRepo.findOne({
    where: { email: 'pharmacist@shiffa.dz' },
  });
  if (!pharmacistUser) {
    pharmacistUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Sofiane',
        lastName: 'Meziane',
        phoneNumber: '0555300400',
        email: 'pharmacist@shiffa.dz',
        password: hash,
        role: role_type.PHARMACIST,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Pharmacist user created');
  } else {
    console.log('⏭  Pharmacist user exists');
  }

  // ── Clinic Owner User ──
  let ownerUser = await userRepo.findOne({
    where: { email: 'clinic.owner@shiffa.dz' },
  });
  if (!ownerUser) {
    ownerUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Rachid',
        lastName: 'Bouzid',
        phoneNumber: '0555400500',
        email: 'clinic.owner@shiffa.dz',
        password: hash,
        role: role_type.CLINIC_OWNER,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Clinic owner user created');
  } else {
    console.log('⏭  Clinic owner user exists');
  }

  // ═══════════════════════════════════════════════════════════
  //  2. CLINIC OWNER + CLINIC + BRANCH
  // ═══════════════════════════════════════════════════════════

  let owner = await ownerRepo.findOne({ where: { userId: ownerUser.id } });
  if (!owner) {
    owner = await ownerRepo.save(
      ownerRepo.create({
        userId: ownerUser.id,
        isVerified: true,
        maxClinics: 3,
      }),
    );
    console.log('✅ Clinic owner entity created');
  }

  let clinic = await clinicRepo.findOne({
    where: { name: 'Cabinet Médical Benali' },
  });
  if (!clinic) {
    clinic = (await clinicRepo.save(
      clinicRepo.create({
        name: 'Cabinet Médical Benali',
        ownerId: owner.id,
        description: 'Cabinet de médecine générale — Alger Centre',
        isPhoneVerified: true,
        subdomain: 'cabinet-benali',
        isActive: true,
        maxBranches: 3,
      } as any),
    )) as any;
    console.log('✅ Clinic created: Cabinet Médical Benali');
  } else {
    console.log('⏭  Clinic exists');
  }

  let branch = await branchRepo.findOne({
    where: { address: '12 Rue Didouche Mourad, Alger 16000' } as any,
  });
  if (!branch) {
    branch = (await branchRepo.save(
      branchRepo.create({
        clinic: clinic,
        address: '12 Rue Didouche Mourad, Alger 16000',
        isMainBranch: true,
        isActive: true,
        latitude: 36.7538,
        longitude: 3.0588,
        phoneNumber: '023456789',
        email: 'contact@cabinet-benali.dz',
      } as any),
    )) as any;
    console.log('✅ Branch created: Alger Centre');
  } else {
    console.log('⏭  Branch exists');
  }

  // ═══════════════════════════════════════════════════════════
  //  3. DOCTOR + PATIENT ENTITIES
  // ═══════════════════════════════════════════════════════════

  let doctor = await doctorRepo.findOne({ where: { userId: doctorUser.id } });
  if (!doctor) {
    doctor = (await doctorRepo.save(
      doctorRepo.create({
        user: doctorUser,
        userId: doctorUser.id,
        specialization: 'Médecine Générale',
        isAvailable: true,
        primaryBranch: branch,
      } as any),
    )) as any;
    console.log('✅ Doctor entity created');
  } else {
    console.log('⏭  Doctor entity exists');
  }

  // Doctor-Branch association
  const existingAssoc = await assocRepo.findOne({
    where: { doctorId: doctor.id, branchId: branch.id },
  });
  if (!existingAssoc) {
    await assocRepo.save(
      assocRepo.create({
        doctorId: doctor.id,
        branchId: branch.id,
        associationType: 'PRIMARY',
        employmentType: 'FULL_TIME',
        isActive: true,
        consultationFee: 2000,
        appointmentDuration: 20,
        maxPatientsPerSlot: 1,
      }),
    );
    console.log('✅ Doctor-Branch association created');
  }

  let patient = await patientRepo.findOne({
    where: { userId: patientUser.id },
  });
  if (!patient) {
    patient = (await patientRepo.save(
      patientRepo.create({
        userId: patientUser.id,
        dateOfBirth: new Date('1990-05-15'),
        gender: gender_type.FEMALE,
        bloodType: blood_type.A_POSITIVE,
        height: 165,
        weight: 62,
        allergies: ['Pénicilline'],
        chronicConditions: ['Hypertension'],
        address: "45 Rue Larbi Ben M'Hidi, Alger",
        emergencyContactName: 'Youcef Hadj',
        emergencyContactPhone: '0555999888',
        emergencyContactRelation: 'Époux',
      } as any),
    )) as any;
    console.log('✅ Patient entity created (DOB: 1990-05-15, Female)');
  } else {
    console.log('⏭  Patient entity exists');
  }

  // ═══════════════════════════════════════════════════════════
  //  4. MEDICATIONS (6 key meds for testing)
  // ═══════════════════════════════════════════════════════════

  const medications = [
    {
      name: 'DOLIPRANE COMP. 1G',
      nameAr: 'دوليبران أقراص 1غ',
      genericName: 'Paracetamol',
      dciName: 'Paracétamol',
      dciNameAr: 'باراسيتامول',
      dosageForms: ['COMP'],
      primaryDosageForm: dosage_form.COMP,
      strengths: ['1G', '500MG'],
      primaryStrength: '1G',
      manufacturer: 'Sanofi Algérie',
      therapeuticClass: 'ANALGESIQUES_ANTIPYRETIQUES',
      atcCode: 'N02BE01',
      nomenclatureCode: 'ALG-PAR-001',
      ppaPrice: 178.46,
      isReimbursable: true,
      reimbursementRate: 80,
      isLocallyManufactured: false,
      isPsychotropic: false,
      minAge: null,
      isContraindicatedPregnancy: false,
      defaultRoute: 'Orale',
      defaultPosology: '01 Cp 3 fois par jour',
      defaultUnit: 'BOITES',
      isActive: true,
    },
    {
      name: 'AUGMENTIN COMP. 1G',
      nameAr: 'أوغمنتين أقراص',
      genericName: 'Amoxicillin/Clavulanic acid',
      dciName: 'Amoxicilline/Acide clavulanique',
      dciNameAr: 'أموكسيسيلين/حمض كلافولانيك',
      dosageForms: ['COMP'],
      primaryDosageForm: dosage_form.COMP,
      strengths: ['1G', '500MG'],
      primaryStrength: '1G',
      manufacturer: 'GSK Algérie',
      therapeuticClass: 'ANTIBIOTIQUES',
      atcCode: 'J01CR02',
      nomenclatureCode: 'ALG-AUG-001',
      ppaPrice: 590.0,
      isReimbursable: true,
      reimbursementRate: 80,
      isLocallyManufactured: false,
      isPsychotropic: false,
      minAge: null,
      isContraindicatedPregnancy: false,
      defaultRoute: 'Orale',
      defaultPosology: '01 Cp 2 fois par jour',
      defaultUnit: 'BOITES',
      isActive: true,
    },
    {
      name: 'AMLODIPINE COMP. 5MG',
      nameAr: 'أملوديبين أقراص',
      genericName: 'Amlodipine',
      dciName: 'Amlodipine',
      dciNameAr: 'أملوديبين',
      dosageForms: ['COMP'],
      primaryDosageForm: dosage_form.COMP,
      strengths: ['5MG', '10MG'],
      primaryStrength: '5MG',
      manufacturer: 'Pfizer Algérie',
      therapeuticClass: 'ANTIHYPERTENSEURS',
      atcCode: 'C08CA01',
      nomenclatureCode: 'ALG-AML-001',
      ppaPrice: 420.0,
      isReimbursable: true,
      reimbursementRate: 100,
      isLocallyManufactured: false,
      isPsychotropic: false,
      minAge: null,
      isContraindicatedPregnancy: true,
      defaultRoute: 'Orale',
      defaultPosology: '01 Cp par jour',
      defaultUnit: 'BOITES',
      isActive: true,
    },
    {
      name: 'METFORMINE COMP. 850MG',
      nameAr: 'ميتفورمين أقراص',
      genericName: 'Metformin',
      dciName: 'Metformine',
      dciNameAr: 'ميتفورمين',
      dosageForms: ['COMP'],
      primaryDosageForm: dosage_form.COMP,
      strengths: ['850MG', '500MG', '1G'],
      primaryStrength: '850MG',
      manufacturer: 'SAIDAL',
      therapeuticClass: 'ANTIDIABETIQUES',
      atcCode: 'A10BA02',
      nomenclatureCode: 'ALG-MET-001',
      ppaPrice: 220.0,
      isReimbursable: true,
      reimbursementRate: 100,
      isLocallyManufactured: true,
      isPsychotropic: false,
      minAge: 10,
      isContraindicatedPregnancy: false,
      defaultRoute: 'Orale',
      defaultPosology: '01 Cp 2 fois par jour pendant les repas',
      defaultUnit: 'BOITES',
      isActive: true,
    },
    {
      name: 'LYRICA GEL. 75MG',
      nameAr: 'ليريكا كبسولات',
      genericName: 'Pregabalin',
      dciName: 'Prégabaline',
      dciNameAr: 'بريغابالين',
      dosageForms: ['GELULE'],
      primaryDosageForm: dosage_form.GELULE,
      strengths: ['75MG', '150MG', '300MG'],
      primaryStrength: '75MG',
      manufacturer: 'Pfizer Algérie',
      therapeuticClass: 'ANTIEPILEPTIQUES_PSYCHOTROPES',
      atcCode: 'N03AX16',
      nomenclatureCode: 'ALG-PRE-001',
      ppaPrice: 850.0,
      isReimbursable: true,
      reimbursementRate: 80,
      isLocallyManufactured: false,
      isPsychotropic: true,
      minAge: 18,
      isContraindicatedPregnancy: true,
      defaultRoute: 'Orale',
      defaultPosology: '01 Gel 2 fois par jour',
      defaultUnit: 'BOITES',
      isActive: true,
    },
    {
      name: 'XANAX COMP. 0.25MG',
      nameAr: 'زاناكس أقراص',
      genericName: 'Alprazolam',
      dciName: 'Alprazolam',
      dciNameAr: 'ألبرازولام',
      dosageForms: ['COMP'],
      primaryDosageForm: dosage_form.COMP,
      strengths: ['0.25MG', '0.5MG', '1MG'],
      primaryStrength: '0.25MG',
      manufacturer: 'Pfizer Algérie',
      therapeuticClass: 'ANXIOLYTIQUES_PSYCHOTROPES',
      atcCode: 'N05BA12',
      nomenclatureCode: 'ALG-ALP-001',
      ppaPrice: 420.0,
      isReimbursable: true,
      reimbursementRate: 80,
      isLocallyManufactured: false,
      isPsychotropic: true,
      minAge: 18,
      isContraindicatedPregnancy: true,
      defaultRoute: 'Orale',
      defaultPosology: '01 Cp par jour le soir',
      defaultUnit: 'BOITES',
      isActive: true,
    },
  ];

  const savedMeds: Record<string, MedicationCatalogEntity> = {};

  for (const med of medications) {
    let existing = await medRepo.findOne({ where: { name: med.name } });
    if (!existing) {
      existing = (await medRepo.save(
        medRepo.create(med as any),
      )) as any as MedicationCatalogEntity;
      console.log(`✅ Medication: ${med.name}`);
    } else {
      // Update safety fields if they are missing
      let updated = false;
      if (med.isPsychotropic && !existing.isPsychotropic) {
        existing.isPsychotropic = true;
        updated = true;
      }
      if (med.minAge !== null && existing.minAge === null) {
        existing.minAge = med.minAge;
        updated = true;
      }
      if (
        med.isContraindicatedPregnancy &&
        !existing.isContraindicatedPregnancy
      ) {
        existing.isContraindicatedPregnancy = true;
        updated = true;
      }
      if (updated) {
        await medRepo.save(existing);
        console.log(`🔄 Updated safety fields: ${med.name}`);
      } else {
        console.log(`⏭  Medication exists: ${med.name}`);
      }
    }
    savedMeds[med.name] = existing;
  }

  // ═══════════════════════════════════════════════════════════
  //  5. CLINIC STOCK (for the 6 medications)
  // ═══════════════════════════════════════════════════════════

  for (const [medName, med] of Object.entries(savedMeds)) {
    const existingStock = await stockRepo.findOne({
      where: { clinicId: clinic.id, medicationId: med.id },
    });
    if (!existingStock) {
      await stockRepo.save(
        stockRepo.create({
          clinicId: clinic.id,
          medicationId: med.id,
          dosage: med.primaryStrength,
          quantity: 50,
          unit: med.defaultUnit || 'BOITES',
          expiryDate: new Date('2027-12-31'),
          threshold: 5,
          status: stock_status.IN_STOCK,
          batchNumber: `LOT-${Date.now().toString(36).toUpperCase()}`,
          purchaseDate: new Date(),
          supplier: med.manufacturer,
          unitCost: Number(med.ppaPrice) * 0.7,
        }),
      );
      console.log(`✅ Stock: ${medName} (50 units)`);
    } else {
      console.log(`⏭  Stock exists: ${medName}`);
    }
  }

  // ═══════════════════════════════════════════════════════════
  //  6. PRESCRIPTION TEMPLATES (2 templates)
  // ═══════════════════════════════════════════════════════════

  // Template 1: Infection ORL (acute — not ALD)
  let tmpl1 = await templateRepo.findOne({
    where: { name: 'TEST — Angine Traitement' },
  });
  if (!tmpl1) {
    tmpl1 = (await templateRepo.save(
      templateRepo.create({
        name: 'TEST — Angine Traitement',
        nameAr: 'علاج التهاب اللوزتين',
        specialty: medical_specialty.GENERAL_MEDICINE,
        prescriptionType: prescription_type.SIMPLE,
        diagnosis: 'Angine aiguë',
        diagnosisAr: 'التهاب اللوزتين الحاد',
        defaultDurationDays: 7,
        isRenewable: false,
        numberOfRenewals: 0,
        validityPeriodDays: 30,
        isGlobal: true,
        isALD: false,
        isActive: true,
      } as any),
    )) as any as PrescriptionTemplateEntity;

    // Template items
    await templateItemRepo.save([
      templateItemRepo.create({
        templateId: tmpl1.id,
        medicationId: savedMeds['AUGMENTIN COMP. 1G'].id,
        medicationName: 'AUGMENTIN COMP. 1G',
        medicationNameAr: 'أوغمنتين أقراص',
        dosageForm: dosage_form.COMP,
        dosage: '1G',
        strength: '1G',
        posology: '01 Cp 2 fois par jour pendant 7 jours',
        route: 'Orale',
        quantity: 1,
        unit: 'BOITES',
        durationDays: 7,
        sequenceNumber: 1,
      }),
      templateItemRepo.create({
        templateId: tmpl1.id,
        medicationId: savedMeds['DOLIPRANE COMP. 1G'].id,
        medicationName: 'DOLIPRANE COMP. 1G',
        medicationNameAr: 'دوليبران أقراص 1غ',
        dosageForm: dosage_form.COMP,
        dosage: '1G',
        strength: '1G',
        posology: '01 Cp 3 fois par jour si douleur/fièvre',
        route: 'Orale',
        quantity: 1,
        unit: 'BOITES',
        durationDays: 7,
        sequenceNumber: 2,
      }),
    ]);
    console.log('✅ Template: Angine Traitement (2 items)');
  } else {
    console.log('⏭  Template exists: Angine');
  }

  // Template 2: HTA ALD (chronic)
  let tmpl2 = await templateRepo.findOne({
    where: { name: 'TEST — HTA Traitement ALD' },
  });
  if (!tmpl2) {
    tmpl2 = (await templateRepo.save(
      templateRepo.create({
        name: 'TEST — HTA Traitement ALD',
        nameAr: 'علاج ارتفاع ضغط الدم',
        specialty: medical_specialty.CARDIOLOGY,
        prescriptionType: prescription_type.BIZONE,
        diagnosis: 'Hypertension artérielle',
        diagnosisAr: 'ارتفاع ضغط الدم',
        defaultDurationDays: 90,
        isRenewable: true,
        numberOfRenewals: 4,
        validityPeriodDays: 90,
        isGlobal: true,
        isALD: true,
        isActive: true,
      } as any),
    )) as any as PrescriptionTemplateEntity;

    await templateItemRepo.save([
      templateItemRepo.create({
        templateId: tmpl2.id,
        medicationId: savedMeds['AMLODIPINE COMP. 5MG'].id,
        medicationName: 'AMLODIPINE COMP. 5MG',
        medicationNameAr: 'أملوديبين أقراص',
        dosageForm: dosage_form.COMP,
        dosage: '5MG',
        strength: '5MG',
        posology: '01 Cp par jour le matin',
        route: 'Orale',
        quantity: 3,
        unit: 'BOITES',
        qsp: 'QSP 03',
        durationDays: 90,
        sequenceNumber: 1,
      }),
    ]);
    console.log('✅ Template: HTA ALD (1 item)');
  } else {
    console.log('⏭  Template exists: HTA ALD');
  }

  // ═══════════════════════════════════════════════════════════
  //  7. JWT TOKENS
  // ═══════════════════════════════════════════════════════════

  const secret = config.get<string>('ACCESS_TOKEN_SECRET');

  const doctorToken = jwt.sign(
    {
      sub: doctorUser.id,
      role: role_type.DOCTOR,
      phoneNumber: '0555100200',
      email: 'dr.benali@shiffa.dz',
    },
    { secret, expiresIn: '7d' },
  );

  const pharmacistToken = jwt.sign(
    {
      sub: pharmacistUser.id,
      role: role_type.PHARMACIST,
      phoneNumber: '0555300400',
      email: 'pharmacist@shiffa.dz',
    },
    { secret, expiresIn: '7d' },
  );

  const patientToken = jwt.sign(
    {
      sub: patientUser.id,
      role: role_type.PATIENT,
      phoneNumber: '0555200300',
      email: 'patient.test@shiffa.dz',
    },
    { secret, expiresIn: '7d' },
  );

  // ═══════════════════════════════════════════════════════════
  //  PRINT RESULTS
  // ═══════════════════════════════════════════════════════════

  console.log('\n══════════════════════════════════════════════════');
  console.log('  📋 SEED IDs (copy these for API testing)');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`DOCTOR_USER_ID      = ${doctorUser.id}`);
  console.log(`DOCTOR_ID           = ${doctor.id}`);
  console.log(`PATIENT_USER_ID     = ${patientUser.id}`);
  console.log(`PATIENT_ID          = ${patient.id}`);
  console.log(`PHARMACIST_USER_ID  = ${pharmacistUser.id}`);
  console.log(`CLINIC_ID           = ${clinic.id}`);
  console.log(`BRANCH_ID           = ${branch.id}`);
  console.log(`TEMPLATE_ANGINE_ID  = ${tmpl1.id}`);
  console.log(`TEMPLATE_HTA_ID     = ${tmpl2.id}`);
  console.log('');
  console.log('MEDICATION IDs:');
  for (const [name, med] of Object.entries(savedMeds)) {
    console.log(`  ${name.padEnd(30)} = ${med.id}`);
  }

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🔑 JWT TOKENS (valid 7 days)');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`DOCTOR_TOKEN (role: DOCTOR):`);
  console.log(`${doctorToken}\n`);

  console.log(`PHARMACIST_TOKEN (role: PHARMACIST):`);
  console.log(`${pharmacistToken}\n`);

  console.log(`PATIENT_TOKEN (role: PATIENT):`);
  console.log(`${patientToken}\n`);

  // ═══════════════════════════════════════════════════════════
  //  CURL EXAMPLES
  // ═══════════════════════════════════════════════════════════

  const baseUrl = 'http://localhost:3000';

  console.log('══════════════════════════════════════════════════');
  console.log('  🧪 READY-TO-USE CURL COMMANDS');
  console.log('══════════════════════════════════════════════════\n');

  // 1) Create simple prescription
  const createBody = JSON.stringify({
    userId: patientUser.id,
    doctorId: doctor.id,
    clinicId: clinic.id,
    prescriptionDate: new Date().toISOString().split('T')[0],
    prescriptionType: 'SIMPLE',
    diagnosis: 'Angine aiguë',
    notes: 'Contrôle dans 7 jours',
    allergies: 'Pénicilline',
    isRenewable: false,
    validityPeriodDays: 30,
    items: [
      {
        medicationId: savedMeds['DOLIPRANE COMP. 1G'].id,
        medicationName: 'DOLIPRANE COMP. 1G',
        dosageForm: 'COMP',
        dosage: '1G',
        frequency: '01 Cp 3 fois par jour',
        route: 'Orale',
        quantity: 1,
        unit: 'BOITES',
        durationDays: 7,
        sequenceNumber: 1,
      },
      {
        medicationId: savedMeds['AUGMENTIN COMP. 1G'].id,
        medicationName: 'AUGMENTIN COMP. 1G',
        dosageForm: 'COMP',
        dosage: '1G',
        frequency: '01 Cp 2 fois par jour',
        route: 'Orale',
        quantity: 1,
        unit: 'BOITES',
        durationDays: 7,
        sequenceNumber: 2,
      },
    ],
  });

  console.log('─── 1. CREATE PRESCRIPTION ───────────────────────');
  console.log(`curl -X POST ${baseUrl}/prescription \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(`  -d '${createBody}'`);
  console.log('');

  // 2) Create from template
  console.log('─── 2. CREATE FROM TEMPLATE (Angine) ─────────────');
  console.log(`curl -X POST ${baseUrl}/prescription/from-template \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(
    `  -d '${JSON.stringify({
      templateId: tmpl1.id,
      userId: patientUser.id,
      doctorId: doctor.id,
      clinicId: clinic.id,
    })}'`,
  );
  console.log('');

  // 3) Create from ALD template
  console.log('─── 3. CREATE FROM TEMPLATE (HTA ALD) ────────────');
  console.log(`curl -X POST ${baseUrl}/prescription/from-template \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(
    `  -d '${JSON.stringify({
      templateId: tmpl2.id,
      userId: patientUser.id,
      doctorId: doctor.id,
      clinicId: clinic.id,
    })}'`,
  );
  console.log('');

  // 4) Psychotropic — should SUCCEED (90 days)
  console.log('─── 4. PSYCHOTROPIC (90 days — SHOULD PASS) ──────');
  const psychoOk = JSON.stringify({
    userId: patientUser.id,
    doctorId: doctor.id,
    clinicId: clinic.id,
    prescriptionDate: new Date().toISOString().split('T')[0],
    prescriptionType: 'SIMPLE',
    diagnosis: 'Douleur neuropathique',
    items: [
      {
        medicationId: savedMeds['LYRICA GEL. 75MG'].id,
        medicationName: 'LYRICA GEL. 75MG',
        dosageForm: 'GELULE',
        dosage: '75MG',
        frequency: '01 Gel 2 fois par jour',
        route: 'Orale',
        quantity: 3,
        unit: 'BOITES',
        durationDays: 90,
        sequenceNumber: 1,
      },
    ],
  });
  console.log(`curl -X POST ${baseUrl}/prescription \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(`  -d '${psychoOk}'`);
  console.log('');

  // 5) Psychotropic — should FAIL (120 days > 90 max)
  console.log('─── 5. PSYCHOTROPIC (120 days — SHOULD FAIL 400) ─');
  const psychoFail = JSON.stringify({
    userId: patientUser.id,
    doctorId: doctor.id,
    clinicId: clinic.id,
    prescriptionDate: new Date().toISOString().split('T')[0],
    prescriptionType: 'SIMPLE',
    diagnosis: 'Trouble anxieux',
    items: [
      {
        medicationId: savedMeds['XANAX COMP. 0.25MG'].id,
        medicationName: 'XANAX COMP. 0.25MG',
        dosageForm: 'COMP',
        dosage: '0.25MG',
        frequency: '01 Cp par jour le soir',
        route: 'Orale',
        quantity: 4,
        unit: 'BOITES',
        durationDays: 120,
        sequenceNumber: 1,
      },
    ],
  });
  console.log(`curl -X POST ${baseUrl}/prescription \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(`  -d '${psychoFail}'`);
  console.log('');

  // 6) Get patient prescriptions
  console.log('─── 6. GET PATIENT PRESCRIPTIONS ─────────────────');
  console.log(`curl ${baseUrl}/prescription/patient/${patientUser.id} \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');

  // 7) Clone, Print, Dispense, PDF (use <PRESCRIPTION_ID> placeholder)
  console.log('─── 7. AFTER CREATING — use the returned prescription ID ──');
  console.log('');
  console.log('# Clone (ALD renewal):');
  console.log(
    `curl -X POST ${baseUrl}/prescription/<PRESCRIPTION_ID>/clone \\`,
  );
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');
  console.log('# Mark as printed:');
  console.log(
    `curl -X PATCH ${baseUrl}/prescription/<PRESCRIPTION_ID>/print \\`,
  );
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');
  console.log('# Dispense (pharmacist):');
  console.log(
    `curl -X PATCH ${baseUrl}/prescription/<PRESCRIPTION_ID>/dispense \\`,
  );
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${pharmacistToken}" \\`);
  console.log(`  -d '{"dispensedBy": "Pharmacie El-Amir, Alger"}'`);
  console.log('');
  console.log('# Download PDF:');
  console.log(
    `curl -o ordonnance.pdf "${baseUrl}/prescription/<PRESCRIPTION_ID>/pdf?clinicName=Cabinet%20Médical%20Benali&clinicSpecialty=Médecine%20Générale&clinicAddress=12%20Rue%20Didouche%20Mourad&clinicPhone=023456789&doctorName=Dr.%20Karim%20Benali&doctorSpecialty=Médecine%20Générale" \\`,
  );
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');
  console.log('# Get history:');
  console.log(`curl ${baseUrl}/prescription/<PRESCRIPTION_ID>/history \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');
  console.log('# Cancel:');
  console.log(
    `curl -X PATCH ${baseUrl}/prescription/<PRESCRIPTION_ID>/cancel \\`,
  );
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}" \\`);
  console.log(`  -d '{"reason": "Changement de traitement"}'`);
  console.log('');

  // 8) Medication search
  console.log('─── 8. MEDICATION SEARCH ─────────────────────────');
  console.log(`curl "${baseUrl}/medication-catalog/search?q=parac&limit=5" \\`);
  console.log(`  -H "Authorization: Bearer ${doctorToken}"`);
  console.log('');

  console.log('══════════════════════════════════════════════════');
  console.log('  🎉 SEED COMPLETE — Start your server and test!');
  console.log('══════════════════════════════════════════════════\n');

  try {
    await app.close();
  } catch {
    // Dual DataSource shutdown can throw — data is already persisted
  }
  console.log('Done.\n');
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
