import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { ClinicOwnerEntity } from "./entity/clinic_owner.entity";

@Injectable()
export class ClinicOwnerRepository {
    constructor(@InjectRepository(ClinicOwnerEntity) private readonly clinicOwnerRepository: Repository<ClinicOwnerEntity>) {}
}