/**
 * Deterministic pool advisor rules — facts in, recommendations out.
 * The LLM layer may explain these results, but never invents a SKU, size,
 * price or compatibility claim.
 */
import { commerceProducts, type CommerceProduct } from '../../data/product-commerce';
import { getEvidenceForProduct } from '../../data/product-evidence';

export type AdvisorUse = 'swim' | 'soak' | 'cold' | 'fitness' | 'pets' | 'entertain';

export interface AdvisorSpace {
  lengthM?: number;
  widthM?: number;
  diameterM?: number;
  areaM2?: number;
}

export interface AdvisorInput {
  purpose?: 'personal' | 'business';
  use?: AdvisorUse;
  space?: AdvisorSpace;
  budgetUsd?: number;
  heated?: boolean;
  jets?: boolean;
  people?: number;
}

export interface AdvisorRecommendation {
  productId: string;
  sku: string;
  name: string;
  slug: string;
  url: string;
  image: string;
  priceCents: number;
  currency: string;
  /** False while dimensions/capacity/shipping verification is pending. */
  purchasable: boolean;
  score: number;
  reasons: string[];
  limitations: string[];
  evidenceIds: string[];
  verification: CommerceProduct['verification'];
}

export interface AdvisorResult {
  status: 'recommended' | 'insufficient_data' | 'no_match' | 'project_review_required';
  message: string;
  recommendations: AdvisorRecommendation[];
}

const USE_TAGS: Record<string, AdvisorUse[]> = {
  'round-blue-drop-stitch-pool': ['swim', 'fitness', 'entertain', 'pets'],
  'round-grey-drop-stitch-pool': ['swim', 'entertain', 'fitness'],
  'hot-tub-round': ['soak', 'cold'],
};

function retailProducts(): CommerceProduct[] {
  return commerceProducts.filter((product) => product.channel === 'retail' && Boolean(product.retailSku));
}

function footprint(product: CommerceProduct): { diameter?: number; length?: number; width?: number } {
  const dimensions = product.dimensions;
  if (dimensions.outerDiameterM) return { diameter: dimensions.outerDiameterM };
  if (dimensions.outerLengthM && dimensions.outerWidthM) {
    return { length: dimensions.outerLengthM, width: dimensions.outerWidthM };
  }
  return {};
}

function fitsSpace(product: CommerceProduct, space: AdvisorSpace): boolean | null {
  const shape = footprint(product);
  if (!shape.diameter && !shape.length) return null;
  const availableLength = space.lengthM;
  const availableWidth = space.widthM;
  const availableDiameter = space.diameterM;
  if (shape.diameter) {
    const limit =
      availableDiameter ?? (availableLength && availableWidth ? Math.min(availableLength, availableWidth) : undefined);
    if (!limit) return null;
    return shape.diameter <= limit;
  }
  if (!availableLength || !availableWidth) return null;
  const straight = (shape.length ?? Infinity) <= availableLength && (shape.width ?? Infinity) <= availableWidth;
  const rotated = (shape.length ?? Infinity) <= availableWidth && (shape.width ?? Infinity) <= availableLength;
  return straight || rotated;
}

function reasonsFor(product: CommerceProduct, input: AdvisorInput): string[] {
  const reasons: string[] = ['Fixed-size retail set sold as a single piece'];
  if (input.use && USE_TAGS[product.productId]?.includes(input.use)) {
    reasons.push(`Matches the requested ${input.use} use case`);
  }
  if (input.heated && product.productId === 'hot-tub-round') {
    reasons.push('Built for external heating (heater sold separately)');
  }
  if (product.dimensions.outerDiameterM) {
    reasons.push(`Published footprint: Ø ${product.dimensions.outerDiameterM} m`);
  }
  if (product.productId === 'hot-tub-round') {
    reasons.push('Built-in seats and 5 mm insulated bottom');
  }
  return reasons;
}

function limitationsFor(product: CommerceProduct, input: AdvisorInput): string[] {
  const limitations: string[] = [];
  if (product.verification.dimensions === 'pending') {
    limitations.push('Exact external dimensions are not yet published — confirm before ordering');
  }
  if (product.verification.capacity === 'pending') {
    limitations.push('Water volume and filled weight are not yet published');
  }
  if (product.verification.compatibility === 'pending') {
    limitations.push('Equipment compatibility is confirmed per order');
  }
  if (product.retail?.enabled !== true) {
    limitations.push('Online checkout is not open for this set yet — request product information or a quote');
  }
  if (input.heated && product.productId !== 'hot-tub-round') {
    limitations.push('No heater is included or supported on this retail set');
  }
  if (product.productId === 'hot-tub-round') {
    limitations.push('Heater is not included; professional installation required');
  }
  if (input.jets) limitations.push('No massage jets are included on any retail set');
  return limitations;
}

export function recommendPools(input: AdvisorInput): AdvisorResult {
  if (input.purpose === 'business') {
    return {
      status: 'project_review_required',
      message:
        'Business projects use factory families quoted FOB Qingdao, not retail sets. Submit a project review for model, equipment and volume confirmation.',
      recommendations: [],
    };
  }
  if (input.jets) {
    return {
      status: 'no_match',
      message: 'None of the retail sets include massage jets. If jets are essential, our retail range is not a fit.',
      recommendations: [],
    };
  }

  const insufficient: string[] = [];
  const scored: Array<{ product: CommerceProduct; score: number }> = [];

  for (const product of retailProducts()) {
    const tags = USE_TAGS[product.productId] ?? [];
    if (input.use && !tags.includes(input.use)) continue;
    if (input.heated && product.productId !== 'hot-tub-round') continue;
    if (input.budgetUsd && product.retail && product.retail.price.amount > input.budgetUsd) continue;

    const spaceFit = fitsSpace(product, input.space ?? {});
    if (spaceFit === null && (input.space?.lengthM || input.space?.widthM || input.space?.diameterM)) {
      insufficient.push(product.productId);
      continue;
    }
    if (spaceFit === false) continue;

    let score = 50;
    if (input.use && tags.includes(input.use)) score += 20;
    if (input.heated && product.productId === 'hot-tub-round') score += 15;
    if (spaceFit === true) score += 10;
    if (product.verification.dimensions === 'verified') score += 5;
    if (product.verification.price === 'verified') score += 5;
    scored.push({ product, score });
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return {
      status: insufficient.length > 0 ? 'insufficient_data' : 'no_match',
      message:
        insufficient.length > 0
          ? 'Some sets may fit, but their exact dimensions are not published yet. Request dimensions before ordering.'
          : 'No retail set matches those requirements. You can revise the requirements or ask for product advice.',
      recommendations: [],
    };
  }

  return {
    status: 'recommended',
    message: 'Matched against the fixed-size retail sets with published facts only.',
    recommendations: scored.map(({ product, score }) => ({
      productId: product.productId,
      sku: product.retailSku as string,
      name: product.name,
      slug: product.slug,
      url: `/products/${product.slug}/`,
      image: product.image,
      priceCents: Math.round((product.retail?.price.amount ?? 0) * 100),
      currency: product.retail?.price.currency ?? 'USD',
      purchasable: product.retail?.enabled === true,
      score,
      reasons: reasonsFor(product, input),
      limitations: limitationsFor(product, input),
      evidenceIds: getEvidenceForProduct(product.productId).map((evidence) => evidence.id),
      verification: product.verification,
    })),
  };
}
