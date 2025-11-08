import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { ClinicBranchEntity } from "./entity/clinic_branch.entity";
import { CreateBranchDto } from "./dto/create-clinic_branch.dto";
import { ClinicEntity } from "src/clinic/entity/clinic.entity";
import { v4 as uuidv4 } from 'uuid';
import { UpdateClinicBranchDto } from "./dto/update-clinic_branch.dto";


@Injectable()
export class ClinicBranchRepository {
    constructor(
        @InjectRepository(ClinicBranchEntity)
        private readonly clinicBranchRepository: Repository<ClinicBranchEntity>,
    ) { }


    async createBranchAndAttachToAClinic(createBranchDto: CreateBranchDto , clinic : ClinicEntity , isMainBranch : boolean = false): Promise<ClinicBranchEntity> {
        const {address , acceptedInsurance ,openingTime , openDays, closingTime, appointmentDuration , commune , email , isActive , latitude , longitude , phoneNumber , wilaya , onlineBookingEnabled} = createBranchDto;
        const branch = this.clinicBranchRepository.create({ id : uuidv4() , clinicId : clinic.id , clinic , address , acceptedInsurance , appointmentDuration , commune , email , isActive , latitude , longitude , phoneNumber , wilaya , isMainBranch : isMainBranch , openingTime , openDays, closingTime , onlineBookingEnabled});
        return this.clinicBranchRepository.save(branch);
    }
    async updateBranch(branchId: string, updateBranchDto: UpdateClinicBranchDto): Promise<ClinicBranchEntity> {
        const existingBranch = await this.clinicBranchRepository.findOne({ where: { id: branchId } });
        if (!existingBranch) {
            throw new Error('Branch not found');
        }
        const {address , acceptedInsurance ,openingTime , openDays, closingTime, appointmentDuration , commune , email , isActive , latitude , longitude , phoneNumber , wilaya , onlineBookingEnabled} = updateBranchDto;
        Object.assign(existingBranch, {address , acceptedInsurance ,openingTime , openDays, closingTime, appointmentDuration , commune , email , isActive , latitude , longitude , phoneNumber , wilaya , onlineBookingEnabled});
        return this.clinicBranchRepository.save(existingBranch);
    }
    async removeBranch(branchId: string): Promise<boolean> {
        const res = await this.clinicBranchRepository.delete(branchId);
        if (!res.affected) throw new Error('Branch not found');
        return !!res.affected 
    }
}