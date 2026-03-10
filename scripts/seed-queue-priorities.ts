import { DataSource } from 'typeorm';
import { QueuePriorityCategoryEntity } from '../src/clinic_queue/entity/queue_priority_category.entity';
import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
import * as dotenv from 'dotenv';

dotenv.config();

const DEFAULT_PRIORITIES = [
  {
    name: 'Urgent',
    code: 'U',
    priorityScore: 1,
    color: '#FF0000',
    icon: 'alert-circle',
    isDefault: false,
    description: 'Urgent cases requiring immediate attention',
  },
  {
    name: 'High',
    code: 'H',
    priorityScore: 2,
    color: '#FF8C00',
    icon: 'arrow-up',
    isDefault: false,
    description: 'High priority patients (elderly, pregnant, disabled)',
  },
  {
    name: 'Normal',
    code: 'N',
    priorityScore: 3,
    color: '#4CAF50',
    icon: 'minus',
    isDefault: true,
    description: 'Standard priority for regular patients',
  },
  {
    name: 'Low',
    code: 'L',
    priorityScore: 4,
    color: '#2196F3',
    icon: 'arrow-down',
    isDefault: false,
    description: 'Low priority - follow-ups, prescription renewals',
  },
];

async function seedQueuePriorities() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    username: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_NAME || 'shiffa',
    entities: [QueuePriorityCategoryEntity, ClinicEntity],
    synchronize: false,
  });

  await dataSource.initialize();
  console.log('Database connected');

  const clinicRepo = dataSource.getRepository(ClinicEntity);
  const priorityRepo = dataSource.getRepository(QueuePriorityCategoryEntity);

  const clinics = await clinicRepo.find();
  console.log(`Found ${clinics.length} clinics`);

  let created = 0;
  let skipped = 0;

  for (const clinic of clinics) {
    for (const priority of DEFAULT_PRIORITIES) {
      const existing = await priorityRepo.findOne({
        where: { clinicId: clinic.id, code: priority.code },
      });

      if (existing) {
        skipped++;
        continue;
      }

      const category = priorityRepo.create({
        ...priority,
        clinicId: clinic.id,
        isActive: true,
      });
      await priorityRepo.save(category);
      created++;
    }
    console.log(`✓ Clinic "${clinic.name}" — priorities seeded`);
  }

  console.log(
    `\nDone! Created: ${created}, Skipped (already exist): ${skipped}`,
  );
  await dataSource.destroy();
}

seedQueuePriorities().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
