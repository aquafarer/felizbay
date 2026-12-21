/** Static shopping guide steps; personal path only. */
export interface ShoppingGuide {
  audience: 'personal';
  steps: Array<{ title: string; detail: string }>;
  links: Array<{ label: string; href: string }>;
}

export function personalShoppingGuide(): ShoppingGuide {
  return {
    audience: 'personal',
    steps: [
      {
        title: 'Measure the clear, level area',
        detail: 'Measure the full space for the pool, access and equipment. Do not subtract clearance yourself.',
      },
      {
        title: 'Choose swim or soak',
        detail:
          'Retail swim pools are fixed-size sets; the soaking tub has built-in seats and needs an external heater.',
      },
      {
        title: 'Confirm unknown dimensions',
        detail: 'If a set has no published dimensions, request them before ordering — do not assume a factory size.',
      },
      {
        title: 'Plan water, power and drainage',
        detail: 'Check fill time, drainage route and a safe power connection away from the water edge.',
      },
      {
        title: 'Confirm delivery and shipping quote',
        detail: 'Delivery availability and shipping cost are confirmed for your address before payment.',
      },
    ],
    links: [
      { label: 'Find Your Pool', href: '/find-your-pool/' },
      { label: 'Compare retail sets', href: '/products/compare/' },
      { label: 'Pool Volume Calculator', href: '/pool-volume-calculator/' },
    ],
  };
}
