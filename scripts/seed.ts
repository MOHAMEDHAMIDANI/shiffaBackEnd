import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UserEntity } from '../src/user/entity/user.entity';
import { DoctorEntity } from '../src/doctor/entity/doctor.entity';
import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from '../src/clinic_branch/entity/clinic_branch.entity';
import { DoctorLeaveRequestEntity } from '../src/doctor_leave/entity/doctor_leave.entity';
import { DoctorLeaveBranchEntity } from '../src/doctor_leave/entity/doctor_leave_branch.entity';
import {
  leave_type,
  leave_request_status,
  role_type,
} from '../src/common/enum/all.enum';
import { ClinicOwnerEntity } from '../src/clinic_owner/entity/clinic_owner.entity';
import { DoctorBranchAssociationEntity } from '../src/doctor-branch-association/doctor_branch_associations.entity';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const dataSource = app.get(DataSource); // For default connection

  console.log('🌱 Starting Seeding...');

  const userRepo = dataSource.getRepository(UserEntity);
  const clinicRepo = dataSource.getRepository(ClinicEntity);
  const branchRepo = dataSource.getRepository(ClinicBranchEntity);
  const doctorRepo = dataSource.getRepository(DoctorEntity);
  const leaveRepo = dataSource.getRepository(DoctorLeaveRequestEntity);
  const leaveBranchRepo = dataSource.getRepository(DoctorLeaveBranchEntity);

  // --- 1. User ---
  const existingUser = await userRepo.findOne({
    where: { email: 'doctor@example.com' },
  });
  let doctorUser: UserEntity;

  if (existingUser) {
    doctorUser = existingUser;
  } else {
    const hashedPassword = await bcrypt.hash('password123', 10);
    const userToCreate = userRepo.create({
      firstName: 'John',
      lastName: 'Doe',
      phoneNumber: '1000000000',
      email: 'doctor@example.com',
      password: hashedPassword,
      role: role_type.DOCTOR,
      isActive: true,
      isPhoneVerified: true,
      isEmailVerified: true,
      preferredLanguage: 'en',
    } as any);
    // FIX: Convert to unknown first to satisfy TS error 2352
    doctorUser = (await userRepo.save(userToCreate)) as unknown as UserEntity;
  }

  // --- Seed User (Clinic Owner) ---
  let ownerUser: UserEntity;
  const existingOwnerUser = await userRepo.findOne({
    where: { email: 'owner@example.com' },
  });
  if (existingOwnerUser) {
    ownerUser = existingOwnerUser;
  } else {
    ownerUser = userRepo.create({
      firstName: 'Owner',
      lastName: 'Clinic',
      phoneNumber: '1000000002',
      email: 'owner@example.com',
      role: role_type.CLINIC_OWNER,
      isActive: true,
      isPhoneVerified: true,
      isEmailVerified: true,
      preferredLanguage: 'en',
    });
    await userRepo.save(ownerUser);
  }

  // --- Seed Clinic Owner ---
  const ownerRepo = dataSource.getRepository(ClinicOwnerEntity);
  let owner: ClinicOwnerEntity;
  const existingOwner = await ownerRepo.findOne({
    where: { userId: ownerUser.id },
  });
  if (existingOwner) {
    owner = existingOwner;
  } else {
    owner = ownerRepo.create({
      userId: ownerUser.id,
      isVerified: true,
      maxClinics: 1,
    });
    await ownerRepo.save(owner);
  }

  // --- 2. Clinic ---
  const clinicToCreate = clinicRepo.create({
    name: 'Test Clinic',
    ownerId: owner.id,
    description: 'A test clinic',
    isPhoneVerified: true,
    subdomain: 'testclinic-' + Date.now(),
    isActive: true,
    maxBranches: 5,
  } as any);
  const clinic = (await clinicRepo.save(
    clinicToCreate,
  )) as unknown as ClinicEntity;

  // --- 3. Branch ---
  const branchToCreate = branchRepo.create({
    clinic: clinic,
    name: 'Main Branch',
    address: '123 Main St',
    isMainBranch: true,
    isActive: true,
    latitude: 36.75,
    longitude: 3.06,
    phoneNumber: '1000000001',
    email: 'branch@example.com',
  } as any);
  const branch = (await branchRepo.save(
    branchToCreate,
  )) as unknown as ClinicBranchEntity;

  // --- 4. Doctor ---
  let doctor = await doctorRepo.findOne({ where: { userId: doctorUser.id } });
  if (!doctor) {
    const doctorToCreate = doctorRepo.create({
      user: doctorUser,
      userId: doctorUser.id,
      specialization: 'General',
      isAvailable: true,
      primaryBranch: branch,
    } as any);
    doctor = (await doctorRepo.save(doctorToCreate)) as unknown as DoctorEntity;
  }

  // --- 4.5. Doctor-Branch Association ---
  const assocRepo = dataSource.getRepository(DoctorBranchAssociationEntity);
  const existingAssoc = await assocRepo.findOne({
    where: { doctorId: doctor.id, branchId: branch.id },
  });
  if (!existingAssoc) {
    const assocToCreate = assocRepo.create({
      doctorId: doctor.id,
      branchId: branch.id,
      associationType: 'PRIMARY',
      employmentType: 'FULL_TIME',
      isActive: true,
      consultationFee: 1000,
      appointmentDuration: 30,
      maxPatientsPerSlot: 1,
    });
    await assocRepo.save(assocToCreate);
    console.log('✅ Doctor-Branch Association created');
  }

  // --- 5. Leave Request ---
  const leaveToCreate = leaveRepo.create({
    doctor: doctor,
    clinic: clinic,
    startDate: new Date(),
    endDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    reason: 'Vacation',
    leaveType: leave_type.VACATION,
    status: leave_request_status.PENDING,
  } as any);
  const leave = (await leaveRepo.save(
    leaveToCreate,
  )) as unknown as DoctorLeaveRequestEntity;

  // --- 6. Leave Branch ---
  const lbToCreate = leaveBranchRepo.create({
    leave: leave,
    clinicBranch: branch,
  } as any);
  await leaveBranchRepo.save(lbToCreate);

  // Close only the app context, do not call app.close() if DataSource is not available
  if (app && typeof app.close === 'function') {
    try {
      await app.close();
    } catch (e) {
      console.warn('Warning: app.close() failed:', e);
    }
  }
  console.log('🏁 Seeding complete!');
}

bootstrap().catch((err) => {
  console.error('❌ Seeding failed:', err);
  process.exit(1);
});
