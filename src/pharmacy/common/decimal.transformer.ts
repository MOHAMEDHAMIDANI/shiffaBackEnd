import { ValueTransformer } from 'typeorm';

/**
 * Postgres returns `decimal` columns as strings. This transformer exposes them
 * as numbers in entities. Do money arithmetic in integer centimes (see toCents).
 */
export const decimalTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? value : Number(value),
};

export const toCents = (amount: number): number => Math.round(amount * 100);
export const fromCents = (cents: number): number => cents / 100;
