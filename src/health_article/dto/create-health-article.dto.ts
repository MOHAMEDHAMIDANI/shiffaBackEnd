import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsBoolean,
  IsInt,
  IsArray,
  MaxLength,
  Min,
  Max,
  IsDateString,
} from 'class-validator';
import { ArticleCategory, ArticleReadingLevel } from '../entity/health-article.entity';

export class CreateHealthArticleDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(300)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  subtitle?: string;

  @IsNotEmpty()
  @IsString()
  summary: string;

  @IsNotEmpty()
  @IsString()
  body: string;

  @IsEnum(ArticleCategory)
  category: ArticleCategory;

  @IsEnum(ArticleReadingLevel)
  readingLevel: ArticleReadingLevel;

  @IsNotEmpty()
  @IsString()
  @MaxLength(350)
  slug: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  translationGroupId?: string;

  @IsOptional()
  @IsString()
  coverImageUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  readingTimeMinutes?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}
