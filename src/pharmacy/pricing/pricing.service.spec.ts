import { PricingService, deriveRegulation, roundPriceCents } from './pricing.service';
import { PriceMode } from '../products/entity/pharmacy-product.entity';
import { PriceRounding } from '../settings/pharmacy-settings.entity';

describe('PricingService', () => {
  const svc = new PricingService();
  const settings = { shpAmount: 30, defaultMarginRate: 25, priceRounding: PriceRounding.NONE };
  const base = {
    priceMode: PriceMode.PPA_SHP,
    ppa: 250.5,
    shp: null,
    salePrice: 0,
    averageCost: 100,
    purchasePriceHT: 100,
    marginRate: null,
    tvaRate: 0,
  };

  it('PPA_SHP = PPA + pharmacy SHP', () => {
    expect(svc.computeSalePrice(base, settings)).toBe(280.5);
  });

  it('PPA_SHP prefers the lot sticker PPA and the product SHP override', () => {
    expect(svc.computeSalePrice({ ...base, shp: 20 }, settings, { ppaOnBox: 260 })).toBe(280);
  });

  it('PPA_SHP falls back to salePrice when no PPA is known', () => {
    expect(svc.computeSalePrice({ ...base, ppa: null, salePrice: 99 }, settings)).toBe(99);
  });

  it('MARGIN = cost × (1+margin) × (1+TVA), rounded up', () => {
    const p = { ...base, priceMode: PriceMode.MARGIN, marginRate: 30, tvaRate: 19, averageCost: 100 };
    expect(svc.computeSalePrice(p, settings)).toBe(154.7);
    expect(svc.computeSalePrice(p, { ...settings, priceRounding: PriceRounding.FIVE })).toBe(155);
    expect(svc.computeSalePrice(p, { ...settings, priceRounding: PriceRounding.TEN })).toBe(160);
  });

  it('MARGIN uses the pharmacy default margin when the product has none', () => {
    const p = { ...base, priceMode: PriceMode.MARGIN, averageCost: 200 };
    expect(svc.computeSalePrice(p, settings)).toBe(250);
  });

  it('MANUAL keeps the stored price', () => {
    expect(svc.computeSalePrice({ ...base, priceMode: PriceMode.MANUAL, salePrice: 42 }, settings)).toBe(42);
  });

  it('weighted average cost (PMP)', () => {
    expect(svc.weightedAverageCost(10, 100, 10, 120)).toBe(110);
    expect(svc.weightedAverageCost(0, 0, 5, 80)).toBe(80);
    expect(svc.weightedAverageCost(-2, 50, 4, 60)).toBe(60); // negative stock ignored
  });

  it('roundPriceCents never rounds down', () => {
    expect(roundPriceCents(15001, PriceRounding.ONE)).toBe(15100);
    expect(roundPriceCents(15000, PriceRounding.ONE)).toBe(15000);
  });

  it('deriveRegulation from liste_toxico', () => {
    expect(deriveRegulation(null)).toEqual({ requiresPrescription: false, isPsychotrope: false, psychotropeList: null });
    expect(deriveRegulation('Liste I')).toMatchObject({ requiresPrescription: true, isPsychotrope: false });
    expect(deriveRegulation('Stupéfiant')).toMatchObject({ requiresPrescription: true, isPsychotrope: true });
    expect(deriveRegulation('Psychotrope')).toMatchObject({ isPsychotrope: true, psychotropeList: 'Psychotrope' });
  });
});
