import { Repository } from "typeorm";
import { PatientEntity } from "./entity/patient.entity";
import { InjectRepository } from "@nestjs/typeorm";

export class patientRepository {
    constructor(@InjectRepository(PatientEntity) private readonly patientRepository: Repository<PatientEntity>
    ) { }
    async attachUserToPatient(userId: string): Promise<void> {
        await this.patientRepository
            .createQueryBuilder()
            .insert()
            .into(PatientEntity)
            .values({ userId })
            .execute();
    }
}