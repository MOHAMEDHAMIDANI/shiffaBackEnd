import { NestFactory } from '@nestjs/core';
import { AppModule } from 'src/app.module';
import { VisitService } from 'src/visit/visit.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const visitService = app.get(VisitService);
  const repo = (visitService as any).visitRepo;
  
  const visits = await repo.createQueryBuilder('v')
    .select(['v.id', 'v.clinicId', 'v.branchId'])
    .limit(5)
    .getRawMany();
    
  console.log("VISIT TABLE DATA:");
  console.log(visits);
  
  const branches = await app.get('ClinicBranchRepository').createQueryBuilder('b')
    .select(['b.id', 'b.clinicId'])
    .limit(5)
    .getRawMany();
  console.log("\nBRANCH TABLE DATA:");
  console.log(branches);
  
  process.exit(0);
}
bootstrap();
