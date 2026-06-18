import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';
import { CreatePrescriptionItemDto } from './dto/create-prescription_item.dto';
import { UpdatePrescriptionItemDto } from './dto/update-prescription_item.dto';

@Injectable()
export class PrescriptionItemRepository {
  constructor(
    @InjectRepository(PrescriptionItemEntity)
    private readonly repository: Repository<PrescriptionItemEntity>,
  ) {}

  async createMany(
    prescriptionId: string,
    items: CreatePrescriptionItemDto[],
  ): Promise<PrescriptionItemEntity[]> {
    const entities = items.map((item, index) =>
      this.repository.create({
        ...item,
        prescriptionId,
        sequenceNumber: item.sequenceNumber ?? index + 1,
        dispensedQty: 0,
        isDispensed: false,
      }),
    );
    return this.repository.save(entities);
  }

  async create(
    prescriptionId: string,
    dto: CreatePrescriptionItemDto,
  ): Promise<PrescriptionItemEntity> {
    const entity = this.repository.create({
      ...dto,
      prescriptionId,
      dispensedQty: 0,
      isDispensed: false,
    });
    return this.repository.save(entity);
  }

  async findByPrescription(
    prescriptionId: string,
  ): Promise<PrescriptionItemEntity[]> {
    return this.repository.find({
      where: { prescriptionId },
      order: { sequenceNumber: 'ASC' },
    });
  }

  async findOne(id: string): Promise<PrescriptionItemEntity> {
    const found = await this.repository.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Prescription item not found');
    return found;
  }

  async update(
    id: string,
    dto: UpdatePrescriptionItemDto,
  ): Promise<PrescriptionItemEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Prescription item not found');
  }
}
