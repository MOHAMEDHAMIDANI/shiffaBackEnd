import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CategoryEntity } from './entity/category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Injectable()
export class CategoryRepository {
    constructor(
        @InjectRepository(CategoryEntity)
        private readonly categoryRepository: Repository<CategoryEntity>
    ) { }
    async create(dto: CreateCategoryDto): Promise<CategoryEntity> {
        const entity = this.categoryRepository.create(dto as any);
        return this.categoryRepository.save(entity as any);
    }

    async findAll(): Promise<CategoryEntity[]> {
        return this.categoryRepository.find({ order: { createdAt: 'DESC' } });
    }

    async findOne(id: string): Promise<CategoryEntity> {
        const found = await this.categoryRepository.findOne({ where: { id } });
        if (!found) throw new NotFoundException('Category not found');
        return found;
    }

    async update(id: string, dto: UpdateCategoryDto): Promise<CategoryEntity> {
        const existing = await this.findOne(id);
        Object.assign(existing, dto);
        return this.categoryRepository.save(existing);
    }

    async remove(id: string): Promise<void> {
        const res = await this.categoryRepository.delete(id);
        if (!res.affected) throw new NotFoundException('Category not found');
    }
}
