import { Injectable } from '@nestjs/common';
import { CategoryEntity } from './entity/category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { CategoryRepository } from './category.repository';

@Injectable()
export class CategoryService {
  constructor(private readonly repository: CategoryRepository) {}

  async create(dto: CreateCategoryDto): Promise<CategoryEntity> {
    return this.repository.create(dto);
  }

  async findAll(): Promise<CategoryEntity[]> {
    return this.repository.findAll();
  }

  async findOne(id: string): Promise<CategoryEntity> {
    return this.repository.findOne(id);
  }

  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryEntity> {
    return this.repository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
