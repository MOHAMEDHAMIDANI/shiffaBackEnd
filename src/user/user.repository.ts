import { Injectable } from '@nestjs/common';
import { Repository } from 'typeorm';
import { UserEntity } from './entity/user.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { createUserDto } from 'src/auth/dto/auth.dto';
import { v4 as uuidv4 } from 'uuid';
@Injectable()
export class UserRepository {
    constructor(
        @InjectRepository(UserEntity)
        private readonly repository: Repository<UserEntity>
    ) { }

    async findOneById(id: string): Promise<UserEntity | null> {
        return this.repository.findOne({ where: { id } });
    }

    async findOneByPhoneNumber(phoneNumber: string): Promise<UserEntity | null> {
        return this.repository.findOne({ where: { phoneNumber } });
    }


    async findOneByFirsNameAndLastNameAndPhone(
        firstName: string,
        lastName: string,
        phoneNumber: string
    ): Promise<UserEntity | null> {
        return this.repository.findOne({
            where: {
                firstName,
                lastName,
                phoneNumber
            }
        });
    }

    async create(createUserDto: createUserDto): Promise<UserEntity> {
        const user = this.repository.create({
            id: uuidv4(),
            firstName: createUserDto.firstName,
            lastName: createUserDto.lastName,
            phoneNumber: createUserDto.phoneNumber,
            otp: createUserDto.otp,
            role: createUserDto.role,
        });
        return this.repository.save(user);
    }

    async update(id: string, attrs: Partial<UserEntity>): Promise<UserEntity> {
        const user = await this.findOneById(id);
        if (!user) {
            throw new Error('User not found');
        }
        Object.assign(user, attrs);
        return this.repository.save(user);
    }

    async delete(id: string): Promise<void> {
        await this.repository.softDelete(id);
    }
    async findAll(): Promise<UserEntity[]> {
        return this.repository.find();
    }
    async save(user: UserEntity): Promise<UserEntity> {
        return this.repository.save(user);
    }
}
