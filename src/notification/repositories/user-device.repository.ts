import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserDeviceEntity } from '../entity/user-device.entity';
import { RegisterDeviceDto } from '../dto/register-device.dto';

@Injectable()
export class UserDeviceRepository {
  constructor(
    @InjectRepository(UserDeviceEntity)
    private readonly repo: Repository<UserDeviceEntity>,
  ) {}

  async register(
    userId: string,
    dto: RegisterDeviceDto,
  ): Promise<UserDeviceEntity> {
    // Check if token already registered for this user
    const existing = await this.repo.findOne({
      where: { userId, deviceToken: dto.deviceToken },
    });

    if (existing) {
      existing.isActive = true;
      existing.lastUsedAt = new Date();
      existing.platform = dto.platform;
      if (dto.deviceName) existing.deviceName = dto.deviceName;
      return this.repo.save(existing);
    }

    const entity = this.repo.create({
      userId,
      deviceToken: dto.deviceToken,
      platform: dto.platform,
      deviceName: dto.deviceName,
      isActive: true,
      lastUsedAt: new Date(),
    });
    return this.repo.save(entity);
  }

  async unregister(userId: string, deviceId: string): Promise<void> {
    const device = await this.repo.findOne({
      where: { id: deviceId, userId },
    });
    if (!device) throw new NotFoundException('Device not found');
    device.isActive = false;
    await this.repo.save(device);
  }

  async findActiveByUser(userId: string): Promise<UserDeviceEntity[]> {
    return this.repo.find({
      where: { userId, isActive: true },
      order: { lastUsedAt: 'DESC' },
    });
  }

  async findAllByUser(userId: string): Promise<UserDeviceEntity[]> {
    return this.repo.find({
      where: { userId },
      order: { lastUsedAt: 'DESC' },
    });
  }

  async getActiveTokens(userId: string): Promise<string[]> {
    const devices = await this.repo.find({
      where: { userId, isActive: true },
      select: ['deviceToken'],
    });
    return devices.map((d) => d.deviceToken);
  }

  async deactivateToken(token: string): Promise<void> {
    await this.repo.update({ deviceToken: token }, { isActive: false });
  }

  async updateLastUsed(deviceToken: string): Promise<void> {
    await this.repo.update({ deviceToken }, { lastUsedAt: new Date() });
  }
}
