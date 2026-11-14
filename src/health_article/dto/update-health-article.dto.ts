import { PartialType } from '@nestjs/mapped-types';
import { CreateHealthArticleDto } from './create-health-article.dto';

export class UpdateHealthArticleDto extends PartialType(CreateHealthArticleDto) {}
