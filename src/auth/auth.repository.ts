import { EntityRepository, Repository } from 'typeorm';
import { AuthEntity } from './entity/auth.entity';

@EntityRepository(AuthEntity)
export class AuthRepository extends Repository<AuthEntity> {}
