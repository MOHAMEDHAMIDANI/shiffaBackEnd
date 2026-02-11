/**
 * Queue System Test Seed
 *
 * Seeds EVERYTHING needed to test all queue endpoints:
 * - Doctor user + Doctor entity (x2 for transfer tests)
 * - Receptionist user
 * - Patient user + Patient entity
 * - Clinic Admin user
 * - Clinic + Branch + Clinic Owner
 * - Doctor-Branch Associations
 * - JWT tokens printed for immediate API testing
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/seed-queue-test.ts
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
import { QueueTicketEntity } from '../src/clinic_queue/entity/queue_ticket.entity';
import { QueueSessionEntity } from '../src/clinic_queue/entity/queue_session.entity';
import { QueuePriorityCategoryEntity } from '../src/clinic_queue/entity/queue_priority_category.entity';

import {
  role_type,
  gender_type,
  blood_type,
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
  const ticketRepo = ds.getRepository(QueueTicketEntity);
  const sessionRepo = ds.getRepository(QueueSessionEntity);
  const priorityCatRepo = ds.getRepository(QueuePriorityCategoryEntity);

  const hash = await bcrypt.hash('Test1234!', 10);

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🏥 QUEUE SYSTEM — TEST SEED');
  console.log('══════════════════════════════════════════════════\n');

  // ═══════════════════════════════════════════════════════════
  //  0. CLEANUP — Remove existing queue data for fresh testing
  // ═══════════════════════════════════════════════════════════
  console.log('🧹 Cleaning existing queue data...');

  // Delete in order to respect FK constraints: tickets → sessions → priority categories
  await ticketRepo.createQueryBuilder().delete().execute();
  await sessionRepo.createQueryBuilder().delete().execute();
  await priorityCatRepo.createQueryBuilder().delete().execute();

  console.log('✅ Queue data cleaned\n');

  // ═══════════════════════════════════════════════════════════
  //  1. USERS
  // ═══════════════════════════════════════════════════════════

  // ── Doctor 1 ──
  let doctorUser = await userRepo.findOne({
    where: { email: 'dr.queue@shiffa.dz' },
  });
  if (!doctorUser) {
    doctorUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Ahmed',
        lastName: 'Khelifi',
        phoneNumber: '0555601001',
        email: 'dr.queue@shiffa.dz',
        password: hash,
        role: role_type.DOCTOR,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Doctor 1 user created: dr.queue@shiffa.dz');
  } else {
    console.log('⏭  Doctor 1 user exists');
  }

  // ── Doctor 2 (for transfer tests) ──
  let doctor2User = await userRepo.findOne({
    where: { email: 'dr.queue2@shiffa.dz' },
  });
  if (!doctor2User) {
    doctor2User = (await userRepo.save(
      userRepo.create({
        firstName: 'Sara',
        lastName: 'Mansouri',
        phoneNumber: '0555601002',
        email: 'dr.queue2@shiffa.dz',
        password: hash,
        role: role_type.DOCTOR,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Doctor 2 user created: dr.queue2@shiffa.dz');
  } else {
    console.log('⏭  Doctor 2 user exists');
  }

  // ── Receptionist ──
  let receptionistUser = await userRepo.findOne({
    where: { email: 'receptionist.queue@shiffa.dz' },
  });
  if (!receptionistUser) {
    receptionistUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Nadia',
        lastName: 'Belkacem',
        phoneNumber: '0555601003',
        email: 'receptionist.queue@shiffa.dz',
        password: hash,
        role: role_type.RECEPTIONIST,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Receptionist user created');
  } else {
    console.log('⏭  Receptionist user exists');
  }

  // ── Patient ──
  let patientUser = await userRepo.findOne({
    where: { email: 'patient.queue@shiffa.dz' },
  });
  if (!patientUser) {
    patientUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Yassine',
        lastName: 'Ouali',
        phoneNumber: '0555601004',
        email: 'patient.queue@shiffa.dz',
        password: hash,
        role: role_type.PATIENT,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Patient user created');
  } else {
    console.log('⏭  Patient user exists');
  }

  // ── Clinic Admin ──
  let clinicAdminUser = await userRepo.findOne({
    where: { email: 'admin.queue@shiffa.dz' },
  });
  if (!clinicAdminUser) {
    clinicAdminUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Mohamed',
        lastName: 'Tounsi',
        phoneNumber: '0555601005',
        email: 'admin.queue@shiffa.dz',
        password: hash,
        role: role_type.CLINIC_ADMIN,
        isActive: true,
        isPhoneVerified: true,
        isEmailVerified: true,
        preferredLanguage: 'fr',
      } as any),
    )) as any;
    console.log('✅ Clinic admin user created');
  } else {
    console.log('⏭  Clinic admin user exists');
  }

  // ── Clinic Owner ──
  let ownerUser = await userRepo.findOne({
    where: { email: 'owner.queue@shiffa.dz' },
  });
  if (!ownerUser) {
    ownerUser = (await userRepo.save(
      userRepo.create({
        firstName: 'Abdelkader',
        lastName: 'Zerrouki',
        phoneNumber: '0555601006',
        email: 'owner.queue@shiffa.dz',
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
    where: { name: 'Polyclinique El-Afia' },
  });
  if (!clinic) {
    clinic = (await clinicRepo.save(
      clinicRepo.create({
        name: 'Polyclinique El-Afia',
        ownerId: owner.id,
        description: 'Polyclinique multidisciplinaire — Oran',
        isPhoneVerified: true,
        subdomain: 'polyclinique-elafia',
        isActive: true,
        maxBranches: 5,
      } as any),
    )) as any;
    console.log('✅ Clinic created: Polyclinique El-Afia');
  } else {
    console.log('⏭  Clinic exists');
  }

  let branch = await branchRepo.findOne({
    where: { address: '8 Boulevard Emir Abdelkader, Oran 31000' } as any,
  });
  if (!branch) {
    branch = (await branchRepo.save(
      branchRepo.create({
        clinic: clinic,
        address: '8 Boulevard Emir Abdelkader, Oran 31000',
        isMainBranch: true,
        isActive: true,
        latitude: 35.6971,
        longitude: -0.6308,
        phoneNumber: '041234567',
        email: 'contact@elafia.dz',
      } as any),
    )) as any;
    console.log('✅ Branch created: Oran Centre');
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
    console.log('✅ Doctor 1 entity created');
  } else {
    console.log('⏭  Doctor 1 entity exists');
  }

  let doctor2 = await doctorRepo.findOne({
    where: { userId: doctor2User.id },
  });
  if (!doctor2) {
    doctor2 = (await doctorRepo.save(
      doctorRepo.create({
        user: doctor2User,
        userId: doctor2User.id,
        specialization: 'Cardiologie',
        isAvailable: true,
        primaryBranch: branch,
      } as any),
    )) as any;
    console.log('✅ Doctor 2 entity created');
  } else {
    console.log('⏭  Doctor 2 entity exists');
  }

  // Doctor-Branch associations
  const assoc1 = await assocRepo.findOne({
    where: { doctorId: doctor.id, branchId: branch.id },
  });
  if (!assoc1) {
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
    console.log('✅ Doctor 1 — Branch association created');
  }

  const assoc2 = await assocRepo.findOne({
    where: { doctorId: doctor2.id, branchId: branch.id },
  });
  if (!assoc2) {
    await assocRepo.save(
      assocRepo.create({
        doctorId: doctor2.id,
        branchId: branch.id,
        associationType: 'VISITING',
        employmentType: 'PART_TIME',
        isActive: true,
        consultationFee: 3000,
        appointmentDuration: 30,
        maxPatientsPerSlot: 1,
      }),
    );
    console.log('✅ Doctor 2 — Branch association created');
  }

  let patient = await patientRepo.findOne({
    where: { userId: patientUser.id },
  });
  if (!patient) {
    patient = (await patientRepo.save(
      patientRepo.create({
        userId: patientUser.id,
        dateOfBirth: new Date('1995-08-22'),
        gender: gender_type.MALE,
        bloodType: blood_type.O_POSITIVE,
        height: 178,
        weight: 75,
        allergies: null,
        chronicConditions: null,
        address: '22 Rue de la Paix, Oran',
        emergencyContactName: 'Karima Ouali',
        emergencyContactPhone: '0555777888',
        emergencyContactRelation: 'Mère',
      } as any),
    )) as any;
    console.log('✅ Patient entity created');
  } else {
    console.log('⏭  Patient entity exists');
  }

  // ═══════════════════════════════════════════════════════════
  //  4. JWT TOKENS
  // ═══════════════════════════════════════════════════════════

  const secret = config.get<string>('ACCESS_TOKEN_SECRET');

  const doctorToken = jwt.sign(
    {
      sub: doctorUser.id,
      role: role_type.DOCTOR,
      phoneNumber: doctorUser.phoneNumber,
      email: (doctorUser as any).email,
    },
    { secret, expiresIn: '7d' },
  );

  const doctor2Token = jwt.sign(
    {
      sub: doctor2User.id,
      role: role_type.DOCTOR,
      phoneNumber: doctor2User.phoneNumber,
      email: (doctor2User as any).email,
    },
    { secret, expiresIn: '7d' },
  );

  const receptionistToken = jwt.sign(
    {
      sub: receptionistUser.id,
      role: role_type.RECEPTIONIST,
      phoneNumber: receptionistUser.phoneNumber,
      email: (receptionistUser as any).email,
    },
    { secret, expiresIn: '7d' },
  );

  const patientToken = jwt.sign(
    {
      sub: patientUser.id,
      role: role_type.PATIENT,
      phoneNumber: patientUser.phoneNumber,
      email: (patientUser as any).email,
    },
    { secret, expiresIn: '7d' },
  );

  const clinicAdminToken = jwt.sign(
    {
      sub: clinicAdminUser.id,
      role: role_type.CLINIC_ADMIN,
      phoneNumber: clinicAdminUser.phoneNumber,
      email: (clinicAdminUser as any).email,
    },
    { secret, expiresIn: '7d' },
  );

  // ═══════════════════════════════════════════════════════════
  //  PRINT RESULTS
  // ═══════════════════════════════════════════════════════════

  console.log('\n══════════════════════════════════════════════════');
  console.log('  📋 SEED IDs');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`DOCTOR_USER_ID      = ${doctorUser.id}`);
  console.log(`DOCTOR_ID           = ${doctor.id}`);
  console.log(`DOCTOR2_USER_ID     = ${doctor2User.id}`);
  console.log(`DOCTOR2_ID          = ${doctor2.id}`);
  console.log(`RECEPTIONIST_ID     = ${receptionistUser.id}`);
  console.log(`PATIENT_USER_ID     = ${patientUser.id}`);
  console.log(`PATIENT_ID          = ${patient.id}`);
  console.log(`CLINIC_ADMIN_ID     = ${clinicAdminUser.id}`);
  console.log(`CLINIC_ID           = ${clinic.id}`);
  console.log(`BRANCH_ID           = ${branch.id}`);

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🔑 JWT TOKENS (valid 7 days)');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`DOCTOR_TOKEN:`);
  console.log(`${doctorToken}\n`);

  console.log(`DOCTOR2_TOKEN:`);
  console.log(`${doctor2Token}\n`);

  console.log(`RECEPTIONIST_TOKEN:`);
  console.log(`${receptionistToken}\n`);

  console.log(`PATIENT_TOKEN:`);
  console.log(`${patientToken}\n`);

  console.log(`CLINIC_ADMIN_TOKEN:`);
  console.log(`${clinicAdminToken}\n`);

  // Output as JSON for easy copy-paste into Postman
  console.log('══════════════════════════════════════════════════');
  console.log('  📦 POSTMAN VARIABLES (JSON)');
  console.log('══════════════════════════════════════════════════\n');

  const postmanVars = {
    baseUrl: 'http://localhost:3000',
    doctorToken,
    receptionistToken,
    patientToken,
    clinicAdminToken,
    doctorId: doctor.id,
    doctor2Id: doctor2.id,
    branchId: branch.id,
    clinicId: clinic.id,
    patientId: patient.id,
  };

  console.log(JSON.stringify(postmanVars, null, 2));

  console.log('\n══════════════════════════════════════════════════');
  console.log('  ✅ SEED COMPLETE — ready to run Postman tests');
  console.log('══════════════════════════════════════════════════\n');

  await app.close();
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
