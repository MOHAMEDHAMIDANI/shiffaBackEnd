import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ALL_PRINT_FIELDS,
  PrintFieldKey,
} from '../entity/prescription_print_config_field.entity';

export class UpsertPrintFieldDto {
  @IsIn(ALL_PRINT_FIELDS)
  fieldKey: PrintFieldKey;

  @IsBoolean()
  isVisible: boolean;
}

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const ALLOWED_FONTS = ['Helvetica', 'Times-Roman', 'Courier'] as const;
const ALLOWED_HEADER_LAYOUTS = [
  'logo-right',
  'logo-left',
  'logo-center',
  'no-logo',
] as const;

export class CreatePrescriptionPrintConfigDto {
  @IsUUID()
  doctorId: string;

  @IsUUID()
  @IsOptional()
  clinicId?: string;

  /**
   * Primary accent color — must be a 6-digit hex (e.g. #0A6B52).
   */
  @IsOptional()
  @IsString()
  @Matches(HEX_COLOR_REGEX, {
    message: 'primaryColor must be a valid 6-digit hex color (e.g. #0A6B52)',
  })
  primaryColor?: string;

  /**
   * Secondary color for accentLight/accentMid — must be a 6-digit hex.
   */
  @IsOptional()
  @IsString()
  @Matches(HEX_COLOR_REGEX, {
    message: 'secondaryColor must be a valid 6-digit hex color (e.g. #9FD9C9)',
  })
  secondaryColor?: string;

  @IsBoolean()
  @IsOptional()
  showLogo?: boolean;

  /**
   * Uploaded logo CDN URL. Use the upload-logo endpoint to set this.
   * Pass null explicitly to clear the logo.
   */
  @IsOptional()
  @ValidateIf((o) => o.logoUrl !== null)
  @IsUrl()
  logoUrl?: string | null;

  /**
   * Font family for body text. Must be one of the PDFKit built-in families.
   */
  @IsOptional()
  @IsIn(ALLOWED_FONTS, {
    message: `fontFamily must be one of: ${ALLOWED_FONTS.join(', ')}`,
  })
  fontFamily?: string;

  /**
   * Logo position in the document header.
   */
  @IsOptional()
  @IsIn(ALLOWED_HEADER_LAYOUTS, {
    message: `headerLayout must be one of: ${ALLOWED_HEADER_LAYOUTS.join(', ')}`,
  })
  headerLayout?: string;

  /**
   * Custom footer line appended to all documents (max 200 chars).
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  footerText?: string;

  /**
   * Full-page letterhead background image URL.
   * Pass null explicitly to revert to white paper (no letterhead).
   */
  @IsOptional()
  @ValidateIf((o) => o.letterheadImageUrl !== null)
  @IsUrl()
  letterheadImageUrl?: string | null;

  /** Top margin clearance in mm (for pre-printed stationery). */
  @IsOptional()
  @IsNumber()
  headerMarginTop?: number;

  /** Bottom margin clearance in mm (for pre-printed stationery footer). */
  @IsOptional()
  @IsNumber()
  footerMarginBottom?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpsertPrintFieldDto)
  @IsOptional()
  fields?: UpsertPrintFieldDto[];
}
