/**
 * Pool volume / weight calculator with explicit assumptions.
 * Geometry-only estimates: seats, fittings, wall taper and freeboard are not
 * subtracted. Results are labelled `estimated` and never sold as exact specs.
 */
import { commerceProducts } from '../../data/product-commerce';

export interface CalculationInput {
  productIdOrSku?: string;
  diameterM?: number;
  lengthM?: number;
  widthM?: number;
  heightM?: number;
  wallThicknessM?: number;
  fillRatio?: number;
  flowLitersPerMinute?: number;
}

export interface CalculationResult {
  status: 'estimated' | 'invalid_input';
  shape: 'round' | 'rectangular' | null;
  innerDiameterM?: number;
  innerLengthM?: number;
  innerWidthM?: number;
  waterHeightM?: number;
  waterVolumeL?: number;
  waterWeightKg?: number;
  fillTimeMinutes?: number;
  assumptions: string[];
  message: string;
}

const MAX_DIMENSION_M = 20;
const MAX_HEIGHT_M = 5;

function positive(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function calculatePool(input: CalculationInput): CalculationResult {
  const assumptions: string[] = [
    'Geometry-only estimate; seats, fittings, wall taper and freeboard are not subtracted.',
  ];
  const height = positive(input.heightM);
  if (!height || height > MAX_HEIGHT_M) {
    return {
      status: 'invalid_input',
      shape: null,
      assumptions,
      message: 'Provide a water height between 0 and 5 m.',
    };
  }

  const fillRatio = positive(input.fillRatio) ?? 1;
  const waterHeight = height * Math.min(fillRatio, 1);
  const wall = positive(input.wallThicknessM) ?? 0;
  if (wall * 2 >= (positive(input.diameterM) ?? Infinity) && positive(input.diameterM)) {
    return {
      status: 'invalid_input',
      shape: null,
      assumptions,
      message: 'Wall thickness is too large for the given diameter.',
      waterHeightM: waterHeight,
    };
  }

  const diameter = positive(input.diameterM);
  if (diameter) {
    if (diameter > MAX_DIMENSION_M) {
      return { status: 'invalid_input', shape: null, assumptions, message: 'Diameter must be 20 m or less.' };
    }
    const innerDiameter = Math.max(0, diameter - 2 * wall);
    const volumeM3 = Math.PI * (innerDiameter / 2) ** 2 * waterHeight;
    const liters = volumeM3 * 1000;
    const flow = positive(input.flowLitersPerMinute);
    return {
      status: 'estimated',
      shape: 'round',
      innerDiameterM: round(innerDiameter, 2),
      waterHeightM: round(waterHeight, 2),
      waterVolumeL: Math.round(liters),
      waterWeightKg: Math.round(liters),
      ...(flow ? { fillTimeMinutes: Math.ceil(liters / flow) } : {}),
      assumptions,
      message: 'Estimated cylinder volume. Confirm the marked fill line and actual inner dimensions before planning.',
    };
  }

  const length = positive(input.lengthM);
  const width = positive(input.widthM);
  if (!length || !width || length > MAX_DIMENSION_M || width > MAX_DIMENSION_M) {
    return {
      status: 'invalid_input',
      shape: null,
      assumptions,
      message: 'Provide a diameter, or both length and width (each 20 m or less).',
    };
  }
  const innerLength = Math.max(0, length - 2 * wall);
  const innerWidth = Math.max(0, width - 2 * wall);
  const liters = innerLength * innerWidth * waterHeight * 1000;
  const flow = positive(input.flowLitersPerMinute);
  return {
    status: 'estimated',
    shape: 'rectangular',
    innerLengthM: round(innerLength, 2),
    innerWidthM: round(innerWidth, 2),
    waterHeightM: round(waterHeight, 2),
    waterVolumeL: Math.round(liters),
    waterWeightKg: Math.round(liters),
    ...(flow ? { fillTimeMinutes: Math.ceil(liters / flow) } : {}),
    assumptions,
    message: 'Estimated rectangular volume. Confirm the marked fill line and actual inner dimensions before planning.',
  };
}

export function calculateForProduct(
  productIdOrSku: string,
  fillRatio = 0.8,
  flowLitersPerMinute?: number
): CalculationResult {
  const product = commerceProducts.find(
    (candidate) => candidate.productId === productIdOrSku || candidate.retailSku === productIdOrSku
  );
  if (!product) {
    return {
      status: 'invalid_input',
      shape: null,
      assumptions: [],
      message: 'Unknown product. Use a productId or retail SKU from the current catalog.',
    };
  }
  if (product.verification.dimensions !== 'verified') {
    return {
      status: 'invalid_input',
      shape: null,
      assumptions: ['Exact external dimensions are not published for this product yet.'],
      message: 'This product lacks verified dimensions, so volume cannot be calculated safely.',
    };
  }
  return calculatePool({
    diameterM: product.dimensions.outerDiameterM,
    lengthM: product.dimensions.outerLengthM,
    widthM: product.dimensions.outerWidthM,
    heightM: product.dimensions.heightM,
    wallThicknessM: product.dimensions.wallThicknessCm ? product.dimensions.wallThicknessCm / 100 : 0,
    fillRatio,
    flowLitersPerMinute,
  });
}
