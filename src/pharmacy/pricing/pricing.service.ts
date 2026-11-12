import { Injectable } from '@nestjs/common';
import { PriceMode } from '../products/entity/pharmacy-product.entity';
import { PriceRounding } from '../settings/pharmacy-settings.entity';

/**
 * Algerian pharmacy pricing (XpertPharm plan step 02 §4).
 *
 * ⚠ All rules are configurable per pharmacy and must be validated by a
 * practising pharmacist before go-live.
 *
 * All arithmetic is done in integer centimes.
 */

export interface PricingProduct {
  priceMode: PriceMode;
  ppa: number | null;
  shp: number | null;
  salePrice: number;
  averageCost: number;
  purchasePriceHT: number;
  marginRate: number | null;
  tvaRate: number;
}

export interface PricingSettings {
  shpAmount: number;
  defaultMarginRate: number;
  priceRounding: PriceRounding;
}

export interface PricingLot {
  ppaOnBox: number | null;
}

const cents = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);
const fromCents = (c: number) => c / 100;

const ROUNDING_STEP_CENTS: Record<PriceRounding, number> = {
  [PriceRounding.NONE]: 1,
  [PriceRounding.ONE]: 100,
  [PriceRounding.FIVE]: 500,
  [PriceRounding.TEN]: 1000,
};

/** Rounds up to the next step (pharmacies never round a price down). */
export function roundPriceCents(value: number, rounding: PriceRounding): number {
  const step = ROUNDING_STEP_CENTS[rounding] ?? 1;
  return Math.ceil(value / step) * step;
}

/**
 * Regulatory flags derived from the nomenclature's `liste_toxico` column.
 * Any list (I, II, …) → prescription only. Narcotic/psychotrope lists also
 * require a register entry on every dispensing.
 */
export function deriveRegulation(listeToxico?: string | null): {
  requiresPrescription: boolean;
  isPsychotrope: boolean;
  psychotropeList: string | null;
} {
  const raw = (listeToxico ?? '').trim();
  if (!raw || /^(non|aucune?|-|0|n\/a)$/i.test(raw)) {
    return { requiresPrescription: false, isPsychotrope: false, psychotropeList: null };
  }
  const isPsychotrope = /stup|psycho|tableau\s*b/i.test(raw);
  return {
    requiresPrescription: true,
    isPsychotrope,
    psychotropeList: isPsychotrope ? raw.slice(0, 30) : null,
  };
}

@Injectable()
export class PricingService {
  /** Counter price for one unit of a product (optionally for a specific lot). */
  computeSalePrice(
    product: PricingProduct,
    settings: PricingSettings,
    lot?: PricingLot | null,
  ): number {
    switch (product.priceMode) {
      case PriceMode.PPA_SHP: {
        const ppa = lot?.ppaOnBox ?? product.ppa;
        if (ppa === null || ppa === undefined) return product.salePrice;
        const shp = product.shp ?? settings.shpAmount;
        return fromCents(cents(ppa) + cents(shp));
      }
      case PriceMode.MARGIN: {
        const cost = product.averageCost || product.purchasePriceHT;
        const margin = product.marginRate ?? settings.defaultMarginRate;
        const raw = cents(cost) * (1 + margin / 100) * (1 + (product.tvaRate || 0) / 100);
        return fromCents(roundPriceCents(Math.round(raw), settings.priceRounding));
      }
      case PriceMode.MANUAL:
      default:
        return product.salePrice;
    }
  }

  /** Gross margin % on the selling price (HT), for display. */
  marginPercent(salePriceTTC: number, unitCost: number, tvaRate: number): number | null {
    const ht = salePriceTTC / (1 + (tvaRate || 0) / 100);
    if (ht <= 0) return null;
    return Math.round(((ht - unitCost) / ht) * 10000) / 100;
  }

  /** Weighted average cost (PMP) after receiving `inQty` units at `inCost`. */
  weightedAverageCost(oldQty: number, oldAvg: number, inQty: number, inCost: number): number {
    const total = Math.max(0, oldQty) + inQty;
    if (total <= 0) return inCost;
    const value = Math.max(0, oldQty) * oldAvg + inQty * inCost;
    return Math.round((value / total) * 10000) / 10000;
  }
}
