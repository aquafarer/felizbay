/**
 * Product evidence ledger — public reports linked to products, series and models.
 *
 * Only records with `status: 'verified'` and a file under public/ are rendered
 * on product pages. A report is evidence for the scope it states: the type-test
 * was run on one representative model (SR341220) and the batch reports cover
 * production order FL-RS50301T15 — neither certifies every factory size.
 *
 * Compliance claims that do not have a public document are declared as
 * `on_request` in COMPLIANCE_CLAIM_EVIDENCE instead of being presented as
 * publicly verified.
 */
import { getCommerceProduct, type CommerceProduct } from './product-commerce';

export type EvidenceKind = 'type-test' | 'batch-test' | 'certificate' | 'declaration' | 'audit' | 'drawing';
export type EvidenceStatus = 'verified' | 'pending';
export type EvidenceScope = 'product' | 'model' | 'series' | 'batch' | 'material';

export interface ProductEvidence {
  id: string;
  kind: EvidenceKind;
  /** Strict matching scope; a series/model id alone never widens it. */
  scopeType: EvidenceScope;
  title: string;
  reportNumber: string;
  issuer: string;
  issuedAt: string;
  /** What the report proves — and explicitly what it does not. */
  scope: string;
  seriesIds: string[];
  modelIds: string[];
  productIds: string[];
  /** Only a report that explicitly covers a whole series may use scopeType='series'. */
  seriesCoverageConfirmed?: boolean;
  standards: string[];
  filePath: string;
  status: EvidenceStatus;
}

export type ClaimGroup = 'conformity' | 'designReference' | 'factory' | 'material' | 'testing' | 'warranty';
export type ClaimEvidenceState = 'public_report' | 'on_request' | 'design_reference';

export interface ComplianceClaimEvidence {
  group: ClaimGroup;
  claim: string;
  state: ClaimEvidenceState;
  evidenceIds: string[];
}

export const PRODUCT_EVIDENCE: ProductEvidence[] = [
  {
    id: 'RPT-FB-QC-20261113-S1',
    kind: 'type-test',
    scopeType: 'model',
    title: 'Raw Material & Fabric Destructive Test (Stage 1)',
    reportNumber: 'RPT-FB-QC-20261113-S1',
    issuer: 'Felizbay QC',
    issuedAt: '2026-11-13',
    scope:
      'Type-test on raw 1000D drop-stitch fabric — representative material evidence, not a release test for a production batch and not a product certification.',
    seriesIds: ['rect-square'],
    modelIds: ['SR341220'],
    productIds: [],
    standards: ['180° peel', 'pressurized puncture'],
    filePath: '/files/felizbay-destructive-test-stage1-raw-material.pdf',
    status: 'verified',
  },
  {
    id: 'RPT-FB-QC-20261113-S2',
    kind: 'type-test',
    scopeType: 'model',
    title: 'Welding & Adhesive Limit and Overpressure Burst (Stage 2)',
    reportNumber: 'RPT-FB-QC-20261113-S2',
    issuer: 'Felizbay QC',
    issuedAt: '2026-11-13',
    scope:
      'Type-test on one 4 × 3 × 1.2 m pool with 20 cm walls (model SR341220) — measures weld and burst margin, not conformity of every factory size.',
    seriesIds: ['rect-square'],
    modelIds: ['SR341220'],
    productIds: [],
    standards: ['48 h high-temperature creep', 'overpressure burst'],
    filePath: '/files/felizbay-destructive-test-stage2-welding-burst.pdf',
    status: 'verified',
  },
  {
    id: 'RPT-FB-QC-20261113-S3',
    kind: 'type-test',
    scopeType: 'model',
    title: 'Full-Load Hydrostatic Pressure & Dynamic Impact (Stage 3)',
    reportNumber: 'RPT-FB-QC-20261113-S3',
    issuer: 'Felizbay QC',
    issuedAt: '2026-11-13',
    scope:
      'Type-test on one 4 × 3 × 1.2 m pool with 20 cm walls (model SR341220) — 110% overload, seat load and pendulum impacts; one-time destructive event, not routine QC.',
    seriesIds: ['rect-square'],
    modelIds: ['SR341220'],
    productIds: [],
    standards: ['110% hydrostatic overload', 'pendulum impact'],
    filePath: '/files/felizbay-destructive-test-stage3-full-load.pdf',
    status: 'verified',
  },
  {
    id: 'RPT-FB-QC-20261113-FINAL',
    kind: 'type-test',
    scopeType: 'model',
    title: 'Full-Process Destructive Test — Final Conclusion Report',
    reportNumber: 'RPT-FB-QC-20261113-FINAL',
    issuer: 'Felizbay QC',
    issuedAt: '2026-11-13',
    scope:
      'Consolidated conclusion for the SR341220 type-test programme — a technical safety-margin assessment, not a product certificate.',
    seriesIds: ['rect-square'],
    modelIds: ['SR341220'],
    productIds: [],
    standards: ['type-test summary'],
    filePath: '/files/felizbay-destructive-test-final-report.pdf',
    status: 'verified',
  },
  {
    id: 'FL-TRT01',
    kind: 'batch-test',
    scopeType: 'batch',
    title: 'Batch Tensile & Tear Resistance Report',
    reportNumber: 'FL-TRT01',
    issuer: 'AQUAFARER SPORTS FACTORY lab',
    issuedAt: '2026-10-26',
    scope:
      'Production-batch verification for PO FL-RS50301T15 (5 × 3 × 1 m pools, 15 cm wall) — confirms this batch only; not a type-test of every model.',
    seriesIds: ['rect-square'],
    modelIds: [],
    productIds: [],
    standards: ['warp/weft tensile', 'trapezoid tear'],
    filePath: '/files/felizbay-lab-test-tensile-tear.pdf',
    status: 'verified',
  },
  {
    id: 'FL-PST01',
    kind: 'batch-test',
    scopeType: 'batch',
    title: 'Batch Seam Peel Strength Report',
    reportNumber: 'FL-PST01',
    issuer: 'AQUAFARER SPORTS FACTORY lab',
    issuedAt: '2026-10-26',
    scope:
      'Production-batch verification for PO FL-RS50301T15 — 180° T-peel on HF and hot-air seams; confirms this batch only.',
    seriesIds: ['rect-square'],
    modelIds: [],
    productIds: [],
    standards: ['180° T-peel'],
    filePath: '/files/felizbay-lab-test-seam-peel.pdf',
    status: 'verified',
  },
  {
    id: 'FL-BPT01',
    kind: 'batch-test',
    scopeType: 'batch',
    title: 'Batch Burst Pressure Report',
    reportNumber: 'FL-BPT01',
    issuer: 'AQUAFARER SPORTS FACTORY lab',
    issuedAt: '2026-10-26',
    scope:
      'Production-batch verification for PO FL-RS50301T15, serial FL-RS50301T15-001 — burst test at 18.5 PSI; confirms this batch only.',
    seriesIds: ['rect-square'],
    modelIds: [],
    productIds: [],
    standards: ['burst pressure K ≥ 3.0'],
    filePath: '/files/felizbay-lab-test-burst-pressure.pdf',
    status: 'verified',
  },
];

