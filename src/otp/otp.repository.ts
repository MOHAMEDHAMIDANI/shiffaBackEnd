import { EntityRepository, Repository } from 'typeorm';
import { OtpEntity } from './entity/otp.entity';

@EntityRepository(OtpEntity)
export class OtpRepository extends Repository<OtpEntity> {}
