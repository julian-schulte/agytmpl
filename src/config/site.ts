export const SITE_CONFIG = {
  brandName: 'AGY TEMPLATES',
  brandShort: 'AGY',
  fullTitle: 'AGY TEMPLATES — Antigravity & Gemini Component Registry',
  siteUrl: 'https://agytmpl.ryzone.de',
  hostDomain: 'ryzone.de',
  hostUrl: 'https://ryzone.de',
  sourceRepo: 'julian-schulte/antigravity-templates',
  sourceBranch: 'main',
  sourceRepoUrl: 'https://github.com/julian-schulte/antigravity-templates',
  deployRepoUrl: 'https://github.com/julian-schulte/agytmpl.git',
  upstreamSiteUrl: 'https://www.aitmpl.com/',
  upstreamRepo: 'davila7/claude-code-templates',
  upstreamRepoUrl: 'https://github.com/davila7/claude-code-templates',
  upstreamLicenseUrl: 'https://github.com/davila7/claude-code-templates/blob/main/LICENSE',
  rawBaseUrl: 'https://raw.githubusercontent.com/julian-schulte/antigravity-templates/main',
  legal: {
    name: import.meta.env.PUBLIC_LEGAL_NAME || '[Full Name / Vor- und Nachname]',
    street: import.meta.env.PUBLIC_LEGAL_STREET || '[Street & House Number / Straße und Hausnummer]',
    postalCity: import.meta.env.PUBLIC_LEGAL_CITY || '[Postal Code & City / PLZ und Ort]',
    countryDe: import.meta.env.PUBLIC_LEGAL_COUNTRY_DE || 'Deutschland',
    countryEn: import.meta.env.PUBLIC_LEGAL_COUNTRY_EN || 'Germany',
    email: import.meta.env.PUBLIC_LEGAL_EMAIL || 'hi@ryzone.de',
    authorityEn: import.meta.env.PUBLIC_LEGAL_AUTHORITY_EN || '',
    authorityDe: import.meta.env.PUBLIC_LEGAL_AUTHORITY_DE || '',
    hostProvider: 'IONOS SE',
    hostAddressDe: 'Elgendorfer Str. 57, 56410 Montabaur, Deutschland',
    hostAddressEn: 'Elgendorfer Str. 57, 56410 Montabaur, Germany',
    hostPrivacyUrl: 'https://www.ionos.de/terms-gtc/terms-privacy',
  },
} as const;

export function withBase(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const clean = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${clean}` : clean;
}

export function encodeProtectedText(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).split('').reverse().join('');
}