/**
 * One entry per published compliance claim. `on_request` means the claim is
 * published but the supporting document is not public — it must not be shown
 * with a public-report badge.
 */
export const COMPLIANCE_CLAIM_EVIDENCE: ComplianceClaimEvidence[] = [
  { group: 'conformity', claim: 'CE — EN 16582-1 (pool safety)', state: 'on_request', evidenceIds: [] },
  { group: 'designReference', claim: 'ASTM F2666 (Portable Pool Safety)', state: 'design_reference', evidenceIds: [] },
  {
    group: 'factory',
    claim: 'ISO 9001:2015 — Factory quality management system',
    state: 'on_request',
    evidenceIds: [],
  },
  { group: 'factory', claim: 'BSCI — Social compliance audit', state: 'on_request', evidenceIds: [] },
  { group: 'material', claim: 'REACH (EU)', state: 'on_request', evidenceIds: [] },
  { group: 'material', claim: 'RoHS (EU)', state: 'on_request', evidenceIds: [] },
  { group: 'material', claim: 'California Prop 65', state: 'on_request', evidenceIds: [] },
  { group: 'testing', claim: 'ASTM D751 (Tensile/Seam)', state: 'on_request', evidenceIds: [] },
  { group: 'testing', claim: 'ASTM G154 (UV Aging)', state: 'on_request', evidenceIds: [] },
  { group: 'warranty', claim: '2 years against manufacturing defects', state: 'on_request', evidenceIds: [] },
];

export function evidenceAppliesToProduct(product: CommerceProduct, evidence: ProductEvidence): boolean {
  switch (evidence.scopeType) {
    case 'product':
      return evidence.productIds.includes(product.productId);
    case 'model':
      return evidence.modelIds.some((modelId) => product.factoryModelIds.includes(modelId));
    case 'series':
      return (
        evidence.seriesCoverageConfirmed === true &&
        evidence.seriesIds.some((seriesId) => product.factorySeriesIds.includes(seriesId))
      );
    case 'batch':
      return evidence.productIds.includes(product.productId);
    case 'material':
      return evidence.productIds.includes(product.productId);
    default:
      return false;
  }
}

/** Verified, public reports that apply to a product (by id or slug). */
export function getEvidenceForProduct(productIdOrSlug: string): ProductEvidence[] {
  const product = getCommerceProduct(productIdOrSlug);
  if (!product) return [];
  return PRODUCT_EVIDENCE.filter(
    (evidence) =>
      evidence.status === 'verified' && Boolean(evidence.filePath) && evidenceAppliesToProduct(product, evidence)
  );
}
