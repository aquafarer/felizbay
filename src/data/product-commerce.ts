/**
 * Retail / wholesale commerce view — the single source for purchasable data.
 *
 * `product-commerce.json` holds only structured commerce facts (price, SKU,
 * dimensions, packing, inventory, verification status). Marketing copy stays in
 * `products.ts`, factory specifications stay in `pool-catalog.ts`, and MDX
 * frontmatter stays the page-level source for display copy.
 *
 * Rules enforced by scripts/validate-product-data.ts:
 * - retail price and factory FOB price never share a field;
 * - a missing value stays missing (`verified: 'pending'` + `missingData`);
 * - the Stripe checkout catalog and the merchant feed read this file, so a
 *   price change has exactly one source.
 */
import commerceData from './product-commerce.json';

export type CommerceChannel = 'retail' | 'wholesale';
export type VerificationStatus = 'verified' | 'pending' | 'not_applicable';

export interface Money {
  amount: number;
  currency: 'USD';
}

export interface RetailOffer {
  price: Money;
  enabled: boolean;
  note?: string;
}

export interface WholesaleReference {
  fobFromUsd?: number;
  incoterm?: string;
  priceBasis?: string;
}

export interface ProductDimensions {
  outerDiameterM?: number;
  outerLengthM?: number;
  outerWidthM?: number;
  innerDiameterM?: number;
  innerLengthM?: number;
  innerWidthM?: number;
  heightM?: number;
  wallThicknessCm?: number;
}

export interface ProductCapacity {
  recommendedFillHeightM?: number;
  waterVolumeL?: number;
  filledWeightKg?: number;
}

export interface ProductShipping {
  packedLengthCm?: number;
  packedWidthCm?: number;
  packedHeightCm?: number;
  packedWeightKg?: number;
}

export interface ProductInventory {
  tracked: boolean;
  inStock: boolean;
  quantity?: number;
}

export interface ProductVerification {
  price: VerificationStatus;
  dimensions: VerificationStatus;
  capacity: VerificationStatus;
  shipping: VerificationStatus;
  compatibility: VerificationStatus;
}

export interface CommerceProduct {
  productId: string;
  slug: string;
  name: string;
  channel: CommerceChannel;
  retailSku?: string;
  checkoutName?: string;
  factorySeriesIds: string[];
  factoryModelIds: string[];
  image: string;
  retail?: RetailOffer;
  wholesale?: WholesaleReference;
  dimensions: ProductDimensions;
  capacity: ProductCapacity;
  shipping: ProductShipping;
  inventory: ProductInventory;
  includedAccessories: string[];
  compatibleEquipment: string[];
  verification: ProductVerification;
  verified: VerificationStatus;
  missingData: string[];
}

export interface CheckoutCatalogEntry {
  productId: string;
  name: string;
  slug: string;
  unitAmount: number;
  currency: string;
  image: string;
}

export const commerceProducts: readonly CommerceProduct[] = (
  commerceData as unknown as { products: CommerceProduct[] }
).products;

/** Retail products with basic display data, regardless of checkout readiness. */
export const retailProducts: readonly CommerceProduct[] = commerceProducts.filter(
  (product) => product.channel === 'retail'
);

/**
 * Strict online-checkout gate. `retail.enabled` alone is not enough: price,
 * dimensions, capacity and shipping must all be verified, and the product-level
 * status must be verified. Keep this in sync with scripts/validate-product-data.ts.
 */
export function isRetailPurchasable(product: CommerceProduct): boolean {
  if (product.channel !== 'retail') return false;
  if (product.retail?.enabled !== true) return false;
  if (!product.retailSku) return false;
  if (product.verified !== 'verified') return false;
  const requiredGroups = ['price', 'dimensions', 'capacity', 'shipping'] as const;
  return requiredGroups.every((group) => product.verification[group] === 'verified');
}

/** Retail products explicitly enabled and fully verified for single-piece checkout. */
export const checkoutProducts: readonly CommerceProduct[] = retailProducts.filter(isRetailPurchasable);

/**
 * Catalog consumed by functions/api/checkout.ts and the merchant feed.
 * Price is stored in USD dollars in JSON and converted to the smallest unit
 * (cents) exactly once, here.
 */
export const CHECKOUT_CATALOG: Record<string, CheckoutCatalogEntry> = Object.fromEntries(
  checkoutProducts.map((product) => {
    const sku = product.retailSku as string;
    const offer = product.retail as RetailOffer;
    return [
      sku,
      {
        productId: product.productId,
        name: product.checkoutName ?? product.name,
        slug: product.slug,
        unitAmount: Math.round(offer.price.amount * 100),
        currency: offer.price.currency.toLowerCase(),
        image: product.image,
      },
    ];
  })
);

export function getCommerceProduct(productId: string): CommerceProduct | undefined {
  return commerceProducts.find((product) => product.productId === productId);
}
