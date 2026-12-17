export const SITE_CONFIG = {
  brandName: 'AGY TEMPLATES',
  brandShort: 'AGY',
  fullTitle: 'AGY TEMPLATES — by RYZONE',
  hostDomain: 'ryzone.de',
  hostUrl: 'https://ryzone.de',
  sourceRepo: 'julian-schulte/antigravity-templates',
  sourceBranch: 'main',
  sourceRepoUrl: 'https://github.com/julian-schulte/antigravity-templates',
  deployRepoUrl: 'https://github.com/julian-schulte/agytmpl.git',
  upstreamSiteUrl: 'https://www.aitmpl.com/',
  upstreamRepo: 'davila7/claude-code-templates',
  upstreamRepoUrl: 'https://github.com/davila7/claude-code-templates',
  rawBaseUrl: 'https://raw.githubusercontent.com/julian-schulte/antigravity-templates/main',
} as const;

export function withBase(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const clean = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${clean}` : clean;
}
