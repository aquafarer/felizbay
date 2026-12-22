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
  /** Optional maximum chargeable weight; heavier carts require a manual quote. */
  maxWeightKg?: number;
  /** Optional ISO date when this reviewed rate expires. */
  validUntil?: string;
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
    const seenCountries = new Set<string>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const row = entry as Record<string, unknown>;
      const countries = Array.isArray(row.countries)
        ? [
            ...new Set(
              row.countries
                .filter((value): value is string => typeof value === 'string')
                .map((value) => value.toUpperCase())
                .filter((value) => /^[A-Z]{2}$/.test(value) || value === '*')
            ),
          ]
        : [];
      const baseCents = Number(row.baseCents);
      const perKgCents = Number(row.perKgCents);
      const minDays = Number(row.minDays);
      const maxDays = Number(row.maxDays);
      if (!row.id || typeof row.id !== 'string' || countries.length === 0) continue;
      if (!Number.isInteger(baseCents) || baseCents < 0 || !Number.isInteger(perKgCents) || perKgCents < 0) continue;
      if (!Number.isInteger(minDays) || minDays <= 0 || !Number.isInteger(maxDays) || maxDays < minDays) continue;
      if (countries.every((country) => country !== '*' && seenCountries.has(country))) continue;
      for (const country of countries) if (country !== '*') seenCountries.add(country);
      rates.push({
        id: row.id,
        countries,
        baseCents,
        perKgCents,
        minDays,
        maxDays,
        freeThresholdCents:
          Number.isInteger(Number(row.freeThresholdCents)) && Number(row.freeThresholdCents) > 0
            ? Number(row.freeThresholdCents)
            : undefined,
        maxWeightKg:
          Number.isFinite(Number(row.maxWeightKg)) && Number(row.maxWeightKg) > 0
            ? Number(row.maxWeightKg)
            : undefined,
        validUntil: typeof row.validUntil === 'string' && !Number.isNaN(Date.parse(row.validUntil)) ? row.validUntil : undefined,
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
  if (rate.validUntil && Date.now() > Date.parse(rate.validUntil)) {
    return {
      available: false,
      quoteRequired: true,
      amountCents: 0,
      zone: rate.id,
      minDays: rate.minDays,
      maxDays: rate.maxDays,
      reason: 'rate_expired',
    };
  }
  if (rate.maxWeightKg && input.weightKg > rate.maxWeightKg) {
    return {
      available: false,
      quoteRequired: true,
      amountCents: 0,
      zone: rate.id,
      minDays: rate.minDays,
      maxDays: rate.maxDays,
      reason: 'over_weight',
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
