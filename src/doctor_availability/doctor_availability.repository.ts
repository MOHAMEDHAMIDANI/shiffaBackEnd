import { Repository } from 'typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';


export class DoctorAvailabilityRepository {
    constructor(
        private readonly doctorAvailabilityRepository: Repository<DoctorAvailabilityEntity>,
    ) { }
}
