/**
 * Evidence gate — validates the public report ledger and compliance claims.
 *
 * Run: npx tsx scripts/validate-product-evidence.ts
 *
 * Fails when:
 * - an evidence id/report/file is missing or duplicated;
 * - a verified report has no public PDF, issue date or scope statement;
 * - a report points at an unknown product, series or factory model;
 * - a series/model pair is inconsistent;
 * - a published compliance claim has no claim-evidence entry (or vice versa).
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { products as marketingProducts } from '../src/data/products';
import { poolSeries } from '../src/data/pool-catalog';
import { commerceProducts } from '../src/data/product-commerce';
import { getProductCompliance } from '../src/data/product-compliance';
import {
  COMPLIANCE_CLAIM_EVIDENCE,
  PRODUCT_EVIDENCE,
  getEvidenceForProduct,
  type ClaimGroup,
  type ComplianceClaimEvidence,
} from '../src/data/product-evidence';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors: string[] = [];
const warnings: string[] = [];

const seriesById = new Map(poolSeries.map((series) => [series.id, series]));
const modelIds = new Set(poolSeries.flatMap((series) => series.items.map((item) => item.item)));
const productIds = new Set([
  ...marketingProducts.map((product) => product.id),
  ...commerceProducts.map((p) => p.productId),
]);

const seenIds = new Set<string>();
const seenReports = new Set<string>();

for (const evidence of PRODUCT_EVIDENCE) {
  const label = evidence.id;
  if (!label) errors.push('evidence with an empty id');
  if (seenIds.has(label)) errors.push(`${label}: duplicate evidence id`);
  seenIds.add(label);

  if (!evidence.reportNumber) errors.push(`${label}: reportNumber is required`);
  if (seenReports.has(evidence.reportNumber)) errors.push(`${label}: duplicate reportNumber ${evidence.reportNumber}`);
  seenReports.add(evidence.reportNumber);
  if (evidence.reportNumber !== evidence.id) {
    warnings.push(`${label}: reportNumber "${evidence.reportNumber}" differs from id`);
  }

  if (!evidence.title || evidence.title.length < 8) errors.push(`${label}: title is too short`);
  if (!evidence.issuer) errors.push(`${label}: issuer is required`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(evidence.issuedAt) || Number.isNaN(Date.parse(evidence.issuedAt))) {
    errors.push(`${label}: issuedAt must be an ISO date (YYYY-MM-DD)`);
  }
  if (!evidence.scope || evidence.scope.length < 20) errors.push(`${label}: scope must state what the report covers`);
  if (!['product', 'model', 'series', 'batch', 'material'].includes(evidence.scopeType)) {
    errors.push(`${label}: invalid scopeType "${evidence.scopeType}"`);
  }
  if (evidence.scopeType === 'product' && evidence.productIds.length === 0) {
    errors.push(`${label}: scopeType=product requires productIds`);
  }
  if (evidence.scopeType === 'model' && evidence.modelIds.length === 0) {
    errors.push(`${label}: scopeType=model requires modelIds`);
  }
  if (
    evidence.scopeType === 'series' &&
    (evidence.seriesIds.length === 0 || evidence.seriesCoverageConfirmed !== true)
  ) {
    errors.push(`${label}: scopeType=series requires seriesIds and explicit seriesCoverageConfirmed=true`);
  }
  if (evidence.scopeType === 'batch' && evidence.productIds.length === 0) {
    warnings.push(`${label}: batch report is not linked to a retail product (hidden from PDP by design)`);
  }

  if (evidence.status === 'verified') {
    if (!evidence.filePath) errors.push(`${label}: verified report must have a public filePath`);
    if (evidence.seriesIds.length === 0 && evidence.modelIds.length === 0 && evidence.productIds.length === 0) {
      errors.push(`${label}: verified report must name at least one product, series or model scope`);
    }
  }

  if (evidence.filePath) {
    if (!evidence.filePath.startsWith('/files/')) {
      errors.push(`${label}: filePath must live under /files/ (got ${evidence.filePath})`);
    }
    if (!evidence.filePath.toLowerCase().endsWith('.pdf')) {
      errors.push(`${label}: filePath must be a PDF (got ${evidence.filePath})`);
    }
    const localFile = path.join(ROOT, 'public', evidence.filePath.replace(/^\//, ''));
    if (!existsSync(localFile)) errors.push(`${label}: file not found at public${evidence.filePath}`);
  }

  for (const productId of evidence.productIds) {
    if (!productIds.has(productId)) errors.push(`${label}: unknown product "${productId}"`);
  }
  for (const seriesId of evidence.seriesIds) {
    if (!seriesById.has(seriesId)) errors.push(`${label}: unknown series "${seriesId}"`);
  }
  for (const modelId of evidence.modelIds) {
    if (!modelIds.has(modelId)) {
      errors.push(`${label}: unknown factory model "${modelId}"`);
      continue;
    }
    if (evidence.seriesIds.length > 0) {
      const belongs = evidence.seriesIds.some((seriesId) =>
        seriesById.get(seriesId)?.items.some((item) => item.item === modelId)
      );
      if (!belongs)
        errors.push(`${label}: model "${modelId}" does not belong to series ${evidence.seriesIds.join(', ')}`);
    }
  }
}

function claimKey(group: ClaimGroup, claim: string): string {
  return `${group}:${claim}`;
}

const compliance = getProductCompliance('pool');
const publishedClaims: Array<{ group: ClaimGroup; claim: string }> = [
  ...compliance.productConformity.map((claim) => ({
    group: 'conformity' as const,
    claim: `${claim.label}${claim.standard ? ` — ${claim.standard}` : ''}`,
  })),
  ...compliance.designReferences.map((claim) => ({ group: 'designReference' as const, claim })),
  ...compliance.factoryCerts.map((claim) => ({
    group: 'factory' as const,
    claim: `${claim.label}${claim.standard ? ` — ${claim.standard}` : ''}`,
  })),
  ...compliance.materialCompliance.map((claim) => ({ group: 'material' as const, claim })),
  ...compliance.testStandards.map((claim) => ({ group: 'testing' as const, claim })),
  { group: 'warranty' as const, claim: compliance.warranty },
];

const claimEntries = new Map<string, ComplianceClaimEvidence>();
for (const entry of COMPLIANCE_CLAIM_EVIDENCE) {
  const key = claimKey(entry.group, entry.claim);
  if (claimEntries.has(key)) errors.push(`claim evidence: duplicate entry ${key}`);
  claimEntries.set(key, entry);

  for (const evidenceId of entry.evidenceIds) {
    const evidence = PRODUCT_EVIDENCE.find((candidate) => candidate.id === evidenceId);
    if (!evidence) {
      errors.push(`claim evidence ${key}: unknown evidence id ${evidenceId}`);
    } else if (entry.state === 'public_report' && evidence.status !== 'verified') {
      errors.push(`claim evidence ${key}: public_report points at non-verified evidence ${evidenceId}`);
    }
  }
  if (entry.state === 'public_report' && entry.evidenceIds.length === 0) {
    errors.push(`claim evidence ${key}: public_report requires at least one evidence id`);
  }
}

for (const published of publishedClaims) {
  const key = claimKey(published.group, published.claim);
  if (!claimEntries.has(key)) errors.push(`published claim without evidence entry: ${key}`);
}
for (const entry of COMPLIANCE_CLAIM_EVIDENCE) {
  const key = claimKey(entry.group, entry.claim);
  if (!publishedClaims.some((published) => claimKey(published.group, published.claim) === key)) {
    errors.push(`claim evidence entry no longer matches a published claim: ${key}`);
  }
}

const publicReports = PRODUCT_EVIDENCE.filter((evidence) => evidence.status === 'verified');
const onRequest = COMPLIANCE_CLAIM_EVIDENCE.filter((entry) => entry.state === 'on_request');
const retailCoverage = commerceProducts
  .filter((product) => product.channel === 'retail')
  .map((product) => `${product.productId}=${getEvidenceForProduct(product.productId).length}`);

for (const warning of warnings) console.warn(`[product-evidence] WARN ${warning}`);
if (errors.length > 0) {
  console.error('[product-evidence] FAILED');
  for (const error of errors) console.error(`  ✗ ${error}`);
  console.error(
    `[product-evidence] ${PRODUCT_EVIDENCE.length} records (${publicReports.length} public), ${COMPLIANCE_CLAIM_EVIDENCE.length} claims; ${errors.length} error(s)`
  );
  process.exit(1);
}

console.log(
  `[product-evidence] OK — ${PRODUCT_EVIDENCE.length} records (${publicReports.length} public), ${
    COMPLIANCE_CLAIM_EVIDENCE.length
  } claims (${onRequest.length} on_request); retail coverage: ${retailCoverage.join(', ')}; ${warnings.length} warning(s)`
);
