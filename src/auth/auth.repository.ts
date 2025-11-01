import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Repository } from 'typeorm';


export class AuthRepository {
    constructor(@InjectRepository(UserEntity) private readonly UserRepository: Repository<UserEntity>,
        @InjectRepository(DoctorEntity) private readonly DoctorRepository: Repository<DoctorEntity>,
        @InjectRepository(ClinicOwnerEntity) private readonly ClinicOwnerRepository: Repository<ClinicOwnerEntity>,
    ) { }

    async name() {
        
    }
}
