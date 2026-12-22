/** Retail Product Data Readiness — derived from commerce + evidence SSOT. */
import { commerceProducts, type CommerceProduct } from './product-commerce';
import { getEvidenceForProduct } from './product-evidence';

export interface ProductReadiness {
  productId: string;
  name: string;
  sku: string | null;
  priceUsd: number | null;
  dimensions: boolean;
  capacity: boolean;
  shipping: boolean;
  compatibility: boolean;
  price: boolean;
  evidence: boolean;
  readyForSale: boolean;
  score: number;
  missing: string[];
}

function readinessOf(product: CommerceProduct): ProductReadiness {
  const evidence = getEvidenceForProduct(product.productId);
  const checks = {
    dimensions: product.verification.dimensions === 'verified',
    capacity: product.verification.capacity === 'verified',
    shipping: product.verification.shipping === 'verified',
    compatibility: product.verification.compatibility === 'verified',
    price: product.verification.price === 'verified',
    evidence: evidence.length > 0,
  };
  const values = Object.values(checks);
  const score = Math.round((values.filter(Boolean).length / values.length) * 100);
  return {
    productId: product.productId,
    name: product.name,
    sku: product.retailSku ?? null,
    priceUsd: product.retail?.price.amount ?? null,
    ...checks,
    readyForSale: values.every(Boolean),
    score,
    missing: product.missingData,
  };
}

export function getRetailReadiness(): ProductReadiness[] {
  return commerceProducts
    .filter((product) => product.channel === 'retail')
    .map(readinessOf)
    .sort((a, b) => a.score - b.score);
}
