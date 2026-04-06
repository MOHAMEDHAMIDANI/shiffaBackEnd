import { NestFactory } from '@nestjs/core';
import { AppModule } from 'src/app.module';
import { VisitService } from 'src/visit/visit.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const visitService = app.get(VisitService);
  const repo = (visitService as any).visitRepo;
  const raw = await repo.createQueryBuilder('v')
    .leftJoin('doctor', 'dr', 'dr.id = v.doctor_id')
    .leftJoin('user', 'u', 'u.id = dr.user_id')
    .leftJoin('clinic_branch', 'br', 'br.id = v.branch_id')
    .select([
        'v.id AS v_id',
        'dr.id AS dr_id',
        'u.firstName AS u_firstName',
        'br.address AS br_address'
    ])
    .limit(1)
    .getRawMany();
    
  console.log("RAW RESULTS:");
  console.log(raw);
  process.exit(0);
}
bootstrap();
