/**
 * Shipping quote rules — no invented production rates.
 *
 * `DEFAULT_SHIPPING_RATES` is intentionally empty: until commercial rates are
 * agreed, every quote returns `quoteRequired` instead of a made-up price.
 * Supply rates through the SHIPPING_RATES_JSON worker variable (see
 * workers/commerce-worker/wrangler.toml) or add reviewed rates here.
 */
import { commerceProducts, getCommerceProduct } from './product-commerce';

export interface ShippingRate {
  id: string;
  countries: string[];
  baseCents: number;
  perKgCents: number;
  minDays: number;
  maxDays: number;
  freeThresholdCents?: number;
}

export interface ShippingQuoteInput {
  countryCode: string;
  weightKg: number;
  subtotalCents: number;
  rates?: ShippingRate[];
}

export interface ShippingQuote {
  available: boolean;
  quoteRequired: boolean;
  amountCents: number;
  zone: string;
  minDays: number | null;
  maxDays: number | null;
  reason: string;
}

export const DEFAULT_SHIPPING_RATES: ShippingRate[] = [];

export function parseShippingRates(raw: string | undefined): ShippingRate[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const rates: ShippingRate[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const row = entry as Record<string, unknown>;
      const countries = Array.isArray(row.countries)
        ? row.countries.filter((value): value is string => typeof value === 'string').map((value) => value.toUpperCase())
        : [];
      const baseCents = Number(row.baseCents);
      const perKgCents = Number(row.perKgCents);
      if (!row.id || typeof row.id !== 'string' || countries.length === 0) continue;
      if (!Number.isInteger(baseCents) || baseCents < 0 || !Number.isInteger(perKgCents) || perKgCents < 0) continue;
      rates.push({
        id: row.id,
        countries,
        baseCents,
        perKgCents,
        minDays: Number.isInteger(Number(row.minDays)) ? Number(row.minDays) : 0,
        maxDays: Number.isInteger(Number(row.maxDays)) ? Number(row.maxDays) : 0,
        freeThresholdCents:
          Number.isInteger(Number(row.freeThresholdCents)) && Number(row.freeThresholdCents) > 0
            ? Number(row.freeThresholdCents)
            : undefined,
      });
    }
    return rates;
  } catch {
    return [];
  }
}

export function quoteShipping(input: ShippingQuoteInput): ShippingQuote {
  const countryCode = input.countryCode.trim().toUpperCase();
  const rates = input.rates ?? DEFAULT_SHIPPING_RATES;
  const rate = rates.find((candidate) => candidate.countries.includes(countryCode) || candidate.countries.includes('*'));
  if (!rate) {
    return {
      available: false,
      quoteRequired: true,
      amountCents: 0,
      zone: '',
      minDays: null,
      maxDays: null,
      reason: 'no_rate',
    };
  }
  if (!(input.weightKg > 0)) {
    return {
      available: false,
      quoteRequired: true,
      amountCents: 0,
      zone: rate.id,
      minDays: rate.minDays,
      maxDays: rate.maxDays,
      reason: 'weight_unknown',
    };
  }
  const amountCents =
    rate.freeThresholdCents && input.subtotalCents >= rate.freeThresholdCents
      ? 0
      : rate.baseCents + Math.ceil(input.weightKg) * rate.perKgCents;
  return {
    available: true,
    quoteRequired: false,
    amountCents,
    zone: rate.id,
    minDays: rate.minDays,
    maxDays: rate.maxDays,
    reason: '',
  };
}

/** Sum packed weight for cart items; null when any product lacks a packed weight. */
export function cartShippingWeightKg(items: Array<{ sku: string; quantity: number }>): number | null {
  let total = 0;
  for (const item of items) {
    const product =
      commerceProducts.find((candidate) => candidate.retailSku === item.sku) ?? getCommerceProduct(item.sku);
    const weight = product?.shipping.packedWeightKg;
    if (!weight || weight <= 0) return null;
    total += weight * item.quantity;
  }
  return total;
}
