import {
  IsEnum,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsBoolean,
  IsString,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { notification_category } from 'src/common/enum/all.enum';

export class ListNotificationsQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number = 20;

  @IsOptional()
  @IsEnum(notification_category)
  category?: notification_category;

  /** Several categories at once (a filter group), comma-separated */
  @IsOptional()
  @Transform(({ value }) =>
    Array.isArray(value) ? value : String(value).split(',').filter(Boolean),
  )
  @IsEnum(notification_category, { each: true })
  categories?: notification_category[];

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsBoolean()
  // Query strings: "false" must stay false (Boolean("false") is true)
  @Transform(({ value }) => value === true || value === 'true')
  isRead?: boolean;
}
