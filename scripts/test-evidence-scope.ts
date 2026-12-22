/**
 * Evidence scope regression test — a report must never widen from model/batch
 * to a whole series or unrelated product.
 *
 * Run: npx tsx scripts/test-evidence-scope.ts
 */
import assert from 'node:assert/strict';
import { commerceProducts, type CommerceProduct } from '../src/data/product-commerce';
import {
  PRODUCT_EVIDENCE,
  evidenceAppliesToProduct,
  getEvidenceForProduct,
  type ProductEvidence,
} from '../src/data/product-evidence';

const rectangular = commerceProducts.find((product) => product.productId === 'rectangular-drop-stitch-pool');
const round = commerceProducts.find((product) => product.productId === 'round-blue-drop-stitch-pool');
assert.ok(rectangular, 'rectangular product exists');
assert.ok(round, 'round product exists');

const modelReport = PRODUCT_EVIDENCE.find((evidence) => evidence.id === 'RPT-FB-QC-20261113-S3');
assert.ok(modelReport, 'stage 3 model report exists');
assert.equal(modelReport.scopeType, 'model');
assert.equal(
  evidenceAppliesToProduct(rectangular, modelReport),
  true,
  'SR341220 report applies to the product that lists it'
);
assert.equal(evidenceAppliesToProduct(round, modelReport), false, 'SR341220 report must not apply to another series');

const sameSeriesOtherModel: CommerceProduct = {
  ...rectangular,
  productId: 'synthetic-rect-other-model',
  factoryModelIds: ['SR220815'],
};
assert.equal(
  evidenceAppliesToProduct(sameSeriesOtherModel, modelReport),
  false,
  'a model report must not leak to another model in the same series'
);

const batchReports = PRODUCT_EVIDENCE.filter((evidence) => evidence.scopeType === 'batch');
assert.ok(batchReports.length > 0, 'batch reports exist');
for (const report of batchReports) {
  assert.equal(
    evidenceAppliesToProduct(rectangular, report),
    false,
    `${report.id}: batch report must not auto-apply to a retail product`
  );
}

const seriesEvidence: ProductEvidence = {
  ...modelReport,
  id: 'TEST-SERIES-CONFIRMED',
  scopeType: 'series',
  seriesCoverageConfirmed: true,
  seriesIds: ['rect-square'],
  modelIds: [],
};
assert.equal(
  evidenceAppliesToProduct(sameSeriesOtherModel, seriesEvidence),
  true,
  'confirmed series coverage may match'
);

const unconfirmedSeries: ProductEvidence = { ...seriesEvidence, seriesCoverageConfirmed: false };
assert.equal(
  evidenceAppliesToProduct(sameSeriesOtherModel, unconfirmedSeries),
  false,
  'series report without explicit coverage must not match'
);

const materialEvidence: ProductEvidence = {
  ...modelReport,
  id: 'TEST-MATERIAL-ONLY',
  scopeType: 'material',
  productIds: [],
  modelIds: ['SR341220'],
  seriesIds: ['rect-square'],
};
assert.equal(
  evidenceAppliesToProduct(rectangular, materialEvidence),
  false,
  'material report without productIds must not become product evidence'
);

const attached = getEvidenceForProduct('rectangular-drop-stitch-pool');
assert.ok(
  attached.some((report) => report.id === modelReport.id),
  'PDP evidence includes the SR341220 model report'
);
assert.ok(
  attached.every((report) => report.scopeType !== 'batch'),
  'PDP evidence excludes batch-only reports'
);

console.log('[evidence-scope] OK — strict model/batch/series/material scoping verified');
