// /**
//  * Clinic Staff System Test Seed
//  *
//  * Seeds EVERYTHING needed to test clinic staff endpoints:
//  * - Finds existing user or creates an Admin user
//  * - Creates a dummy Clinic & Branch
//  * - Creates an existing Clinic Staff member, Schedule, and Leave for GET/PUT/DELETE tests.
//  * - Prints JSON for Postman variables
//  *
//  * Usage:
//  *   npx ts-node -r tsconfig-paths/register scripts/seed-clinic-staff-test.ts
//  */

// import 'tsconfig-paths/register';
// import { NestFactory } from '@nestjs/core';
// import { AppModule } from '../src/app.module';
// import { DataSource } from 'typeorm';
// import { JwtService } from '@nestjs/jwt';
// import { ConfigService } from '@nestjs/config';

// import { UserEntity } from '../src/user/entity/user.entity';
// import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
// import { ClinicBranchEntity } from '../src/clinic_branch/entity/clinic_branch.entity';
// import { ClinicStaffEntity } from '../src/clinic_staff/entity/clinic_staff.entity';
// import { StaffScheduleEntity } from '../src/clinic_staff/entity/staff_schedule.entity';
// import { StaffLeaveEntity } from '../src/clinic_staff/entity/staff_leave.entity';
// import { ClinicOwnerEntity } from '../src/clinic_owner/entity/clinic_owner.entity';

// import {
//   role_type,
//   staff_role_type,
//   staff_status,
//   employment_type,
//   leave_type,
//   leave_request_status,
//   DaysOfTheWeek,
// } from '../src/common/enum/all.enum';

// async function seed() {
//   const app = await NestFactory.createApplicationContext(AppModule);
//   const ds = app.get(DataSource);
//   const jwt = app.get(JwtService);
//   const config = app.get(ConfigService);

//   const FORCE_RESET = true; // Temporary for this run

//   console.log('🩺 Starting Clinic Staff Seed...\n');

//   // ── 0. Ensure tables exist (auto-create if missing) ──────────
//   const qr = ds.createQueryRunner();
//   await qr.connect();

//   const tableExists = async (name: string) => {
//     const res = await qr.query(
//       `SELECT to_regclass('public."${name}"') AS oid`,
//     );
//     return res[0]?.oid !== null;
//   };

//   if (!(await tableExists('clinic_staff')) || FORCE_RESET) {
//     if (FORCE_RESET) {
//       console.log('🗑️ Resetting clinic_staff tables...');
//       await qr.query('DROP TABLE IF EXISTS "staff_leave" CASCADE');
//       await qr.query('DROP TABLE IF EXISTS "staff_schedule" CASCADE');
//       await qr.query('DROP TABLE IF EXISTS "clinic_staff" CASCADE');
//       await qr.query('DROP TABLE IF EXISTS "clinic_role" CASCADE');
//       await qr.query('DROP TABLE IF EXISTS "clinic_staff_audit_log" CASCADE');
//       // Also drop and recreate types to ensure they include new values
//       await qr.query('DROP TYPE IF EXISTS "staff_role_type" CASCADE');
//       await qr.query('DROP TYPE IF EXISTS "staff_permission" CASCADE');
//       await qr.query('DROP TYPE IF EXISTS "staff_status" CASCADE');
//       await qr.query('DROP TYPE IF EXISTS "employment_type" CASCADE');
//       await qr.query('DROP TYPE IF EXISTS "leave_type" CASCADE');
//       await qr.query('DROP TYPE IF EXISTS "leave_request_status" CASCADE');
//     }
//     console.log('📦 Creating clinic_staff tables & enums...');

