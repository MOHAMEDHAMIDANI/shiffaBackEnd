import {
  IsUUID,
  IsOptional,
  IsString,
  IsNumber,
  IsEnum,
  IsPositive,
  Min,
  Max,
  IsBoolean,
  IsArray,
  ArrayMaxSize,
  ArrayMinSize,
  ValidateNested,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { payment_method, TaxType } from 'src/common/enum/all.enum';

export class CreateInvoiceDto {
  @IsOptional()
  @IsUUID()
  patientId?: string;

  /** Free-text name for walk-in patients not registered in the system. */
  @IsOptional()
  @IsString()
  patientName?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsUUID()
  corporateAccountId?: string;

  @IsOptional()
  @IsUUID()
  patientInsuranceId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPct?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  insuranceCoverage?: number;

  @IsOptional()
  @IsEnum(TaxType)
  taxType?: TaxType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @IsOptional()
  @IsBoolean()
  isTaxExempt?: boolean;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string; // Admin override
}

export class UpdateInvoiceDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPct?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  insuranceCoverage?: number;

  @IsOptional()
  @IsEnum(TaxType)
  taxType?: TaxType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @IsOptional()
  @IsBoolean()
  isTaxExempt?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsUUID()
  patientId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsUUID()
  corporateAccountId?: string;

  @IsOptional()
  @IsUUID()
  patientInsuranceId?: string;

  @IsOptional()
  @IsString()
  dueDate?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  /** Free-text name for walk-in patients not registered in the system. */
  @IsOptional()
  @IsString()
  patientName?: string;
}

export class AddInvoiceItemDto {
  @IsOptional()
  @IsUUID()
  priceListItemId?: string;

  @IsString()
  description: string;

  @IsNumber()
  @IsPositive()
  quantity: number;

  @IsNumber()
  @IsPositive()
  unitPrice: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPct?: number;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  sourceId?: string;
}

export class RecordPaymentDto {
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsEnum(payment_method)
  method?: payment_method;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  /** Cash handed over (≥ amount), for the change on the receipt. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  cashReceived?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  clientKey?: string;
}

export class PaymentLineDto {
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsEnum(payment_method)
  method?: payment_method;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cashReceived?: number;
}

/** Encaisser: finalize a draft if needed, then one or more payments (split), all or nothing. */
export class CollectDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => PaymentLineDto)
  payments: PaymentLineDto[];

  /** Same key sent twice (network retry, double tap): recorded once. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  clientKey?: string;
}

export class CancelPaymentDto {
  @IsString()
  @MaxLength(300)
  reason: string;
}

export class UpdatePriceListDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  serviceName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  serviceCode?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  specialty?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Confirm an act a doctor proposed. */
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}

export class NewActDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsNumber()
  @Min(0)
  price: number;

  /** Code of a common act (acts catalog) when the act came from a suggestion. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  specialty?: string;
}

/** A line on the consultation's invoice: an act of the tariff list, a new act, or (managers) a free line. */
export class VisitLineDto {
  @IsOptional()
  @IsUUID()
  priceListItemId?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(999)
  quantity?: number;

  /** New act (not in the list yet): added to the facility's list, then billed. */
  @IsOptional()
  @ValidateNested()
  @Type(() => NewActDto)
  newAct?: NewActDto;

  /** Precision appended to the act's name, e.g. the teeth ("dent 36"). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  detail?: string;

  /** Free line without an act: billing managers only. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}

export class VisitLineUpdateDto {
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(999)
  quantity?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPct?: number;
}

export class CreatePriceListDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsString()
  serviceName: string;

  @IsOptional()
  @IsString()
  serviceCode?: string;

  @IsNumber()
  @IsPositive()
  unitPrice: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  specialty?: string;
}

export class CreateInsuranceProviderDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactPhone?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultDiscountPct?: number;
}

export class CreateInsurancePlanDto {
  @IsString()
  name: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  coveragePct: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  maxCoverageAmount?: number;
}

export class CreateCorporateAccountDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPct?: number;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactPhone?: string;

  @IsOptional()
  @IsString()
  billingAddress?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

export class CreateRefundDto {
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsUUID()
  paymentId: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ApproveRefundDto {
  @IsOptional()
  @IsString()
  approvalNotes?: string;

  @IsOptional()
  @IsString()
  approverComments?: string;
}
