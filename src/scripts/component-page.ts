import {
  ALLOWED_TYPES,
  DEFAULT_REPO_URL,
  buildOpenInAntigravityUrl,
  buildSingleInstall,
  detectDefaultShell,
  ensureFallbackContent,
  fetchComponentRawContent,
  getCanonicalShareUrl,
  getComponentUrl,
  getShellFileExt,
  getShellLabel,
  isAllowedRawUrl,
  sanitizeGithubUrl,
  type ClientCatalogItem,
  type InstallScope,
  type ShellKind,
} from './component-utils';
import { parseFrontmatter, renderStyledJsonView, renderStyledMarkdown } from './markdown-renderer';
import {
  generateWQuestionsSummary,
  type PreGeneratedAiSummary,
  type WQuestionAnswer,
} from './skill-summary';
import { escapeHtml, formatAcronyms, renderTypeIconSvg } from './type-icons';
import { trackTelemetry } from './telemetry';

type ReadMode = 'rendered' | 'summary' | 'raw' | 'license';

interface RepoLicense {
  filename: string;
  content: string;
  githubUrl: string;
}

const KNOWN_GITHUB_AUTHORS: Record<string, string> = {
  'antigravity-templates': DEFAULT_REPO_URL,
  'julian-schulte': 'https://github.com/julian-schulte',
  'vercel engineering': 'https://github.com/vercel',
  vercel: 'https://github.com/vercel',
  anthropic: 'https://github.com/anthropics',
  anthropics: 'https://github.com/anthropics',
  'orchestra research': 'https://github.com/Orchestra-Research',
  railway: 'https://github.com/railwayapp',
  'theo browne': 'https://github.com/t3dotgg',
  google: 'https://github.com/google',
  openai: 'https://github.com/openai',
};

function extractFrontmatterAuthor(rawContent?: string): string {
  if (!rawContent) return '';
  const { meta } = parseFrontmatter(rawContent);
  const direct = meta.author || meta.creator || meta.maintainer || '';
  if (direct.trim()) return direct.trim();

  const fmBlock = rawContent.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  if (!fmBlock) return '';
  const nested = fmBlock[1].match(/^\s+(?:author|creator|maintainer)\s*:\s*["']?([^"'\n#]+)["']?/m);
  return nested ? nested[1].trim() : '';
}

interface AuthorInfo {
  name: string;
  url: string;
}

const GENERIC_AUTHORS = new Set(['', 'antigravity-templates', 'claude-code-templates']);

function getExplicitAuthorName(comp: ClientCatalogItem, rawContent?: string): string {
  const fmAuthor = extractFrontmatterAuthor(rawContent);
  if (fmAuthor && !GENERIC_AUTHORS.has(fmAuthor.toLowerCase())) return fmAuthor;
  const catAuthor = (comp.author || '').trim();
  if (catAuthor && !GENERIC_AUTHORS.has(catAuthor.toLowerCase())) return catAuthor;
  return '';
}

function buildAuthorInfo(displayName: string, fallbackGithubUrl?: string): AuthorInfo {
  const cleanName = displayName.trim() || 'antigravity-templates';
  const normalized = cleanName.toLowerCase();

  if (KNOWN_GITHUB_AUTHORS[normalized]) {
    return { name: cleanName, url: KNOWN_GITHUB_AUTHORS[normalized] };
  }

  const explicitUrl = cleanName.match(/https:\/\/github\.com\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?/i);
  if (explicitUrl) {
    return { name: cleanName, url: sanitizeGithubUrl(explicitUrl[0]) };
  }

  const repoRef = cleanName.match(/\(([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\)/);
  if (repoRef) {
    return { name: cleanName, url: sanitizeGithubUrl(`https://github.com/${repoRef[1]}`) };
  }

  const strippedHandle = cleanName.replace(/^@/, '');
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(strippedHandle)) {
    return { name: cleanName, url: `https://github.com/${encodeURIComponent(strippedHandle)}` };
  }

  return { name: cleanName, url: sanitizeGithubUrl(fallbackGithubUrl) };
}

function extractRepoPathFromRawUrl(rawUrl?: string): string | null {
  if (!isAllowedRawUrl(rawUrl)) return null;
  const m = rawUrl.match(/^https:\/\/raw\.githubusercontent\.com\/julian-schulte\/antigravity-templates\/[^/]+\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function fetchGitCommitAuthor(comp: ClientCatalogItem): Promise<AuthorInfo | null> {
  const repoPath = extractRepoPathFromRawUrl(comp.rawUrl);
  if (!repoPath) return null;

  const cacheKey = `agy-git-author:${repoPath}`;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as AuthorInfo;
      if (parsed?.name && parsed?.url) return parsed;
    }
  } catch {
    // ignore storage errors
  }

  try {
    const apiUrl =
      'https://api.github.com/repos/julian-schulte/antigravity-templates/commits?path=' +
      encodeURIComponent(repoPath) +
      '&per_page=10';
    const res = await fetch(apiUrl, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return null;

    const commits = (await res.json()) as Array<{
      author?: { login?: string; html_url?: string } | null;
      commit?: { author?: { name?: string } };
    }>;
    if (!Array.isArray(commits) || !commits.length) return null;

    // Prefer the earliest non-bot GitHub user commit that added the file
    const humanCommits = commits.filter(
      (c) => c.author?.login && !/\[bot\]$/i.test(c.author.login),
    );
    const chosen =
      (humanCommits.length ? humanCommits[humanCommits.length - 1] : null) ||
      commits[commits.length - 1];

    const login = chosen?.author?.login?.trim();
    const fallbackName = chosen?.commit?.author?.name?.trim();
    const resolved: AuthorInfo | null = login
      ? {
          name: login,
          url: sanitizeGithubUrl(chosen.author?.html_url || `https://github.com/${encodeURIComponent(login)}`),
        }
      : fallbackName
        ? buildAuthorInfo(fallbackName, comp.githubUrl)
        : null;

    if (resolved) {
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify(resolved));
      } catch {
        // ignore storage quota
      }
    }
    return resolved;
  } catch {
    return null;
  }
}