//     // Enums (safe: DO NOTHING if already exist)
//     for (const [name, vals] of Object.entries({
//       staff_role_type: "'CLINIC_ADMIN','NURSE','RECEPTIONIST','LAB_TECHNICIAN','PHARMACIST','OTHER'",
//       staff_permission: "'MANAGE_STAFF','MANAGE_SETTINGS','MANAGE_QUEUE','MANAGE_APPOINTMENTS','VIEW_MEDICAL_RECORDS','EDIT_MEDICAL_RECORDS','MANAGE_BILLING','MANAGE_STOCK','MANAGE_SCHEDULES'",
//       staff_status: "'ACTIVE','INACTIVE','SUSPENDED','ON_LEAVE'",
//       employment_type: "'FULL_TIME','PART_TIME','CONTRACT','INTERN'",
//       leave_type: "'SICK','VACATION','PERSONAL','EMERGENCY','CONFERENCE'",
//       leave_request_status: "'PENDING','APPROVED','REJECTED','CANCELLED'",
//     })) {
//       await qr.query(`DO $$ BEGIN CREATE TYPE "${name}" AS ENUM (${vals}); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
//     }

//     // DaysOfTheWeek enum
//     await qr.query(`DO $$ BEGIN CREATE TYPE "DaysOfTheWeek" AS ENUM ('SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);

//     // clinic_role
//     await qr.query(`
//       CREATE TABLE "clinic_role" (
//         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
//         "clinic_id" uuid NOT NULL,
//         "name" character varying(100) NOT NULL,
//         "permissions" "staff_permission" array NOT NULL DEFAULT '{}',
//         "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         CONSTRAINT "PK_clinic_role" PRIMARY KEY ("id"),
//         CONSTRAINT "FK_clinic_role_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE
//       )
//     `);

//     // clinic_staff
//     await qr.query(`
//       CREATE TABLE "clinic_staff" (
//         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
//         "clinic_id" uuid NOT NULL,
//         "user_id" uuid NOT NULL,
//         "branch_id" uuid,
//         "custom_role_id" uuid,
//         "role" "staff_role_type" NOT NULL,
//         "permissions" "staff_permission" array NOT NULL DEFAULT '{}',
//         "status" "staff_status" NOT NULL DEFAULT 'ACTIVE',
//         "employmentType" "employment_type" NOT NULL DEFAULT 'FULL_TIME',
//         "hiredAt" TIMESTAMP WITH TIME ZONE,
//         "baseSalary" numeric(10,2),
//         "hourlyRate" numeric(10,2),
//         "notes" text,
//         "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         CONSTRAINT "PK_clinic_staff" PRIMARY KEY ("id"),
//         CONSTRAINT "UQ_clinic_staff_clinic_user" UNIQUE ("clinic_id", "user_id"),
//         CONSTRAINT "FK_clinic_staff_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE,
//         CONSTRAINT "FK_clinic_staff_user" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
//         CONSTRAINT "FK_clinic_staff_branch" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL,
//         CONSTRAINT "FK_clinic_staff_custom_role" FOREIGN KEY ("custom_role_id") REFERENCES "clinic_role"("id") ON DELETE SET NULL
//       )
//     `);

//     // staff_schedule
//     await qr.query(`
//       CREATE TABLE "staff_schedule" (
//         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
//         "staff_id" uuid NOT NULL,
//         "dayOfWeek" "DaysOfTheWeek" NOT NULL,
//         "isWorkingDay" boolean NOT NULL DEFAULT true,
//         "startTime" TIME,
//         "endTime" TIME,
//         "breakStartTime" TIME,
//         "breakEndTime" TIME,
//         "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         CONSTRAINT "PK_staff_schedule" PRIMARY KEY ("id"),
//         CONSTRAINT "FK_staff_schedule_staff" FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE
//       )
//     `);

