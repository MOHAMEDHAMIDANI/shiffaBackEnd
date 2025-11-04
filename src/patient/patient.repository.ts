import { Repository } from "typeorm";
import { PatientEntity } from "./entity/patient.entity";
import { InjectRepository } from "@nestjs/typeorm";
import { Injectable } from "@nestjs/common";
import { role_type } from "src/common/enum/all.enum";
@Injectable()
export class patientRepository {
    constructor(@InjectRepository(PatientEntity) private readonly patientRepository: Repository<PatientEntity>
    ) { }
    async attachUserToPatient(user_id: string): Promise<void> {
        await this.patientRepository
            .createQueryBuilder()
            .insert()
            .into(PatientEntity)
            .values({ userId: user_id })
            .execute();
    }
}