import { Repository } from 'typeorm';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';


export class DoctorLeaveRepository {
    constructor(
        private readonly doctorLeaveRepository: Repository<DoctorLeaveRequestEntity>,
    ) { }
}