//     // staff_leave
//     await qr.query(`
//       CREATE TABLE "staff_leave" (
//         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
//         "staff_id" uuid NOT NULL,
//         "startDate" TIMESTAMP WITH TIME ZONE NOT NULL,
//         "endDate" TIMESTAMP WITH TIME ZONE NOT NULL,
//         "leaveType" "leave_type" NOT NULL,
//         "status" "leave_request_status" NOT NULL DEFAULT 'PENDING',
//         "reason" text,
//         "approved_by_id" uuid,
//         "rejectionReason" text,
//         "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         CONSTRAINT "PK_staff_leave" PRIMARY KEY ("id"),
//         CONSTRAINT "FK_staff_leave_staff" FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE,
//         CONSTRAINT "FK_staff_leave_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
//       )
//     `);

//     // clinic_staff_audit_log
//     await qr.query(`
//       CREATE TABLE "clinic_staff_audit_log" (
//         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
//         "clinic_id" uuid NOT NULL,
//         "staff_id" uuid,
//         "changed_by_id" uuid NOT NULL,
//         "action" character varying(100) NOT NULL,
//         "old_values" jsonb,
//         "new_values" jsonb,
//         "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
//         CONSTRAINT "PK_clinic_staff_audit_log" PRIMARY KEY ("id")
//       )
//     `);

//     // 0b. Patch "user" table for invitation fields
//     await qr.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "isActive" boolean DEFAULT true`);
//     await qr.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "invitationToken" character varying(255)`);
//     await qr.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "invitationExpiresAt" TIMESTAMP WITH TIME ZONE`);

//     console.log('✅ Tables created and patched!\n');
//   }

//   await qr.release();

//   const userRepo = ds.getRepository(UserEntity);
//   const clinicRepo = ds.getRepository(ClinicEntity);
//   const branchRepo = ds.getRepository(ClinicBranchEntity);
//   const staffRepo = ds.getRepository(ClinicStaffEntity);
//   const scheduleRepo = ds.getRepository(StaffScheduleEntity);
//   const leaveRepo = ds.getRepository(StaffLeaveEntity);
//   const ownerRepo = ds.getRepository(ClinicOwnerEntity);

//   // 1. ADMIN USER
//   let admin = await userRepo.findOne({ where: { email: 'admin@shiffa.test' } });
//   if (!admin) {
//     admin = userRepo.create({
//       firstName: 'Admin',
//       lastName: 'Shiffa',
//       email: 'admin@shiffa.test',
//       phoneNumber: '+213000000001',
//       role: role_type.CLINIC_ADMIN,
//       isActive: true,
//       isEmailVerified: true,
//     });
//     await userRepo.save(admin);
//   }

//   // 2. CLINIC OWNER
//   let clinicOwner = await ownerRepo.findOne({ where: { userId: admin.id } });
//   if (!clinicOwner) {
//     clinicOwner = ownerRepo.create({
//       userId: admin.id,
//       isVerified: true,
//     });
//     await ownerRepo.save(clinicOwner);
//   }

//   // 3. DUMMY CLINIC
//   let clinic = await clinicRepo.findOne({ where: { name: 'Test Staff Clinic' } });
//   if (!clinic) {
//     clinic = clinicRepo.create({
//       name: 'Test Staff Clinic',
//       ownerId: clinicOwner.id,
//       logoImageUrl: 'demo.png',
//       subdomain: 'test-staff',
//       description: 'Demo Clinic',
//       services: ['General Practice'],
//     });
//     await clinicRepo.save(clinic);
//   }

//   // 4. DUMMY BRANCH
//   let branch = await branchRepo.findOne({ where: { clinicId: clinic.id, address: 'Test Street 123' } });
//   if (!branch) {
//     branch = branchRepo.create({
//       clinicId: clinic.id,
//       phoneNumber: '+213000000003',
//       wilaya: 'Algiers',
//       commune: 'Algiers Center',
//       address: 'Test Street 123',
//       latitude: 36.75,
//       longitude: 3.05,
//       email: 'clinic@shiffa.test'
//     });
//     await branchRepo.save(branch);
//   }

