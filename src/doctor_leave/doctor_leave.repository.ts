import { EntityRepository, Repository } from 'typeorm';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';

@EntityRepository(DoctorLeaveRequestEntity)
export class DoctorLeaveRepository extends Repository<DoctorLeaveRequestEntity> {}
