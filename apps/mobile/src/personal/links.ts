/**
 * Hand-off links after Go (D050).  Nosh never orders; it opens another app.
 *
 * Delivery links are a stand-in: each opens the delivery app's *search* for the
 * restaurant name and its city, until a source (for example MealMe) provides
 * real per-restaurant links (D051, open question 31).
 */

import type { DeliveryApp } from './events';

/** The city of picks saved before areas existed. */
export const FIRST_CITY = 'San Mateo';

export function fullAddress(address: string, city: string = FIRST_CITY): string {
  const a = address.trim();
  return a.toLowerCase().includes(city.toLowerCase()) || /,\s*CA\b/.test(a) ? a : `${a}, ${city}, CA`;
}

/** Apple Maps directions to the restaurant's address. */
export function appleMapsDirectionsUrl(address: string, city: string = FIRST_CITY): string {
  return `https://maps.apple.com/?daddr=${encodeURIComponent(fullAddress(address, city))}`;
}

export const DELIVERY_APPS: { app: DeliveryApp; label: string }[] = [
  { app: 'doordash', label: 'DoorDash' },
  { app: 'ubereats', label: 'Uber Eats' },
  { app: 'grubhub', label: 'Grubhub' },
];

/** A search in the delivery app for "<restaurant> <city>" (not a direct restaurant link). */
export function deliverySearchUrl(app: DeliveryApp, restaurant: string, city: string = FIRST_CITY): string {
  const q = encodeURIComponent(`${restaurant} ${city}`);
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