//   // 5. TEST STAFF USER
//   let testStaffUser = await userRepo.findOne({ where: { email: 'staff@shiffa.test' } });
//   if (!testStaffUser) {
//     testStaffUser = userRepo.create({
//       firstName: 'Jane',
//       lastName: 'Nurse',
//       email: 'staff@shiffa.test',
//       phoneNumber: '+213000000004',
//       role: role_type.NURSE,
//       isActive: true,
//     });
//     await userRepo.save(testStaffUser);
//   }

//   // 5b. INVITED USER (for testing claim)
//   let invitedUser = await userRepo.findOne({ where: { email: 'invited@shiffa.test' } });
//   if (!invitedUser) {
//     invitedUser = userRepo.create({
//       firstName: 'Invited',
//       lastName: 'User',
//       email: 'invited@shiffa.test',
//       phoneNumber: '+213000000005',
//       role: role_type.USER,
//       isActive: false,
//       invitationToken: 'test-token-123',
//       invitationExpiresAt: new Date(Date.now() + 86400000 * 7),
//     });
//     await userRepo.save(invitedUser);
//   }

//   // 6. TEST CLINIC STAFF MEMBER
//   let staffMember = await staffRepo.findOne({ where: { userId: testStaffUser.id, clinicId: clinic.id } });
//   if (!staffMember) {
//     staffMember = staffRepo.create({
//       clinic: clinic,
//       user: testStaffUser,
//       branch: branch,
//       role: staff_role_type.NURSE,
//       permissions: [],
//       status: staff_status.ACTIVE,
//       employmentType: employment_type.FULL_TIME,
//     });
//     await staffRepo.save(staffMember);
//   }

//   // 7. TEST STAFF SCHEDULE
//   let schedule = await scheduleRepo.findOne({ where: { staff: { id: staffMember.id }, dayOfWeek: DaysOfTheWeek.TUESDAY } });
//   if (!schedule) {
//     schedule = scheduleRepo.create({
//       staff: staffMember,
//       dayOfWeek: DaysOfTheWeek.TUESDAY,
//       isWorkingDay: true,
//       startTime: '09:00:00',
//       endTime: '17:00:00',
//     });
//     await scheduleRepo.save(schedule);
//   }

//   // 8. TEST STAFF LEAVE
//   let leave = await leaveRepo.findOne({ where: { staff: { id: staffMember.id } } });
//   if (!leave) {
//     leave = leaveRepo.create({
//       staff: staffMember,
//       startDate: new Date(),
//       endDate: new Date(new Date().getTime() + 86400000 * 3), // +3 days
//       leaveType: leave_type.SICK,
//       reason: 'Medical reasons',
//       status: leave_request_status.PENDING,
//     });
//     await leaveRepo.save(leave);
//   }

//   // 9. JWT TOKEN
//   const secret = config.get<string>('ACCESS_TOKEN_SECRET') || 'fallback_secret';
//   const authToken = jwt.sign(
//     {
//       sub: admin.id,
//       role: admin.role,
//       email: admin.email,
//     },
//     { secret, expiresIn: '7d' },
//   );

//   console.log('══════════════════════════════════════════════════');
//   console.log('  📦 POSTMAN ENVIRONMENT VARIABLES (JSON)');
//   console.log('══════════════════════════════════════════════════\n');

//   const postmanVars = {
//     baseUrl: 'http://localhost:3000',
//     token: authToken,
//     clinicId: clinic.id,
//     branchId: branch.id,
//     staffId: staffMember.id,
//     scheduleId: schedule.id,
//     leaveId: leave.id,
//   };

//   console.log(JSON.stringify(postmanVars, null, 2));

//   console.log('\n══════════════════════════════════════════════════');
//   console.log('  ✅ SEED COMPLETE — ready to run Postman collection');
//   console.log('══════════════════════════════════════════════════\n');

//   try {
//     await app.close();
//   } catch {}
//   process.exit(0);
// }

// seed().catch((err) => {
//   console.error('❌ Seed failed:', err);
//   process.exit(1);
// });