async function fetchRepoLicense(comp: ClientCatalogItem): Promise<RepoLicense | null> {
  if (!isAllowedRawUrl(comp.rawUrl)) return null;
  if (!/\/(?:SKILL|AGENTS)\.md$|\/plugin\.json$/i.test(comp.rawUrl)) return null;

  const baseRawDir = comp.rawUrl.replace(/\/[^/]+$/, '');
  const baseGithubDir = comp.githubUrl
    ? sanitizeGithubUrl(comp.githubUrl).replace(/\/[^/]+$/, '')
    : DEFAULT_REPO_URL;

  for (const filename of ['LICENSE.txt', 'LICENSE', 'LICENSE.md']) {
    const rawCandidate = `${baseRawDir}/${filename}`;
    if (!isAllowedRawUrl(rawCandidate)) continue;
    try {
      const res = await fetch(rawCandidate);
      if (res.ok) {
        const text = (await res.text()).trim();
        if (text) {
          const githubUrl =
            baseGithubDir !== DEFAULT_REPO_URL
              ? sanitizeGithubUrl(`${baseGithubDir}/${filename}`)
              : DEFAULT_REPO_URL;
          return { filename, content: text, githubUrl };
        }
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

function parseRouteTarget(): { type: string; slug: string } | null {
  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('id')?.trim();
  if (queryId && queryId.includes('/')) {
    const parts = queryId.replace(/^\/+|\/+$/g, '').split('/');
    const type = parts[0].toLowerCase();
    const slug = parts.slice(1).join('/');
    if (ALLOWED_TYPES.has(type) && slug) return { type, slug };
  }

  const base = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  let pathname = window.location.pathname;
  if (base && pathname.startsWith(base)) {
    pathname = pathname.slice(base.length);
  }
  const clean = pathname.replace(/^\/+|\/+$/g, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const type = decodeURIComponent(parts[0]).toLowerCase();
    const slug = parts.slice(1).map((p) => decodeURIComponent(p)).join('/');
    if (ALLOWED_TYPES.has(type) && slug) return { type, slug };
  }
  return null;
}

function extractBackdropLines(comp: ClientCatalogItem): {
  displayTokens: string[];
  codeLines: string[];
} {
  const displayName = formatAcronyms(comp.name).toUpperCase();
  const displayTokens = [
    displayName,
    comp.category.toUpperCase(),
    comp.antigravityKind.toUpperCase(),
    comp.slug.toUpperCase(),
    'ANTIGRAVITY',
    'RYZONE',
  ];

  const codeLines: string[] = [
    `name: "${comp.slug}"`,
    `path: "${comp.workspacePath}"`,
    `npx agytmpl add ${comp.type}/${comp.slug}`,
    `antigravity://open?skill=${comp.slug}`,
    `category: "${comp.category}" // ${comp.antigravityKind}`,
  ];

  const raw = comp.fileContent || '';
  if (raw) {
    const rawLines = raw
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length >= 14 &&
          l.length <= 96 &&
          l !== '---' &&
          !l.startsWith('```') &&
          !l.startsWith('http'),
      );

    // Pick crisp headings, YAML keys, commands, and instruction lines
    const prioritized = rawLines.filter(
      (l) => /^#{1,3}\s+|^[a-z_-]+\s*:|\$|curl|python|node|npm|npx|git|POST|GET|export|function|const /i.test(l),
    );
    const pool = [...prioritized, ...rawLines];
    const seen = new Set(codeLines.map((c) => c.toLowerCase()));
    for (const line of pool) {
      const cleaned = line.replace(/\s+/g, ' ').slice(0, 72);
      if (!seen.has(cleaned.toLowerCase())) {
        seen.add(cleaned.toLowerCase());
        codeLines.push(cleaned);
      }
      if (codeLines.length >= 18) break;
    }

    // Also pull 2-3 short headings into display tokens
    const headings = Array.from(raw.matchAll(/^#{1,2}\s+([^\n#]{4,32})$/gm))
      .map((m) => m[1].replace(/[`*_#]/g, '').trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 3);
    for (const h of headings) {
      if (!displayTokens.includes(h)) displayTokens.push(h);
    }
  }

  return { displayTokens, codeLines };
}

let backdropScrollBound = false;
let backdropTargetScroll = 0;
let backdropCurrentScroll = 0;
let backdropRafId = 0;

function bindBackdropScrollParallax() {
  if (backdropScrollBound) return;
  backdropScrollBound = true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const scroller = document.getElementById('main-content');
  const readScroll = () => (scroller ? scroller.scrollTop : window.scrollY || 0);

  const step = () => {
    const diff = backdropTargetScroll - backdropCurrentScroll;
    if (Math.abs(diff) < 0.25) {
      backdropCurrentScroll = backdropTargetScroll;
      backdropRafId = 0;
    } else {
      backdropCurrentScroll += diff * 0.12;
      backdropRafId = window.requestAnimationFrame(step);
    }

    document.querySelectorAll<HTMLElement>('.agy-skill-bg-mover').forEach((el) => {
      const speed = Number(el.dataset.speed || 0);
      const shift = Math.max(-520, Math.min(520, backdropCurrentScroll * speed));
      el.style.setProperty('--scroll-x', `${shift.toFixed(2)}px`);
    });
  };

  const onScroll = () => {
    backdropTargetScroll = readScroll();
    if (!backdropRafId) {
      backdropRafId = window.requestAnimationFrame(step);
    }
  };

  scroller?.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
}

function renderDiagonalBackdrop(comp: ClientCatalogItem) {
  const stage = document.getElementById('comp-bg-stage');
  const plane = document.getElementById('comp-bg-plane');
  if (!stage || !plane) return;

  const { displayTokens, codeLines } = extractBackdropLines(comp);
  const laneSpecs: Array<{
    kind: 'display' | 'code';
    dir: 'fwd' | 'rev';
    speed: number;
    baseShift: string;
    delayMs: number;
    offset: number;
  }> = [
    { kind: 'display', dir: 'fwd', speed: 0.14, baseShift: '-160px', delayMs: 0, offset: 0 },
    { kind: 'code', dir: 'rev', speed: -0.2, baseShift: '-240px', delayMs: 60, offset: 0 },
    { kind: 'display', dir: 'rev', speed: -0.12, baseShift: '-200px', delayMs: 120, offset: 2 },
    { kind: 'code', dir: 'fwd', speed: 0.22, baseShift: '-280px', delayMs: 180, offset: 4 },
    { kind: 'display', dir: 'fwd', speed: 0.15, baseShift: '-140px', delayMs: 240, offset: 4 },
    { kind: 'code', dir: 'rev', speed: -0.18, baseShift: '-220px', delayMs: 300, offset: 8 },
  ];

  // Render the diagonal backdrop exactly ONCE so it never shifts or snaps mid-load
  if (plane.dataset.rendered === 'true') return;
  plane.dataset.rendered = 'true';

  laneSpecs.forEach((lane) => {
    let segment = '';
    if (lane.kind === 'display') {
      const items: string[] = [];
      for (let i = 0; i < 6; i++) {
        const tok = displayTokens[(lane.offset + i) % displayTokens.length];
        items.push(`<span>${escapeHtml(tok)}</span><span class="agy-bg-sep">//</span>`);
      }
      segment = items.join('');
    } else {
      const items: string[] = [];
      for (let i = 0; i < 5; i++) {
        const line = codeLines[(lane.offset + i) % codeLines.length];
        items.push(
          `<span><span class="agy-bg-dim">&gt; </span>${escapeHtml(line)}</span><span class="agy-bg-dim">///</span>`,
        );
      }
      segment = items.join('');
    }

    const trackHtml =
      `<div class="agy-skill-bg-track">${segment}</div>` +
      `<div class="agy-skill-bg-track" aria-hidden="true">${segment}</div>`;

    const cls = lane.kind === 'display' ? 'agy-skill-bg-display' : 'agy-skill-bg-code';
    const laneEl = document.createElement('div');
    laneEl.className = `agy-skill-bg-lane ${cls}`;
    laneEl.dataset.dir = lane.dir;
    laneEl.style.setProperty('--lane-delay', `${lane.delayMs}ms`);

    const moverEl = document.createElement('div');
    moverEl.className = 'agy-skill-bg-mover';
    moverEl.dataset.speed = String(lane.speed);
    moverEl.style.setProperty('--base-shift', lane.baseShift);
    moverEl.innerHTML = trackHtml;

    laneEl.appendChild(moverEl);
    plane.appendChild(laneEl);
  });

  // Double-rAF guarantees initial frame is committed before smooth intro transition begins
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      stage.dataset.ready = 'true';
    });
  });

  bindBackdropScrollParallax();
}

function renderWAnswerHtml(answer: WQuestionAnswer): string {
  if (answer.points && answer.points.length >= 2) {
    return (
      '<ol class="agy-w-list">' +
      answer.points
        .map(
          (pt, idx) =>
            `<li><span class="agy-w-num">${idx + 1}.</span><span>${escapeHtml(pt)}</span></li>`,
        )
        .join('') +
      '</ol>'
    );
  }
  return `<p class="agy-w-text">${escapeHtml(answer.text || answer.points?.[0] || '')}</p>`;
}

(function initComponentPage() {
  const loadingEl = document.getElementById('comp-loading-state');
  const notFoundEl = document.getElementById('comp-not-found');
  const bodyEl = document.getElementById('comp-main-body');
  if (!loadingEl || !notFoundEl || !bodyEl) return;

  const basePrefix = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  const route = parseRouteTarget();

  let activeComp: ClientCatalogItem | null = null;
  let activeScope: InstallScope = 'workspace';
  let activeShell: ShellKind = detectDefaultShell();
  let activeReadMode: ReadMode = 'rendered';
  let activeLicense: RepoLicense | null = null;
  let gitCommitAuthor: AuthorInfo | null = null;
  let gitAuthorResolved = false;
  let preGeneratedSummary: PreGeneratedAiSummary | null = null;

  async function fetchPreGeneratedSummary(
    type: string,
    compId: string,
  ): Promise<PreGeneratedAiSummary | null> {
    try {
      const res = await fetch(`${basePrefix}/catalog/summaries/${encodeURIComponent(type)}.json`);
      if (!res.ok) return null;
      const data = (await res.json()) as { items?: Record<string, PreGeneratedAiSummary> };
      return data?.items?.[compId] || null;
    } catch {
      return null;
    }
  }

  const typeLabelMap: Record<string, string> = {
    skills: 'Skills',
    agents: 'Agents',
    commands: 'Commands',
    settings: 'Settings',
    hooks: 'Hooks',
    mcps: 'MCPs',
    mods: 'Mods',
    plugins: 'Plugins',
  };

  function showToast(msg: string) {
    if (window.__agyTemplates?.showToast) {
      window.__agyTemplates.showToast(msg);
      return;
    }
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    window.clearTimeout(window.__agyToastTimer);
    window.__agyToastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2400);
  }

  function copyText(text: string, msg: string) {
    if (window.__agyTemplates?.copyText) {
      window.__agyTemplates.copyText(text, msg);
      return;
    }
    navigator.clipboard?.writeText(text).then(() => showToast(msg)).catch(() => {});
  }

  function downloadFile(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Downloaded ' + filename);
  }

  function showNotFound() {
    loadingEl?.classList.add('hidden');
    bodyEl?.classList.add('hidden');
    notFoundEl?.classList.remove('hidden');
    const titleEl = document.getElementById('comp-title');
    if (titleEl) titleEl.textContent = 'Component Not Found';
  }

  function syncSidebarHighlight(type: string) {
    document.querySelectorAll<HTMLAnchorElement>('.sidebar-nav-link').forEach((link) => {
      const href = link.getAttribute('href') || '';
      const active = href === `/${type}` || href === `${basePrefix}/${type}`;
      link.dataset.active = active ? 'true' : 'false';
    });
  }

  function syncStackButton() {
    if (!activeComp) return;
    const btn = document.getElementById('comp-stack-toggle');
    const label = document.getElementById('comp-stack-label');
    if (!btn) return;
    const inStack = window.__agyTemplates?.isInStack(activeComp.id) ?? false;
    btn.dataset.active = inStack ? 'true' : 'false';
    if (label) label.textContent = inStack ? 'In Stack' : 'Add to Stack';
  }

  function renderSummaryAndHeroMeta(comp: ClientCatalogItem) {
    const summary = generateWQuestionsSummary(comp, comp.fileContent, preGeneratedSummary);

    const descEl = document.getElementById('comp-desc');
    const outcomeEl = document.getElementById('comp-w-outcome');
    const useCasesEl = document.getElementById('comp-w-usecases');
    const requirementsEl = document.getElementById('comp-w-requirements');
    const workflowEl = document.getElementById('comp-w-workflow');

    if (descEl) descEl.textContent = summary.shortDescription;
    if (outcomeEl) outcomeEl.innerHTML = renderWAnswerHtml(summary.outcome);
    if (useCasesEl) useCasesEl.innerHTML = renderWAnswerHtml(summary.useCases);
    if (requirementsEl) requirementsEl.innerHTML = renderWAnswerHtml(summary.requirements);
    if (workflowEl) workflowEl.innerHTML = renderWAnswerHtml(summary.workflow);
  }

  function renderInstallBox(comp: ClientCatalogItem) {
    const targetEl = document.getElementById('comp-target-path');
    const codeEl = document.getElementById('comp-install-code');
    const npxNote = document.getElementById('comp-npx-note');
    const dlScriptBtn = document.getElementById('comp-download-script-btn');
    const openAgyBtn = document.getElementById('comp-open-agy-btn') as HTMLAnchorElement | null;

    const target = activeScope === 'workspace' ? comp.workspacePath : comp.globalPath;
    if (targetEl) targetEl.textContent = target;
    if (codeEl) codeEl.textContent = buildSingleInstall(comp, activeScope, activeShell);
    if (npxNote) npxNote.classList.toggle('hidden', activeShell !== 'npx');
    if (dlScriptBtn) dlScriptBtn.classList.toggle('hidden', activeShell === 'npx');
    if (openAgyBtn) openAgyBtn.href = buildOpenInAntigravityUrl(comp, activeScope);

    document.querySelectorAll('.cp-scope-btn').forEach((b) => {
      const on = b.getAttribute('data-cp-scope') === activeScope;
      b.className =
        'cp-scope-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
        (on
          ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
          : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
    });

    document.querySelectorAll('.cp-shell-btn').forEach((b) => {
      const on = b.getAttribute('data-cp-shell') === activeShell;
      b.className =
        'cp-shell-btn px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ' +
        (on
          ? 'border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
          : 'border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]');
    });
  }

  function renderReadView(comp: ClientCatalogItem) {
    const renderedEl = document.getElementById('comp-rendered-view');
    const summaryWrap = document.getElementById('comp-summary-view');
    const rawWrap = document.getElementById('comp-raw-view');
    const rawCode = document.getElementById('comp-raw-code');
    const licenseWrap = document.getElementById('comp-license-view');
    const licenseFilenameEl = document.getElementById('comp-license-filename');
    const licenseGhLink = document.getElementById('comp-license-gh-link') as HTMLAnchorElement | null;
    const licenseCodeEl = document.getElementById('comp-license-code');
    const readerActions = document.getElementById('comp-reader-actions');
    const copyFileLabel = document.getElementById('comp-copy-file-label');
    const dlFileLabel = document.getElementById('comp-download-file-label');
    const content = ensureFallbackContent(comp);

    if (activeReadMode === 'license' && !activeLicense) {
      activeReadMode = 'rendered';
    }

    if (rawCode) rawCode.textContent = content;
    if (renderedEl) {
      const trimmed = content.trim();
      const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
      const isMarkdown =
        comp.antigravityKind === 'SKILL.md' ||
        comp.antigravityKind === 'AGENTS.md' ||
        !looksJson;
      renderedEl.innerHTML = isMarkdown
        ? renderStyledMarkdown(content)
        : renderStyledJsonView(content, comp.antigravityKind);
    }

    if (activeLicense) {
      if (licenseFilenameEl) licenseFilenameEl.textContent = activeLicense.filename;
      if (licenseGhLink) licenseGhLink.href = activeLicense.githubUrl;
      if (licenseCodeEl) licenseCodeEl.textContent = activeLicense.content;
    }

    if (renderedEl) renderedEl.classList.toggle('hidden', activeReadMode !== 'rendered');
    if (summaryWrap) summaryWrap.classList.toggle('hidden', activeReadMode !== 'summary');
    if (rawWrap) rawWrap.classList.toggle('hidden', activeReadMode !== 'raw');
    if (licenseWrap) licenseWrap.classList.toggle('hidden', activeReadMode !== 'license' || !activeLicense);
    if (readerActions) readerActions.classList.toggle('hidden', activeReadMode === 'summary');

    if (copyFileLabel) {
      copyFileLabel.textContent = activeReadMode === 'license' ? 'Copy License' : 'Copy';
    }
    if (dlFileLabel) {
      dlFileLabel.textContent = activeReadMode === 'license' ? 'Download License' : 'Download';
    }

    document.querySelectorAll('.cp-read-btn').forEach((b) => {
      const mode = b.getAttribute('data-cp-read');
      const hideLicense = mode === 'license' && !activeLicense;
      const on = mode === activeReadMode;
      b.classList.toggle('hidden', hideLicense);
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function renderRelated(comp: ClientCatalogItem, allOfType: ClientCatalogItem[]) {
    const section = document.getElementById('comp-related-section');
    const grid = document.getElementById('comp-related-grid');
    const allLink = document.getElementById('comp-related-all-link') as HTMLAnchorElement | null;
    if (!section || !grid) return;

    const sameCat = allOfType.filter((c) => c.id !== comp.id && c.category === comp.category);
    const others = allOfType.filter((c) => c.id !== comp.id && c.category !== comp.category);
    const picks = [...sameCat, ...others].slice(0, 4);
    if (!picks.length) return;

    if (allLink) {
      allLink.href = `${basePrefix}/${comp.type}`;
      allLink.textContent = `View all ${typeLabelMap[comp.type] || comp.type} →`;
    }

    const iconSvg = renderTypeIconSvg(comp.type, 16);
    grid.innerHTML = picks
      .map((item) => {
        const href = getComponentUrl(item.type, item.slug, basePrefix);
        return (
          `<a href="${escapeHtml(href)}" class="group rounded-xl border ry-glass ry-card-interactive p-4 flex items-start gap-3">` +
          `<span class="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border" style="background-color:var(--ry-green-subtle);border-color:var(--ry-green-border);color:var(--ry-green);">${iconSvg}</span>` +
          `<span class="min-w-0 flex-1">` +
          `<span class="block font-ui-mono text-[13px] font-bold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] truncate">${escapeHtml(formatAcronyms(item.name))}</span>` +
          `<span class="block text-[12px] text-[var(--color-text-secondary)] line-clamp-2 mt-0.5">${escapeHtml(item.description)}</span>` +
          `</span>` +
          `</a>`
        );
      })
      .join('');

    section.classList.remove('hidden');
  }

  function renderAuthorBadge(comp: ClientCatalogItem) {
    const authorLink = document.getElementById('comp-author-link') as HTMLAnchorElement | null;
    const authorName = document.getElementById('comp-author-name');
    const authorSep = document.getElementById('comp-author-sep');
    if (!authorLink || !authorName) return;

    const explicit = getExplicitAuthorName(comp, comp.fileContent);
    let info: AuthorInfo | null = null;
    if (explicit) {
      info = buildAuthorInfo(explicit, comp.githubUrl);
    } else if (gitCommitAuthor) {
      info = gitCommitAuthor;
    } else if (gitAuthorResolved) {
      info = buildAuthorInfo(comp.author || 'antigravity-templates', comp.githubUrl);
    }

    if (!info) {
      authorLink.classList.add('hidden');
      authorLink.classList.remove('inline-flex');
      authorSep?.classList.add('hidden');
      return;
    }

    authorLink.href = info.url;
    authorLink.title = `${info.name} on GitHub`;
    authorName.textContent = info.name;
    authorLink.classList.remove('hidden');
    authorLink.classList.add('inline-flex');
    authorSep?.classList.remove('hidden');
  }

  function updateComponentSeoMeta(comp: ClientCatalogItem) {
    const displayName = formatAcronyms(comp.name);
    const typeLabel = typeLabelMap[comp.type] || comp.type;
    const pageTitle = `${displayName} — ${typeLabel} — AGY TEMPLATES`;
    const canonical = `https://agytmpl.ryzone.de/${encodeURIComponent(comp.type)}/${encodeURIComponent(comp.slug)}`;
    const cleanDesc = (comp.description || `Install ${displayName} for Antigravity & Gemini.`)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

    document.title = pageTitle;

    const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    setMeta('meta[name="description"]', 'name', 'description', cleanDesc);
    setMeta('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    setMeta('meta[property="og:description"]', 'property', 'og:description', cleanDesc);
    setMeta('meta[property="og:url"]', 'property', 'og:url', canonical);
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', cleanDesc);

    let canonicalEl = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.href = canonical;

    const ldId = 'comp-jsonld';
    let ldEl = document.getElementById(ldId) as HTMLScriptElement | null;
    if (!ldEl) {
      ldEl = document.createElement('script');
      ldEl.id = ldId;
      ldEl.type = 'application/ld+json';
      document.head.appendChild(ldEl);
    }
    ldEl.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareSourceCode',
      name: displayName,
      description: cleanDesc,
      url: canonical,
      codeRepository: sanitizeGithubUrl(comp.githubUrl),
      programmingLanguage: comp.antigravityKind,
      keywords: [comp.category, comp.type, comp.antigravityKind, 'Antigravity', 'Gemini'],
      isPartOf: {
        '@type': 'DataCatalog',
        name: 'AGY TEMPLATES',
        url: 'https://agytmpl.ryzone.de',
      },
    });
  }

  function renderHeader(comp: ClientCatalogItem) {
    const displayName = formatAcronyms(comp.name);
    const typeLabel = typeLabelMap[comp.type] || comp.type;
    updateComponentSeoMeta(comp);
    syncSidebarHighlight(comp.type);

    const backLink = document.getElementById('comp-back-link') as HTMLAnchorElement | null;
    const backLabel = document.getElementById('comp-back-label');
    const iconBox = document.getElementById('comp-type-icon');
    const titleEl = document.getElementById('comp-title');
    const metaCategory = document.getElementById('comp-meta-category');
    const metaKind = document.getElementById('comp-meta-kind');
    const ghLink = document.getElementById('comp-github-link') as HTMLAnchorElement | null;

    if (backLink) backLink.href = `${basePrefix}/${comp.type}`;
    if (backLabel) backLabel.textContent = typeLabel;
    if (iconBox) iconBox.innerHTML = renderTypeIconSvg(comp.type, 26);
    if (titleEl) titleEl.textContent = displayName;
    if (metaCategory) metaCategory.textContent = comp.category;
    if (metaKind) metaKind.textContent = comp.antigravityKind;
    if (ghLink) ghLink.href = sanitizeGithubUrl(comp.githubUrl);

    renderAuthorBadge(comp);
    renderSecurityStatus(comp);
    syncStackButton();
  }

  function renderSecurityStatus(comp: ClientCatalogItem) {
    const cleanBadge = document.getElementById('comp-sp-clean');
    const noticeBox = document.getElementById('comp-sp-notice');
    const noticeTitle = document.getElementById('comp-sp-notice-title');
    const findingsList = document.getElementById('comp-sp-findings-list');
    const findingsBtnLabel = document.getElementById('comp-sp-findings-btn-label');
    const sec = comp.security;

    if (!sec) {
      cleanBadge?.classList.add('hidden');
      noticeBox?.classList.add('hidden');
      return;
    }

    if (sec.status === 'clean' && sec.issueCount === 0) {
      cleanBadge?.classList.remove('hidden');
      noticeBox?.classList.add('hidden');
      return;
    }

    cleanBadge?.classList.add('hidden');
    noticeBox?.classList.remove('hidden');

    const count = sec.issueCount || sec.issues?.length || 1;
    const plural = count === 1 ? 'finding' : 'findings';
    if (noticeTitle) {
      noticeTitle.textContent = `NVIDIA SkillSpector: ${count} low-severity static ${plural} (Risk Score ${sec.score}/100)`;
    }
    if (findingsBtnLabel) {
      findingsBtnLabel.textContent = `Inspect ${count} ${plural}`;
    }
    if (findingsList) {
      const list = sec.issues || [];
      findingsList.innerHTML = list.length
        ? list
            .map(
              (iss) =>
                `<li class="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-0)]/85 px-3 py-2 text-[12px]">` +
                `<div class="flex flex-wrap items-center gap-2 font-ui-mono text-[11px]">` +
                `<span class="font-bold text-amber-300">${escapeHtml(iss.id || 'NOTE')}</span>` +
                `<span class="text-[var(--color-text-primary)] font-semibold">${escapeHtml(iss.category)}</span>` +
                `<span class="text-[var(--color-text-tertiary)]">· ${escapeHtml(iss.pattern)}</span>` +
                `</div>` +
                (iss.finding
                  ? `<code class="block mt-1 font-ui-mono text-[11px] text-[var(--color-text-secondary)] truncate">${escapeHtml(iss.finding)}</code>`
                  : '') +
                `</li>`,
            )
            .join('')
        : `<li class="text-[12px] text-[var(--color-text-secondary)]">Low-severity static pattern match (Score ${sec.score}/100). No Medium, High, or Critical issues detected.</li>`;
    }
  }

  async function boot() {
    if (!route) {
      showNotFound();
      return;
    }

    const items = window.__agyTemplates?.fetchTypeShard
      ? await window.__agyTemplates.fetchTypeShard(route.type)
      : await fetch(`${basePrefix}/catalog/${route.type}.json`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (d && Array.isArray(d.items) ? (d.items as ClientCatalogItem[]) : []))
          .catch(() => []);

    const fullId = `${route.type}/${route.slug}`;
    const comp =
      items.find((i) => i.slug.toLowerCase() === route.slug.toLowerCase()) ||
      items.find((i) => i.id.toLowerCase() === fullId.toLowerCase()) ||
      items.find((i) => i.slug.toLowerCase() === route.slug.split('/').pop()?.toLowerCase());

    if (!comp) {
      showNotFound();
      return;
    }

    activeComp = comp;
    window.__agyTemplates?.registerComponents([comp]);
    trackTelemetry({ event: 'component_view', id: comp.id, type: comp.type });

    renderHeader(comp);
    renderSummaryAndHeroMeta(comp);
    renderInstallBox(comp);
    renderReadView(comp);
    renderRelated(comp, items);

    loadingEl?.classList.add('hidden');
    bodyEl?.classList.remove('hidden');
    bodyEl?.classList.add('ry-async-enter');

    // Fetch live Markdown / JSON, pre-generated Gemini summary, optional sibling license, and Git author in parallel
    const needsGitAuthor = !getExplicitAuthorName(comp, comp.fileContent);

    const rawFetch = fetchComponentRawContent(comp);
    const aiSummaryFetch = fetchPreGeneratedSummary(comp.type, comp.id);
    const licenseFetch = fetchRepoLicense(comp);
    const gitAuthorFetch = needsGitAuthor ? fetchGitCommitAuthor(comp) : Promise.resolve(null);

    // Wait briefly for live SKILL.md so diagonal backdrop renders ONCE with real code (zero post-load jump)
    const backdropFallbackTimer = window.setTimeout(() => {
      renderDiagonalBackdrop(comp);
    }, 260);

    const [rawResult, aiSummary, repoLicense, commitAuthor] = await Promise.all([
      rawFetch,
      aiSummaryFetch,
      licenseFetch,
      gitAuthorFetch,
    ]);

    window.clearTimeout(backdropFallbackTimer);
    preGeneratedSummary = aiSummary;
    gitCommitAuthor = commitAuthor;
    gitAuthorResolved = true;

    const fallbackNotice = document.getElementById('comp-fallback-notice');
    const fallbackGhLink = document.getElementById('comp-fallback-gh-link') as HTMLAnchorElement | null;
    if (fallbackGhLink) fallbackGhLink.href = sanitizeGithubUrl(comp.githubUrl);

    if (rawResult.content) {
      comp.fileContent = rawResult.content;
      fallbackNotice?.classList.add('hidden');
      fallbackNotice?.classList.remove('flex');
      renderInstallBox(comp);
    } else {
      fallbackNotice?.classList.remove('hidden');
      fallbackNotice?.classList.add('flex');
    }

    renderDiagonalBackdrop(comp);

    if (rawResult.content || aiSummary) {
      renderSummaryAndHeroMeta(comp);
    }

    renderAuthorBadge(comp);

    if (repoLicense) {
      activeLicense = repoLicense;
    }

    if (rawResult.content || repoLicense) {
      renderReadView(comp);
    }
  }

  // Interactive event handlers
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element) || !activeComp) return;

    const scopeBtn = target.closest('[data-cp-scope]');
    if (scopeBtn) {
      activeScope = (scopeBtn.getAttribute('data-cp-scope') as InstallScope) || 'workspace';
      renderInstallBox(activeComp);
      return;
    }

    const shellBtn = target.closest('[data-cp-shell]');
    if (shellBtn) {
      activeShell = (shellBtn.getAttribute('data-cp-shell') as ShellKind) || 'macos';
      renderInstallBox(activeComp);
      return;
    }

    const readBtn = target.closest('[data-cp-read]');
    if (readBtn) {
      const nextMode = (readBtn.getAttribute('data-cp-read') as ReadMode) || 'rendered';
      if (nextMode === 'license' && !activeLicense) return;
      activeReadMode = nextMode;
      renderReadView(activeComp);
      return;
    }

    const codeCopyBtn = target.closest('[data-copy-codeblock]') as HTMLButtonElement | null;
    if (codeCopyBtn) {
      const code = codeCopyBtn.closest('.agy-code-block')?.querySelector('pre code')?.textContent || '';
      if (code) {
        copyText(code, 'Copied code snippet');
        const prev = codeCopyBtn.textContent;
        codeCopyBtn.textContent = 'Copied!';
        window.setTimeout(() => {
          codeCopyBtn.textContent = prev || 'Copy';
        }, 1400);
      }
    }
  });

  const shareLabel = document.getElementById('comp-share-label');
  let shareResetTimer = 0;
  document.getElementById('comp-share-btn')?.addEventListener('click', async () => {
    if (!activeComp) return;
    const shareUrl = getCanonicalShareUrl(activeComp.type, activeComp.slug, basePrefix);
    const shareData = {
      title: `${formatAcronyms(activeComp.name)} — AGY TEMPLATES`,
      text: activeComp.description,
      url: shareUrl,
    };
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled or unsupported -> fall back to copy
      }
    }
    copyText(shareUrl, 'Link copied to clipboard');
    if (shareLabel) {
      shareLabel.textContent = 'Link copied!';
      window.clearTimeout(shareResetTimer);
      shareResetTimer = window.setTimeout(() => {
        shareLabel.textContent = 'Share';
      }, 1600);
    }
  });

  document.getElementById('comp-stack-toggle')?.addEventListener('click', () => {
    if (!activeComp) return;
    window.__agyTemplates?.toggleStack(activeComp.id, activeComp.name);
    syncStackButton();
  });

  // Smooth SkillSpector Findings Drawer Toggle
  const spFindingsToggle = document.getElementById('comp-sp-findings-toggle');
  const spFindingsPanel = document.getElementById('comp-sp-findings-panel');
  spFindingsToggle?.addEventListener('click', () => {
    if (!spFindingsPanel) return;
    const nextOpen = spFindingsPanel.dataset.open !== 'true';
    spFindingsPanel.dataset.open = nextOpen ? 'true' : 'false';
    spFindingsPanel.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    spFindingsToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  });

  // Smooth Install Options Drawer Toggle (Unified 3-button install bar)
  const installOptToggle = document.getElementById('comp-install-options-toggle');
  const installOptPanel = document.getElementById('comp-install-options-panel');
  installOptToggle?.addEventListener('click', () => {
    if (!installOptPanel) return;
    const nextOpen = installOptPanel.dataset.open !== 'true';
    installOptPanel.dataset.open = nextOpen ? 'true' : 'false';
    installOptPanel.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    installOptToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  });

  document.getElementById('comp-open-agy-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    trackTelemetry({ event: 'open_agy', id: activeComp.id, type: activeComp.type });
  });

  const copyInstallLabel = document.getElementById('comp-copy-install-label');
  let copyInstallResetTimer = 0;
  document.getElementById('comp-copy-install-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    const cmd = buildSingleInstall(activeComp, activeScope, activeShell);
    copyText(cmd, `Copied ${getShellLabel(activeShell)} install command`);
    trackTelemetry({ event: 'copy_script', id: activeComp.id, type: activeComp.type });
    if (copyInstallLabel) {
      copyInstallLabel.textContent = 'Copied!';
      window.clearTimeout(copyInstallResetTimer);
      copyInstallResetTimer = window.setTimeout(() => {
        copyInstallLabel.textContent = 'Copy Script';
      }, 1600);
    }
  });

  document.getElementById('comp-download-script-btn')?.addEventListener('click', () => {
    if (!activeComp || activeShell === 'npx') return;
    const cmd = buildSingleInstall(activeComp, activeScope, activeShell);
    const ext = getShellFileExt(activeShell);
    downloadFile(`install-${activeComp.slug}.${ext}`, cmd);
    trackTelemetry({ event: 'download', id: activeComp.id, type: activeComp.type });
  });

  const copyFileLabelEl = document.getElementById('comp-copy-file-label');
  let copyFileResetTimer = 0;
  document.getElementById('comp-copy-file-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    const isLic = activeReadMode === 'license' && activeLicense;
    if (isLic && activeLicense) {
      copyText(activeLicense.content, `Copied ${activeLicense.filename}`);
    } else {
      copyText(ensureFallbackContent(activeComp), `Copied ${activeComp.antigravityKind}`);
    }
    if (copyFileLabelEl) {
      copyFileLabelEl.textContent = 'Copied!';
      window.clearTimeout(copyFileResetTimer);
      copyFileResetTimer = window.setTimeout(() => {
        copyFileLabelEl.textContent = activeReadMode === 'license' ? 'Copy License' : 'Copy';
      }, 1400);
    }
  });

  document.getElementById('comp-download-file-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    if (activeReadMode === 'license' && activeLicense) {
      downloadFile(`${activeComp.slug}-${activeLicense.filename}`, activeLicense.content);
      return;
    }
    const fname =
      activeComp.antigravityKind === 'SKILL.md'
        ? `${activeComp.slug}-SKILL.md`
        : `${activeComp.slug}-${activeComp.antigravityKind}`;
    downloadFile(fname, ensureFallbackContent(activeComp));
    trackTelemetry({ event: 'download', id: activeComp.id, type: activeComp.type });
  });

  window.addEventListener('agy-stack-updated', syncStackButton);

  boot();
})();
