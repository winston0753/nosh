/**
 * Hand-off links after Go (D050).  Nosh never orders; it opens another app.
 *
 * Delivery links are a stand-in: each opens the delivery app's *search* for the
 * restaurant name in San Mateo, until a source (for example MealMe) provides
 * real per-restaurant links (D051, open question 31).
 */

import type { DeliveryApp } from './events';

export const AREA_CITY = 'San Mateo, CA';

export function fullAddress(address: string, city: string = AREA_CITY): string {
  const a = address.trim();
  return /san mateo/i.test(a) ? a : `${a}, ${city}`;
}

/** Apple Maps directions to the restaurant's address. */
export function appleMapsDirectionsUrl(address: string, city: string = AREA_CITY): string {
  return `https://maps.apple.com/?daddr=${encodeURIComponent(fullAddress(address, city))}`;
}

export const DELIVERY_APPS: { app: DeliveryApp; label: string }[] = [
  { app: 'doordash', label: 'DoorDash' },
  { app: 'ubereats', label: 'Uber Eats' },
  { app: 'grubhub', label: 'Grubhub' },
];

/** A search in the delivery app for "<restaurant> San Mateo" (not a direct restaurant link). */
export function deliverySearchUrl(app: DeliveryApp, restaurant: string): string {
  const q = encodeURIComponent(`${restaurant} San Mateo`);
  switch (app) {
    case 'doordash':
      return `https://www.doordash.com/search/store/${q}/`;
    case 'ubereats':
      return `https://www.ubereats.com/search?q=${q}`;
    case 'grubhub':
      return `https://www.grubhub.com/search?queryText=${q}`;
  }
}

/** The restaurant's own website for takeout, if it is http(s). */
export function takeoutUrl(website: string | null | undefined): string | null {
  if (!website) return null;
  const w = website.trim();
  return /^https?:\/\//i.test(w) ? w : null;
}
