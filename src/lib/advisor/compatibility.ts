/**
 * Equipment compatibility rules. Model-level compatibility is not published
 * yet, so anything requiring a specific heater/filter/jet model returns
 * `needs_confirmation` instead of a guessed "compatible".
 */
import { commerceProducts } from '../../data/product-commerce';

export type EquipmentType = 'heater' | 'filter' | 'bubble' | 'cover' | 'jets' | 'massage';

export interface CompatibilityInput {
  productIdOrSku: string;
  equipment: EquipmentType;
  model?: string;
}

export interface CompatibilityResult {
  status: 'compatible' | 'needs_confirmation' | 'unsupported' | 'unknown_product';
  productId: string | null;
  equipment: EquipmentType;
  message: string;
  evidence: string[];
  limitations: string[];
}

const LABELS: Record<EquipmentType, string> = {
  heater: 'external heater',
  filter: 'sand filter pump',
  bubble: 'air bubble system',
  cover: 'fitted cover',
  jets: 'massage jets',
  massage: 'water-jet massage',
};

export function checkCompatibility(input: CompatibilityInput): CompatibilityResult {
  const product =
    commerceProducts.find(
      (candidate) => candidate.productId === input.productIdOrSku || candidate.retailSku === input.productIdOrSku
    ) ?? null;
  if (!product) {
    return {
      status: 'unknown_product',
      productId: null,
      equipment: input.equipment,
      message: 'Unknown product. Use a productId or retail SKU from the current catalog.',
      evidence: [],
      limitations: [],
    };
  }

  const label = LABELS[input.equipment];
  const limitations: string[] = [];
  if (product.verification.compatibility === 'pending') {
    limitations.push('Model-level compatibility is not published for this product.');
  }

  if (input.equipment === 'jets' || input.equipment === 'massage') {
    return {
      status: 'unsupported',
      productId: product.productId,
      equipment: input.equipment,
      message: 'No Felizbay retail set includes massage jets or a water-jet massage system.',
      evidence: [],
      limitations,
    };
  }

  if (product.productId !== 'hot-tub-round') {
    return {
      status: input.equipment === 'cover' ? 'needs_confirmation' : 'unsupported',
      productId: product.productId,
      equipment: input.equipment,
      message:
        input.equipment === 'cover'
          ? 'A fitted cover is optional and sold separately; confirm the matching cover SKU before ordering.'
          : `No verified ${label} configuration is published for this retail set.`,
      evidence: [],
      limitations,
    };
  }

  if (input.equipment === 'filter') {
    return {
      status: 'needs_confirmation',
      productId: product.productId,
      equipment: input.equipment,
      message:
        'The soaking tub has a standard 38 mm port for sand filter pumps, but a specific pump model must be confirmed before ordering.',
      evidence: [],
      limitations,
    };
  }

  return {
    status: 'needs_confirmation',
    productId: product.productId,
    equipment: input.equipment,
    message: `${label} compatibility is confirmed per order; no model-level compatibility list is published yet.`,
    evidence: [],
    limitations,
  };
}
