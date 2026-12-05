import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SpecialtyPresetEntity } from './entity/specialty-preset.entity';
import { getRecordType } from './record-types';
import { validateData } from './record-types/engine';

const MAX_PER_TYPE = 30;

/** A doctor's favorites per record type. Only the doctor who saved them sees them. */
@Injectable()
export class SpecialtyPresetService {
  constructor(@InjectRepository(SpecialtyPresetEntity) private readonly repo: Repository<SpecialtyPresetEntity>) {}

  async list(userId: string, recordType: string) {
    const rows = await this.repo.find({ where: { userId, recordType }, order: { name: 'ASC' } });
    return rows.map(({ id, recordType: rt, name, data }) => ({ id, recordType: rt, name, data }));
  }

  async create(userId: string, dto: { recordType: string; name: string; data: Record<string, any> }) {
    const def = getRecordType(dto.recordType);
    if (!def) throw new BadRequestException('Unknown record type');
    // a favorite fills part of the form: only the values given must be valid
    const { data, errors } = validateData(def.fields, dto.data ?? {});
    const invalid = errors.filter((e) => e.message !== 'is required');
    if (invalid.length) {
      throw new BadRequestException({ message: 'Invalid values', errors: invalid.map((e) => ({ field: e.field, errors: [e.message] })) });
    }
    if (!Object.keys(data).length) throw new BadRequestException('Fill in at least one value');
    if ((await this.repo.count({ where: { userId, recordType: def.key } })) >= MAX_PER_TYPE) {
      throw new BadRequestException(`At most ${MAX_PER_TYPE} favorites per record type`);
    }
    const row = await this.repo.save(this.repo.create({ userId, recordType: def.key, name: dto.name.trim(), data }));
    return { id: row.id, recordType: row.recordType, name: row.name, data: row.data };
  }

  async remove(userId: string, id: string) {
    const row = await this.repo.findOne({ where: { id, userId } });
    if (!row) throw new NotFoundException('Favorite not found');
    await this.repo.delete({ id: row.id, userId });
    return { ok: true };
  }
}
