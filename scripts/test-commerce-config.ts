/**
 * Commerce configuration regression test.
 * Run: npx tsx scripts/test-commerce-config.ts
 */
import assert from 'node:assert/strict';
import {
  CHECKOUT_CATALOG,
  checkoutProducts,
  commerceProducts,
  isRetailPurchasable,
  retailProducts,
} from '../src/data/product-commerce';
import { cartShippingWeightKg, quoteShipping } from '../src/data/product-shipping';

for (const product of checkoutProducts) {
  assert.equal(isRetailPurchasable(product), true, `${product.productId} in catalog must satisfy purchasable gate`);
  assert.equal(Boolean(product.retailSku), true, `${product.productId} purchasable product needs a SKU`);
  assert.ok(
    product.retailSku && CHECKOUT_CATALOG[product.retailSku],
    `${product.productId} must be in CHECKOUT_CATALOG`
  );
}

for (const product of retailProducts) {
  if (product.retail?.enabled === true && product.verified !== 'verified') {
    assert.equal(
      isRetailPurchasable(product),
      false,
      `${product.productId}: enabled but unverified must not be purchasable`
    );
  }
}

const catalogSkus = Object.keys(CHECKOUT_CATALOG).sort();
assert.deepEqual(
  catalogSkus,
  checkoutProducts.map((product) => product.retailSku as string).sort(),
  'CHECKOUT_CATALOG must exactly match checkoutProducts'
);

const sample = commerceProducts.find((product) => product.channel === 'retail');
assert.ok(sample, 'a retail product exists for the synthetic gate test');
const verifiedSample = {
  ...sample,
  retail: { ...sample.retail!, enabled: true },
  retailSku: sample.retailSku ?? 'FZ-TEST',
  verified: 'verified' as const,
  verification: {
    price: 'verified' as const,
    dimensions: 'verified' as const,
    capacity: 'verified' as const,
    shipping: 'verified' as const,
    compatibility: 'verified' as const,
  },
};
assert.equal(isRetailPurchasable(verifiedSample), true, 'fully verified product may be purchasable');
assert.equal(
  isRetailPurchasable({ ...verifiedSample, verification: { ...verifiedSample.verification, shipping: 'pending' } }),
  false,
  'pending shipping must block checkout'
);

const rates = [{ id: 'eu', countries: ['DE'], baseCents: 4900, perKgCents: 500, minDays: 3, maxDays: 7 }];
assert.deepEqual(quoteShipping({ countryCode: 'DE', weightKg: 12.2, subtotalCents: 29900, rates }), {
  available: true,
  quoteRequired: false,
  amountCents: 11400,
  zone: 'eu',
  minDays: 3,
  maxDays: 7,
  reason: '',
});
assert.equal(
  quoteShipping({ countryCode: 'US', weightKg: 12.2, subtotalCents: 29900, rates }).quoteRequired,
  true,
  'unconfigured country must request a quote'
);
assert.equal(
  cartShippingWeightKg([{ sku: 'FZ-POOL-RND-BLUE', quantity: 1 }]),
  null,
  'missing packed weight must be null'
);

console.log('[commerce-config] OK — purchasable gate, catalog parity and shipping rules verified');
