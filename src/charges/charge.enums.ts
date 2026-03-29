export enum ChargeType {
  CONSULTATION = 'consultation',
  PROCEDURE = 'procedure',
  HOSPITALIZATION = 'hospitalization',
  LAB = 'lab',
  RADIOLOGY = 'radiology',
  PHARMACY = 'pharmacy',
  OTHER = 'other',
}

export enum ChargeStatus {
  PENDING = 'pending',
  PAID = 'paid',
  PARTIALLY_PAID = 'partially_paid',
  CANCELED = 'canceled',
}

export enum PaymentMethod {
  CASH = 'cash',
  BANK_TRANSFER = 'bank_transfer',
  CHECK = 'check',
  OTHER = 'other',
}
