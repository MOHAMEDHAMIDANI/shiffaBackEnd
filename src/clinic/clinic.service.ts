import { Injectable } from '@nestjs/common';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { ClinicRepository } from './clinic.repository';

@Injectable()
export class ClinicService {
  constructor(private readonly repository: ClinicRepository) {}

  async create(createClinicDto: CreateClinicDto): Promise<ClinicEntity> {
    return this.repository.create(createClinicDto);
  }

  async findAll(): Promise<ClinicEntity[]> {
    return this.repository.findAll();
  }

  async findOne(id: string): Promise<ClinicEntity> {
    return this.repository.findOne(id);
  }

  async update(id: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
    return this.repository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
