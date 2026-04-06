import { NestFactory } from '@nestjs/core';
import { AppModule } from 'src/app.module';
import { VisitService } from 'src/visit/visit.service';
import { InpatientService } from 'src/inpatient/inpatient.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const visitService = app.get(VisitService);
  const inpatientService = app.get(InpatientService);
  
  // Get a clinic ID first
  const repo = (visitService as any).visitRepo;
  const firstVisit = await repo.createQueryBuilder('v').limit(1).getOne();
  
  if (!firstVisit) {
    console.log("No visits found in DB.");
    process.exit(0);
  }

  const clinicId = firstVisit.clinicId;
  const patientId = firstVisit.patientId;

  console.log(`Testing with ClinicID: ${clinicId}, PatientID: ${patientId}`);

  console.log("\n--- TESTING VISITS ---");
  const visits = await visitService.findAll(clinicId, { patientId });
  console.log("Visit count:", visits.data?.length);
  if (visits.data?.length > 0) {
    console.log("First visit sample info:", {
      id: visits.data[0].id,
      patientId: visits.data[0].patientId,
      branchId: visits.data[0].branchId,
      doctor: visits.data[0].doctor,
      branch: visits.data[0].branch,
      date: visits.data[0].createdAt
    });
  }

  console.log("\n--- TESTING INPATIENT ---");
  const admissions = await inpatientService.findAll(clinicId, patientId);
  console.log("Admission count:", admissions.length);
  if (admissions.length > 0) {
    console.log("First admission sample info:", {
      id: admissions[0].id,
      patientId: admissions[0].patientId,
      doctor: admissions[0].doctor,
      branch: admissions[0].branch,
      date: admissions[0].createdAt
    });
  }

  process.exit(0);
}
bootstrap();
