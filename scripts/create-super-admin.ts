/**
 * Create (or promote) the first platform SUPER_ADMIN.
 *
 *   npm run admin:create -- --email admin@example.com --phone 0550000000 --first Admin --last Shiffa
 *
 * If a user with that email exists it is promoted to SUPER_ADMIN; otherwise a
 * new account is created. The admin then signs in on /login with a one-time code.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../src/app.module';
import { UserEntity } from '../src/user/entity/user.entity';
import { role_type } from '../src/common/enum/all.enum';
import { ensurePatientProfile } from '../src/patient/ensure-patient-profile';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const phone = arg('phone')?.trim();
  if (!email) {
    console.error('Usage: --email <email> [--phone <phone>] [--first <name>] [--last <name>]');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const dataSource = app.get(DataSource);
  try {
    const repo = dataSource.getRepository(UserEntity);
    const existing = await repo.findOne({ where: { email } });
    if (existing) {
      await repo.update(existing.id, { role: role_type.SUPER_ADMIN, isActive: true });
      console.log(`Promoted ${email} to SUPER_ADMIN (${existing.id})`);
      return;
    }
    if (!phone) {
      console.error('No account with that email: --phone is required to create one');
      process.exit(1);
    }
    const user = await repo.save(
      repo.create({
        id: uuidv4(),
        email,
        phoneNumber: phone,
        firstName: arg('first') || 'Admin',
        lastName: arg('last') || 'Shiffa',
        role: role_type.SUPER_ADMIN,
        isActive: true,
      }),
    );
    await ensurePatientProfile(dataSource.manager, user);
    console.log(`Created SUPER_ADMIN ${email} (${user.id})`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
