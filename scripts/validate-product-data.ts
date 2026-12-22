/**
 * Product data gate — validates the commerce SSOT against the page data.
 *
 * Run: npx tsx scripts/validate-product-data.ts
 *
 * Fails when:
 * - a retail SKU, price or currency drifts between product-commerce.json and
 *   the product MDX frontmatter;
 * - a retail product has no checkout entry, or a wholesale product carries one;
 * - a factory series/model id does not exist in pool-catalog.ts;
 * - a product id is missing from products.ts (or vice versa);
 * - a referenced image does not exist under public/;
 * - a `verified` product still has missing/core fields, or a `pending` product
 *   does not declare its missing values.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { products as marketingProducts } from '../src/data/products';
import { poolSeries } from '../src/data/pool-catalog';
import {
  CHECKOUT_CATALOG,
  checkoutProducts,
  commerceProducts,
  retailProducts,
  type CommerceProduct,
} from '../src/data/product-commerce';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors: string[] = [];
const warnings: string[] = [];

interface MdxFacts {
  sku?: string;
  image?: string;
  amount?: number;
  currency?: string;
  inStock: boolean;
  gallery: string[];
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

function readMdx(slug: string): MdxFacts | null {
  const file = path.join(ROOT, 'src/content/products', `${slug}.mdx`);
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, 'utf8');
  const end = raw.indexOf('---', 3);
  if (!raw.startsWith('---') || end === -1) return null;
  const fm = raw.slice(3, end);

  const pick = (key: string): string | undefined => {
    const match = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
    return match ? stripQuotes(match[1]) : undefined;
  };
  const priceBlock = fm.match(/^price:\n([\s\S]*?)(?=^\S)/m);
  const amountRaw = priceBlock ? priceBlock[1].match(/amount:\s*'?([^'\n]+)'?/) : null;
  const currencyRaw = priceBlock ? priceBlock[1].match(/currency:\s*([^\s\n]+)/) : null;
  const gallery = [...fm.matchAll(/^\s+- url:\s*(.+)$/gm)].map((match) => stripQuotes(match[1]));
  const inStock = pick('inStock');

  return {
    sku: pick('sku'),
    image: pick('image'),
    amount: amountRaw ? Number.parseFloat(amountRaw[1]) : undefined,
    currency: currencyRaw ? currencyRaw[1] : undefined,
    inStock: inStock === undefined ? true : inStock === 'true',
    gallery,
  };
}

function imageExists(image: string): boolean {
  if (!image.startsWith('/')) return false;
  return existsSync(path.join(ROOT, 'public', image.replace(/^\//, '')));
}

const seriesIds = new Set(poolSeries.map((series) => series.id));
const modelIds = new Set(poolSeries.flatMap((series) => series.items.map((item) => item.item)));
const marketingIds = new Set(marketingProducts.map((product) => product.id));
const seenProductIds = new Set<string>();
const seenSlugs = new Set<string>();
const seenSkus = new Set<string>();

function groupGaps(
  product: CommerceProduct
): Record<'dimensions' | 'capacity' | 'shipping' | 'price' | 'compatibility', string[]> {
  const dimensions = product.dimensions;
  const gaps: Record<'dimensions' | 'capacity' | 'shipping' | 'price' | 'compatibility', string[]> = {
    dimensions: [],
    capacity: [],
    shipping: [],
    price: [],
    compatibility: [],
  };

  const hasFootprint =
    dimensions.outerDiameterM !== undefined ||
    (dimensions.outerLengthM !== undefined && dimensions.outerWidthM !== undefined);
  if (!hasFootprint) gaps.dimensions.push('outerDimensions');
  if (dimensions.heightM === undefined) gaps.dimensions.push('heightM');

  if (product.capacity.waterVolumeL === undefined) gaps.capacity.push('waterVolumeL');
  if (product.capacity.filledWeightKg === undefined) gaps.capacity.push('filledWeightKg');

  if (product.shipping.packedWeightKg === undefined) gaps.shipping.push('packedWeightKg');
  if (
    product.shipping.packedLengthCm === undefined ||
    product.shipping.packedWidthCm === undefined ||
    product.shipping.packedHeightCm === undefined
  ) {
    gaps.shipping.push('packedDimensions');
  }

  if (product.channel === 'retail') {
    if (!product.retailSku) gaps.price.push('retailSku');
    if (!product.retail || !(product.retail.price.amount > 0)) gaps.price.push('retailPrice');
  } else if (product.verification.price === 'verified' && product.wholesale?.fobFromUsd === undefined) {
    gaps.price.push('fobFromUsd');
  }

  if (product.compatibleEquipment.length === 0) gaps.compatibility.push('compatibleEquipment');
  if (product.missingData.some((key) => key.toLowerCase().includes('heater'))) {
    gaps.compatibility.push('heaterModelCompatibility');
  }

  return gaps;
}

function checkVerifiedFields(product: CommerceProduct): void {
  const gaps = groupGaps(product);
  const groups = ['dimensions', 'capacity', 'shipping', 'price', 'compatibility'] as const;

  for (const group of groups) {
    const status = product.verification[group];
    if (status === 'verified' && gaps[group].length > 0) {
      errors.push(`${product.productId}: verification.${group}=verified but missing ${gaps[group].join(', ')}`);
    }
    if (status === 'pending' && gaps[group].length === 0) {
      warnings.push(`${product.productId}: verification.${group}=pending but no ${group} field is missing`);
    }
  }

  const anyPending = groups.some((group) => product.verification[group] === 'pending');
  if (product.verified === 'verified' && anyPending) {
    errors.push(`${product.productId}: verified product still has a pending field group`);
  }
  if (product.verified === 'pending' && !anyPending) {
    errors.push(`${product.productId}: pending product has no pending field group`);
  }
  if (product.verified === 'not_applicable' && groups.some((group) => product.verification[group] === 'verified')) {
    warnings.push(`${product.productId}: not_applicable product carries verified field groups`);
  }

  if (product.verified === 'pending' && product.missingData.length === 0) {
    errors.push(`${product.productId}: pending product must declare at least one missingData item`);
  }
  if (product.verified === 'verified' && product.missingData.length > 0) {
    errors.push(
      `${product.productId}: verified product still declares missingData (${product.missingData.join(', ')})`
    );
  }

  if (product.channel === 'retail') {
    for (const key of gaps.dimensions) {
      if (
        !product.missingData.includes(key) &&
        !(key === 'outerDimensions' && product.missingData.includes('outerDiameterM'))
      ) {
        warnings.push(`${product.productId}: pending retail product does not list ${key} in missingData`);
      }
    }
  }
}

for (const product of commerceProducts) {
  const label = product.productId;

  if (seenProductIds.has(product.productId)) errors.push(`${label}: duplicate productId`);
  if (seenSlugs.has(product.slug)) errors.push(`${label}: duplicate slug ${product.slug}`);
  seenProductIds.add(product.productId);
  seenSlugs.add(product.slug);

  if (!marketingIds.has(product.productId)) {
    errors.push(`${label}: productId not found in src/data/products.ts`);
  }
  if (product.slug !== product.productId) {
    warnings.push(`${label}: slug "${product.slug}" differs from productId`);
  }

  for (const seriesId of product.factorySeriesIds) {
    if (!seriesIds.has(seriesId)) errors.push(`${label}: unknown factory series "${seriesId}"`);
  }
  for (const modelId of product.factoryModelIds) {
    if (!modelIds.has(modelId)) errors.push(`${label}: unknown factory model "${modelId}"`);
  }

  if (!product.image || !imageExists(product.image)) {
    errors.push(`${label}: main image not found under public${product.image ? ` (${product.image})` : ''}`);
  }

  if (product.channel === 'retail') {
    if (!product.retailSku) errors.push(`${label}: retail product has no retailSku`);
    if (!product.retail) errors.push(`${label}: retail product has no retail offer`);
    if (product.wholesale && product.retail) {
      warnings.push(`${label}: carries both retail and wholesale pricing — keep them clearly separated in UI`);
    }
    if (product.retailSku) {
      if (seenSkus.has(product.retailSku)) errors.push(`${label}: duplicate retailSku ${product.retailSku}`);
      seenSkus.add(product.retailSku);
      if (!/^FZ-[A-Z0-9-]+$/.test(product.retailSku))
        errors.push(`${label}: retailSku "${product.retailSku}" has an unexpected format`);
    }
    if (product.retail) {
      if (product.retail.price.currency !== 'USD') errors.push(`${label}: retail currency must be USD`);
      if (!(product.retail.price.amount > 0)) errors.push(`${label}: retail price must be positive`);
      if (product.retail.enabled === true && product.verified !== 'verified') {
        errors.push(`${label}: retail enabled but product is not verified`);
      }
      if (product.retail.enabled === true) {
        for (const group of ['price', 'dimensions', 'capacity', 'shipping'] as const) {
          if (product.verification[group] !== 'verified') {
            errors.push(`${label}: retail enabled but verification.${group} is ${product.verification[group]}`);
          }
        }
      }
    }
  } else {
    if (product.retail || product.retailSku)
      errors.push(`${label}: wholesale product must not carry a retail offer or SKU`);
    if (!product.wholesale) warnings.push(`${label}: wholesale product has no published FOB reference`);
    if (product.wholesale?.fobFromUsd !== undefined && !(product.wholesale.fobFromUsd > 0)) {
      errors.push(`${label}: wholesale FOB must be positive`);
    }
  }

  const mdx = readMdx(product.slug);
  if (!mdx) {
    errors.push(`${label}: missing src/content/products/${product.slug}.mdx`);
    continue;
  }
  if (mdx.image && !imageExists(mdx.image)) errors.push(`${label}: MDX image not found (${mdx.image})`);
  for (const galleryImage of mdx.gallery) {
    if (!imageExists(galleryImage)) errors.push(`${label}: gallery image not found (${galleryImage})`);
  }
  if (mdx.inStock !== product.inventory.inStock) {
    errors.push(
      `${label}: MDX inStock=${mdx.inStock} differs from commerce inventory.inStock=${product.inventory.inStock}`
    );
  }

  if (product.channel === 'retail' && product.retail) {
    if (mdx.sku !== product.retailSku) {
      errors.push(
        `${label}: MDX sku "${mdx.sku ?? 'none'}" differs from commerce SKU "${product.retailSku ?? 'none'}"`
      );
    }
    if (mdx.amount === undefined || Number.isNaN(mdx.amount)) {
      errors.push(`${label}: MDX retail price is missing or invalid`);
    } else if (Math.round(mdx.amount * 100) !== Math.round(product.retail.price.amount * 100)) {
      errors.push(
        `${label}: price drift — MDX $${mdx.amount} vs commerce $${product.retail.price.amount} (must match exactly)`
      );
    }
    if ((mdx.currency ?? 'USD').toUpperCase() !== product.retail.price.currency) {
      errors.push(
        `${label}: currency drift — MDX ${mdx.currency ?? 'none'} vs commerce ${product.retail.price.currency}`
      );
    }
  }

  checkVerifiedFields(product);
}

for (const marketingId of marketingIds) {
  if (!seenProductIds.has(marketingId)) {
    errors.push(`src/data/products.ts: product "${marketingId}" has no commerce record`);
  }
}

if (commerceProducts.length !== marketingProducts.length) {
  errors.push(
    `commerce record count ${commerceProducts.length} differs from products.ts count ${marketingProducts.length}`
  );
}

for (const [sku, entry] of Object.entries(CHECKOUT_CATALOG)) {
  const product = checkoutProducts.find((candidate) => candidate.retailSku === sku);
  if (!product?.retail) {
    errors.push(`checkout catalog ${sku}: not backed by an enabled retail product`);
    continue;
  }
  if (entry.unitAmount !== Math.round(product.retail.price.amount * 100)) {
    errors.push(`checkout catalog ${sku}: unitAmount ${entry.unitAmount} does not equal price × 100`);
  }
  if (!imageExists(entry.image)) errors.push(`checkout catalog ${sku}: image not found (${entry.image})`);
}

const expectedCheckout = retailProducts.filter((product) => product.retail?.enabled === true && product.retailSku);
if (Object.keys(CHECKOUT_CATALOG).length !== expectedCheckout.length) {
  errors.push(
    `checkout catalog has ${Object.keys(CHECKOUT_CATALOG).length} entries, expected ${expectedCheckout.length}`
  );
}

const pending = commerceProducts.filter((product) => product.verified === 'pending');
const summary = `${commerceProducts.length} products — ${retailProducts.length} retail (${checkoutProducts.length} checkout-enabled), ${
  commerceProducts.length - retailProducts.length
} wholesale; ${pending.length} pending verification`;

for (const warning of warnings) console.warn(`[product-data] WARN ${warning}`);
if (errors.length > 0) {
  console.error('[product-data] FAILED');
  for (const error of errors) console.error(`  ✗ ${error}`);
  console.error(`[product-data] ${summary}; ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(1);
}

console.log(`[product-data] OK — ${summary}; 0 error(s), ${warnings.length} warning(s)`);
