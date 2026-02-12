/**
 * Notification System Test Seed
 *
 * Seeds EVERYTHING needed to test all notification endpoints:
 * - Finds existing user (or first active user)
 * - Sets email & phone for real delivery testing
 * - Notification preferences (all channels ON)
 * - Quiet hours (disabled for testing)
 * - Fake device token (push testing)
 * - Sample notifications
 * - JWT token printed for immediate API testing
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/seed-notification-test.ts
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

import { UserEntity } from '../src/user/entity/user.entity';
import { NotificationEntity } from '../src/notification/entity/notification.entity';
import { NotificationPreferenceEntity } from '../src/notification/entity/notification-preference.entity';
import { NotificationQuietHoursEntity } from '../src/notification/entity/notification-quiet-hours.entity';
import { UserDeviceEntity } from '../src/notification/entity/user-device.entity';

import {
  role_type,
  notification_category,
  notification_type,
  notification_priority,
  NotificationChannel,
  NotificationStatus,
  DevicePlatform,
} from '../src/common/enum/all.enum';

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const ds = app.get(DataSource);
  const jwt = app.get(JwtService);
  const config = app.get(ConfigService);

  console.log('🔔 Starting Notification Seed...\n');

  const userRepo = ds.getRepository(UserEntity);
  const notifRepo = ds.getRepository(NotificationEntity);
  const prefRepo = ds.getRepository(NotificationPreferenceEntity);
  const quietRepo = ds.getRepository(NotificationQuietHoursEntity);
  const deviceRepo = ds.getRepository(UserDeviceEntity);

  // ═══════════════════════════════════════════════════════════
  //  1. FIND TEST USER
  // ═══════════════════════════════════════════════════════════

  let user = await userRepo.findOne({ where: { email: 'doctor@example.com' } });
  if (!user) {
    user = await userRepo.findOne({ where: { email: 'owner@example.com' } });
  }
  if (!user) {
    user = await userRepo.findOne({ where: { isActive: true } });
  }

  if (!user) {
    console.error(
      '❌ No user found! Run the main seed script first: npx ts-node scripts/seed.ts',
    );
    await app.close();
    process.exit(1);
  }

  console.log(
    `📧 Using user: ${user.firstName} ${user.lastName} (${user.email})`,
  );
  console.log(`   ID: ${user.id}\n`);

  // Set email and phone for real delivery testing
  const testEmail = 'chemsoc16@gmail.com';
  const testPhone = '0553081189';
  console.log(`📬 Setting test email: ${testEmail}`);
  console.log(`📱 Setting test phone: ${testPhone}\n`);

  // Clear phone/email from other users to avoid unique constraint violations
  const placeholder = `seed_${Date.now()}`;
  await userRepo
    .createQueryBuilder()
    .update()
    .set({ phoneNumber: placeholder } as any)
    .where('"phoneNumber" = :phone AND id != :id', {
      phone: testPhone,
      id: user.id,
    })
    .execute();
  await userRepo
    .createQueryBuilder()
    .update()
    .set({ email: `${placeholder}@placeholder.local` } as any)
    .where('email = :email AND id != :id', { email: testEmail, id: user.id })
    .execute();

  await userRepo.update(user.id, {
    email: testEmail,
    phoneNumber: testPhone,
  } as any);
  user.email = testEmail;
  (user as any).phoneNumber = testPhone;

  // ═══════════════════════════════════════════════════════════
  //  2. NOTIFICATION PREFERENCES (all channels ON)
  // ═══════════════════════════════════════════════════════════

  const categoriesToSeed = [
    notification_category.APPOINTMENT_CONFIRMED,
    notification_category.APPOINTMENT_REMINDER,
    notification_category.APPOINTMENT_CANCELLED,
    notification_category.PRESCRIPTION_READY,
    notification_category.GENERAL_ALERT,
    notification_category.SECURITY_ALERT,
    notification_category.NEW_MESSAGE,
    notification_category.CLINIC_ANNOUNCEMENT,
  ];

  for (const category of categoriesToSeed) {
    const existing = await prefRepo.findOne({
      where: { userId: user.id, category },
    });

    if (!existing) {
      await prefRepo.save(
        prefRepo.create({
          userId: user.id,
          category,
          inAppEnabled: true,
          pushEnabled: true,
          emailEnabled: true,
          smsEnabled: true,
        }),
      );
      console.log(`  ✅ Preference: ${category} (all channels ON)`);
    } else {
      existing.emailEnabled = true;
      existing.inAppEnabled = true;
      existing.smsEnabled = true;
      existing.pushEnabled = true;
      await prefRepo.save(existing);
      console.log(`  ♻️  Preference: ${category} (updated: all channels ON)`);
    }
  }
  console.log('');

  // ═══════════════════════════════════════════════════════════
  //  3. QUIET HOURS (disabled for testing)
  // ═══════════════════════════════════════════════════════════

  let quietHours = await quietRepo.findOne({ where: { userId: user.id } });
  if (!quietHours) {
    quietHours = quietRepo.create({
      userId: user.id,
      enabled: false,
      startTime: '22:00',
      endTime: '07:00',
      timezone: 'Africa/Algiers',
    });
    await quietRepo.save(quietHours);
    console.log('✅ Quiet hours: disabled (so notifications go through)\n');
  } else {
    quietHours.enabled = false;
    await quietRepo.save(quietHours);
    console.log('♻️  Quiet hours: disabled for testing\n');
  }

  // ═══════════════════════════════════════════════════════════
  //  4. DEVICE TOKEN (fake, for push testing)
  // ═══════════════════════════════════════════════════════════

  const existingDevice = await deviceRepo.findOne({
    where: { userId: user.id, deviceName: 'Test Device' },
  });
  if (!existingDevice) {
    await deviceRepo.save(
      deviceRepo.create({
        userId: user.id,
        deviceToken: 'test-fcm-token-for-development',
        platform: DevicePlatform.ANDROID,
        deviceName: 'Test Device',
        isActive: true,
        lastUsedAt: new Date(),
      }),
    );
    console.log('✅ Device: Test Device (Android)\n');
  } else {
    console.log('♻️  Device: Test Device already exists\n');
  }

  // ═══════════════════════════════════════════════════════════
  //  5. SAMPLE NOTIFICATIONS
  // ═══════════════════════════════════════════════════════════

  const sampleNotifications = [
    {
      userId: user.id,
      type: notification_type.APPOINTMENT,
      category: notification_category.APPOINTMENT_CONFIRMED,
      title: 'Appointment Confirmed',
      message:
        'Your appointment with Dr. Ahmed on Feb 15 at 10:00 has been confirmed.',
      data: { appointmentId: 'sample-appt-1', doctorName: 'Dr. Ahmed' },
      isRead: false,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      priority: notification_priority.NORMAL,
    },
    {
      userId: user.id,
      type: notification_type.APPOINTMENT,
      category: notification_category.APPOINTMENT_REMINDER,
      title: 'Appointment Tomorrow',
      message:
        'Reminder: You have an appointment tomorrow at 10:00 with Dr. Ahmed.',
      data: { appointmentId: 'sample-appt-1', timeLeft: '24 hours' },
      isRead: false,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      priority: notification_priority.HIGH,
    },
    {
      userId: user.id,
      type: notification_type.SYSTEM,
      category: notification_category.PRESCRIPTION_READY,
      title: 'New Prescription',
      message: 'Dr. Ahmed has issued a new prescription for you. Check it now.',
      data: { prescriptionId: 'sample-rx-1' },
      isRead: false,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      priority: notification_priority.NORMAL,
    },
    {
      userId: user.id,
      type: notification_type.SYSTEM,
      category: notification_category.GENERAL_ALERT,
      title: 'Welcome to Shiffa',
      message:
        'Welcome! Your account is set up. Explore the app to manage your health.',
      data: {},
      isRead: true,
      readAt: new Date(),
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      priority: notification_priority.LOW,
    },
    {
      userId: user.id,
      type: notification_type.SYSTEM,
      category: notification_category.SECURITY_ALERT,
      title: 'New Login Detected',
      message:
        "A new login was detected from Chrome on Windows. If this wasn't you, change your password.",
      data: { device: 'Chrome on Windows', ip: '41.200.xx.xx' },
      isRead: false,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      priority: notification_priority.HIGH,
    },
  ];

  let created = 0;
  for (const notif of sampleNotifications) {
    const entity = notifRepo.create(notif as any);
    await notifRepo.save(entity);
    created++;
  }
  console.log(`✅ Created ${created} sample notifications\n`);

  // ═══════════════════════════════════════════════════════════
  //  6. JWT TOKEN
  // ═══════════════════════════════════════════════════════════

  const secret = config.get<string>('ACCESS_TOKEN_SECRET');

  const authToken = jwt.sign(
    {
      sub: user.id,
      role: (user as any).role || role_type.PATIENT,
      phoneNumber: testPhone,
      email: testEmail,
    },
    { secret, expiresIn: '7d' },
  );

  // ═══════════════════════════════════════════════════════════
  //  PRINT RESULTS
  // ═══════════════════════════════════════════════════════════

  const totalNotifs = await notifRepo.count({ where: { userId: user.id } });
  const unreadCount = await notifRepo.count({
    where: { userId: user.id, isRead: false },
  });
  const prefs = await prefRepo.count({ where: { userId: user.id } });

  console.log('══════════════════════════════════════════════════');
  console.log('  📋 SEED IDs (copy these for API testing)');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`USER_ID             = ${user.id}`);
  console.log(`USER_EMAIL          = ${testEmail}`);
  console.log(`USER_PHONE          = ${testPhone}`);
  console.log(
    `NOTIFICATIONS       = ${totalNotifs} total, ${unreadCount} unread`,
  );
  console.log(`PREFERENCES         = ${prefs} categories configured`);
  console.log(`QUIET_HOURS         = disabled`);

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🔑 JWT TOKEN (valid 7 days)');
  console.log('══════════════════════════════════════════════════\n');

  console.log(`AUTH_TOKEN (role: ${(user as any).role || 'PATIENT'}):`);
  console.log(`${authToken}\n`);

  // ═══════════════════════════════════════════════════════════
  //  POSTMAN VARIABLES (JSON)
  // ═══════════════════════════════════════════════════════════

  console.log('══════════════════════════════════════════════════');
  console.log('  📦 POSTMAN VARIABLES (JSON)');
  console.log('══════════════════════════════════════════════════\n');

  const postmanVars = {
    baseUrl: 'http://localhost:3000',
    authToken,
    userId: user.id,
  };

  console.log(JSON.stringify(postmanVars, null, 2));

  // ═══════════════════════════════════════════════════════════
  //  CURL EXAMPLES
  // ═══════════════════════════════════════════════════════════

  const baseUrl = 'http://localhost:3000';

  console.log('\n══════════════════════════════════════════════════');
  console.log('  🧪 READY-TO-USE CURL COMMANDS');
  console.log('══════════════════════════════════════════════════\n');

  console.log('─── 1. TEST IN-APP NOTIFICATION ──────────────────');
  console.log(`curl -X POST ${baseUrl}/notifications/test \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}" \\`);
  console.log(
    `  -d '{"title":"Test In-App","message":"Hello from Shiffa!","channels":["IN_APP"]}'`,
  );
  console.log('');

  console.log('─── 2. TEST EMAIL NOTIFICATION ───────────────────');
  console.log(`curl -X POST ${baseUrl}/notifications/test \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}" \\`);
  console.log(
    `  -d '{"title":"Email Test","message":"Check your inbox!","channels":["EMAIL"]}'`,
  );
  console.log('');

  console.log('─── 3. TEST SMS NOTIFICATION ─────────────────────');
  console.log(`curl -X POST ${baseUrl}/notifications/test \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}" \\`);
  console.log(
    `  -d '{"title":"SMS Test","message":"Check your phone!","channels":["SMS"]}'`,
  );
  console.log('');

  console.log('─── 4. TEST ALL CHANNELS ─────────────────────────');
  console.log(`curl -X POST ${baseUrl}/notifications/test \\`);
  console.log(`  -H "Content-Type: application/json" \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}" \\`);
  console.log(
    `  -d '{"title":"Full Test","message":"All channels!","channels":["IN_APP","EMAIL","SMS","PUSH"]}'`,
  );
  console.log('');

  console.log('─── 5. LIST NOTIFICATIONS ────────────────────────');
  console.log(`curl ${baseUrl}/notifications?page=1&limit=10 \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}"`);
  console.log('');

  console.log('─── 6. GET UNREAD COUNT ──────────────────────────');
  console.log(`curl ${baseUrl}/notifications/unread-count \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}"`);
  console.log('');

  console.log('─── 7. GET PREFERENCES ──────────────────────────');
  console.log(`curl ${baseUrl}/notifications/preferences \\`);
  console.log(`  -H "Authorization: Bearer ${authToken}"`);
  console.log('');

  console.log('══════════════════════════════════════════════════');
  console.log('  ✅ SEED COMPLETE — ready to run Postman tests');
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
