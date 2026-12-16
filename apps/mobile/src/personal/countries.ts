/**
 * Country name → ISO 3166-1 alpha-2 code, for a flag emoji on the placeholder
 * dish visual.  Unknown names fall back to initials.
 */

const ISO2: Record<string, string> = {
  afghanistan: 'AF', argentina: 'AR', armenia: 'AM', australia: 'AU', austria: 'AT',
  bangladesh: 'BD', belgium: 'BE', bolivia: 'BO', brazil: 'BR', burma: 'MM', cambodia: 'KH',
  canada: 'CA', chile: 'CL', china: 'CN', colombia: 'CO', 'costa rica': 'CR', cuba: 'CU',
  'czech republic': 'CZ', czechia: 'CZ', denmark: 'DK', 'dominican republic': 'DO',
  ecuador: 'EC', egypt: 'EG', 'el salvador': 'SV', england: 'GB', eritrea: 'ER', ethiopia: 'ET',
  fiji: 'FJ', finland: 'FI', france: 'FR', georgia: 'GE', germany: 'DE', ghana: 'GH',
  greece: 'GR', guatemala: 'GT', haiti: 'HT', honduras: 'HN', 'hong kong': 'HK', hungary: 'HU',
  iceland: 'IS', india: 'IN', indonesia: 'ID', iran: 'IR', iraq: 'IQ', ireland: 'IE',
  israel: 'IL', italy: 'IT', jamaica: 'JM', japan: 'JP', jordan: 'JO', kenya: 'KE',
  korea: 'KR', 'south korea': 'KR', 'north korea': 'KP', laos: 'LA', lebanon: 'LB',
  macau: 'MO', malaysia: 'MY', mexico: 'MX', mongolia: 'MN', morocco: 'MA', myanmar: 'MM',
  nepal: 'NP', netherlands: 'NL', 'new zealand': 'NZ', nicaragua: 'NI', nigeria: 'NG',
  norway: 'NO', pakistan: 'PK', palestine: 'PS', panama: 'PA', peru: 'PE', philippines: 'PH',
  poland: 'PL', portugal: 'PT', 'puerto rico': 'PR', romania: 'RO', russia: 'RU',
  'saudi arabia': 'SA', scotland: 'GB', senegal: 'SN', singapore: 'SG', somalia: 'SO',
  'south africa': 'ZA', spain: 'ES', 'sri lanka': 'LK', sweden: 'SE', switzerland: 'CH',
  syria: 'SY', taiwan: 'TW', thailand: 'TH', tibet: 'CN', trinidad: 'TT',
  'trinidad and tobago': 'TT', tunisia: 'TN', turkey: 'TR', 'türkiye': 'TR', ukraine: 'UA',
  'united arab emirates': 'AE', 'united kingdom': 'GB', uk: 'GB', 'united states': 'US',
  usa: 'US', uruguay: 'UY', uzbekistan: 'UZ', venezuela: 'VE', vietnam: 'VN', 'viet nam': 'VN',
  wales: 'GB', yemen: 'YE',
};

export function countryCode(country: string): string | null {
  return ISO2[country.trim().toLowerCase()] ?? null;
}

/** Flag emoji for a country name, or null when the name is not mapped. */
export function flagEmoji(country: string): string | null {
  const code = countryCode(country);
  if (!code) return null;
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** "United States" → "US", "Japan" → "JA". */
export function countryInitials(country: string): string {
  const words = country.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const PALETTE = [
  '#c7361f', '#d9822b', '#b5892a', '#4f8a3c', '#2f8f83', '#2c6fb0',
  '#5b4fb5', '#9b3f9e', '#b83d6e', '#7a5a3a', '#3d6b5a', '#8a3b2a',
] as const;

/** A stable color per country (simple string hash). */
export function countryColor(country: string): string {
  let h = 0;
  for (const ch of country.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const ADJECTIVE: Record<string, string> = {
  australia: 'Australian', canada: 'Canadian', china: 'Chinese', france: 'French',
  greece: 'Greek', 'hong kong': 'Hong Kong-style', india: 'Indian', italy: 'Italian',
  japan: 'Japanese', korea: 'Korean', 'south korea': 'Korean', 'north korea': 'Korean',
  laos: 'Lao', lebanon: 'Lebanese', mexico: 'Mexican', philippines: 'Filipino',
  portugal: 'Portuguese', spain: 'Spanish', taiwan: 'Taiwanese', thailand: 'Thai',
  turkey: 'Turkish', 'türkiye': 'Turkish', 'united kingdom': 'British', uk: 'British',
  'united states': 'American', usa: 'American', vietnam: 'Vietnamese', 'viet nam': 'Vietnamese',
  burma: 'Burmese', myanmar: 'Burmese', indonesia: 'Indonesian', malaysia: 'Malaysian',
  peru: 'Peruvian', ethiopia: 'Ethiopian', germany: 'German', iran: 'Persian',
  israel: 'Israeli', morocco: 'Moroccan', nepal: 'Nepali', pakistan: 'Pakistani',
  singapore: 'Singaporean', 'sri lanka': 'Sri Lankan', brazil: 'Brazilian', cuba: 'Cuban',
};

/** "Thai" for Thailand, etc.; null when the country is not mapped. */
export function countryAdjective(country: string): string | null {
  return ADJECTIVE[country.trim().toLowerCase()] ?? null;
}
