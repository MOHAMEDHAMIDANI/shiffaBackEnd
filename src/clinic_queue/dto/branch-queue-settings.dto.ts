import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  queue_dispatch_mode,
  queue_hold_behavior,
} from 'src/common/enum/all.enum';

class DisplayConfigDto {
  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  showDoctorName?: boolean;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  showEstimatedWait?: boolean;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  showQueueLength?: boolean;
}

export class UpdateBranchQueueSettingsDto {
  @ApiPropertyOptional({ enum: queue_hold_behavior })
  @IsEnum(queue_hold_behavior)
  @IsOptional()
  holdBehavior?: queue_hold_behavior;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  useSharedQueue?: boolean;

  @ApiPropertyOptional({ enum: queue_dispatch_mode })
  @IsEnum(queue_dispatch_mode)
  @IsOptional()
  dispatchMode?: queue_dispatch_mode;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  autoCallNext?: boolean;

  @ApiPropertyOptional()
  @IsInt()
  @IsOptional()
  maxQueueSize?: number | null;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  onlineJoinEnabled?: boolean;

  @ApiPropertyOptional({ type: DisplayConfigDto })
  @ValidateNested()
  @Type(() => DisplayConfigDto)
  @IsOptional()
  displayConfig?: DisplayConfigDto;
}
