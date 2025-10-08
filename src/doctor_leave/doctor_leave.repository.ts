import { EntityRepository, Repository } from 'typeorm';
import { DoctorLeaveEntity } from './entity/doctor_leave.entity';

@EntityRepository(DoctorLeaveEntity)
export class DoctorLeaveRepository extends Repository<DoctorLeaveEntity> {}
