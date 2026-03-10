import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { QueueRepository } from './clinic_queue.repository';
import {
  CreatePriorityCategoryDto,
  UpdatePriorityCategoryDto,
} from './dto/priority-category.dto';
import { QueuePriorityCategoryEntity } from './entity/queue_priority_category.entity';

@Injectable()
export class QueuePriorityService {
  private readonly DEFAULT_PRIORITIES = [
    {
      name: 'Urgent',
      code: 'U',
      priorityScore: 1,
      color: '#FF0000',
      icon: 'alert-circle',
      isDefault: false,
      description: 'Urgent cases requiring immediate attention',
    },
    {
      name: 'High',
      code: 'H',
      priorityScore: 2,
      color: '#FF8C00',
      icon: 'arrow-up',
      isDefault: false,
      description: 'High priority patients (elderly, pregnant, disabled)',
    },
    {
      name: 'Normal',
      code: 'N',
      priorityScore: 3,
      color: '#4CAF50',
      icon: 'minus',
      isDefault: true,
      description: 'Standard priority for regular patients',
    },
    {
      name: 'Low',
      code: 'L',
      priorityScore: 4,
      color: '#2196F3',
      icon: 'arrow-down',
      isDefault: false,
      description: 'Low priority - follow-ups, prescription renewals',
    },
  ];

  constructor(private readonly queueRepo: QueueRepository) {}

  async create(
    dto: CreatePriorityCategoryDto,
  ): Promise<QueuePriorityCategoryEntity> {
    // Check if category with same clinic+code already exists
    const existing = await this.queueRepo.findPriorityCategoryByClinicAndCode(
      dto.clinicId,
      dto.code,
    );
    if (existing) {
      // Return existing instead of throwing error — idempotent behavior
      return existing;
    }

    // If setting as default, unset existing default
    if (dto.isDefault) {
      const defaultCat = await this.queueRepo.findDefaultPriorityCategory(
        dto.clinicId,
      );
      if (defaultCat) {
        await this.queueRepo.updatePriorityCategory(defaultCat.id, {
          isDefault: false,
        });
      }
    }

    return this.queueRepo.createPriorityCategory(dto);
  }

  async findAll(clinicId: string): Promise<QueuePriorityCategoryEntity[]> {
    let categories = await this.queueRepo.findPriorityCategories(clinicId);

    // Auto-seed default categories if none exist for this clinic
    if (categories.length === 0) {
      for (const priority of this.DEFAULT_PRIORITIES) {
        await this.queueRepo.createPriorityCategory({
          ...priority,
          clinicId,
          isActive: true,
        });
      }
      categories = await this.queueRepo.findPriorityCategories(clinicId);
    }

    return categories;
  }

  async findOne(id: string): Promise<QueuePriorityCategoryEntity> {
    const category = await this.queueRepo.findPriorityCategory(id);
    if (!category) throw new NotFoundException('Priority category not found');
    return category;
  }

  async update(
    id: string,
    dto: UpdatePriorityCategoryDto,
  ): Promise<QueuePriorityCategoryEntity> {
    const category = await this.findOne(id);

    // If setting as default, unset existing default
    if (dto.isDefault) {
      const existing = await this.queueRepo.findDefaultPriorityCategory(
        category.clinicId,
      );
      if (existing && existing.id !== id) {
        await this.queueRepo.updatePriorityCategory(existing.id, {
          isDefault: false,
        });
      }
    }

    return this.queueRepo.updatePriorityCategory(id, dto);
  }

  async remove(id: string): Promise<void> {
    const category = await this.findOne(id);
    if (category.isDefault) {
      throw new BadRequestException(
        'Cannot delete the default priority category. Set another as default first.',
      );
    }

    // Check if any tickets reference this category
    const ticketCount = await this.queueRepo.countTicketsByPriorityCategory(id);
    if (ticketCount > 0) {
      throw new ConflictException(
        `Cannot delete priority category: ${ticketCount} ticket(s) still reference it. Deactivate instead.`,
      );
    }

    await this.queueRepo.deletePriorityCategory(id);
  }
}
