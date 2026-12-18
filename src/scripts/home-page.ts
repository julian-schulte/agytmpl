import type { ClientCatalogItem } from './dashboard';
import { escapeHtml, renderTypeIconSvg } from './type-icons';

interface HomeCollection {
  slug: string;
  title: string;
  description: string;
  commandPreview: string;
  componentIds: string[];
  items: ClientCatalogItem[];
}

interface HomePayload {
  byType: Record<string, ClientCatalogItem[]>;
  spotlight: ClientCatalogItem[];
  recent: ClientCatalogItem[];
  collections: HomeCollection[];
}

(function initHomePage() {
  const featuredGridEl = document.getElementById('home-featured-grid');
  const spotlightGridEl = document.getElementById('home-spotlight-grid');
  const recentGridEl = document.getElementById('home-recent-grid');
  const collectionsGridEl = document.getElementById('home-collections-grid');
  if (!featuredGridEl || !spotlightGridEl || !recentGridEl || !collectionsGridEl) return;

  const featuredGrid: HTMLElement = featuredGridEl;
  const spotlightGrid: HTMLElement = spotlightGridEl;
  const recentGrid: HTMLElement = recentGridEl;
  const collectionsGrid: HTMLElement = collectionsGridEl;

  const basePrefix = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  const previewMode = new URLSearchParams(window.location.search).get('loading');
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-home-tab]'));

  let activeTabType = tabs[0]?.dataset.homeTab || 'skills';
  let homeData: HomePayload | null = null;

  function renderFeaturedCard(item: ClientCatalogItem, rankIdx: number): string {
    return (
      '<a href="/' +
      escapeHtml(item.type) +
      '#' +
      escapeHtml(item.slug) +
      '" data-open-comp="' +
      escapeHtml(item.id) +
      '" class="home-card ry-async-enter group flex flex-col gap-2 min-w-0 rounded-xl border ry-glass ry-card-interactive px-3.5 py-3">' +
      '<span class="flex items-center gap-2 min-w-0">' +
      '<span class="font-ui-mono text-[12px] text-[var(--color-text-tertiary)] w-4 shrink-0 tabular-nums">' +
      (rankIdx + 1) +
      '</span>' +
      '<span class="text-[13.5px] font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] truncate min-w-0">' +
      escapeHtml(item.slug) +
      '</span>' +
      '<span class="ml-auto shrink-0 inline-flex text-[var(--color-text-tertiary)] group-hover:text-[var(--ry-green)]">' +
      renderTypeIconSvg(item.type, 15) +
      '</span>' +
      '</span>' +
      '<span class="home-card-desc text-[12px] leading-[1.45] text-[var(--color-text-secondary)]">' +
      escapeHtml(item.description) +
      '</span>' +
      '<span class="mt-auto flex items-center gap-2 font-ui-mono text-[11.5px] text-[var(--color-text-tertiary)] truncate">' +
      '<span>' +
      escapeHtml(item.category) +
      '</span>' +
      '<span>·</span>' +
      '<span class="text-[var(--ry-green)]">' +
      escapeHtml(item.antigravityKind) +
      '</span>' +
      '</span>' +
      '</a>'
    );
  }

  function renderCompactCard(item: ClientCatalogItem, showTypeMeta: boolean): string {
    return (
      '<a href="/' +
      escapeHtml(item.type) +
      '#' +
      escapeHtml(item.slug) +
      '" data-open-comp="' +
      escapeHtml(item.id) +
      '" class="home-card ry-async-enter group flex flex-col gap-2 min-w-0 rounded-xl border ry-glass ry-card-interactive px-3.5 py-3">' +
      '<span class="flex items-center gap-2 min-w-0">' +
      '<span class="text-[13.5px] font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] truncate min-w-0">' +
      escapeHtml(item.slug) +
      '</span>' +
      '<span class="ml-auto shrink-0 inline-flex text-[var(--color-text-tertiary)]">' +
      renderTypeIconSvg(item.type, 15) +
      '</span>' +
      '</span>' +
      '<span class="home-card-desc text-[12px] leading-[1.45] text-[var(--color-text-secondary)]">' +
      escapeHtml(item.description) +
      '</span>' +
      '<span class="mt-auto flex items-center gap-2 font-ui-mono text-[11.5px] text-[var(--color-text-tertiary)] truncate">' +
      '<span>' +
      escapeHtml(showTypeMeta ? item.type : item.category) +
      '</span>' +
      '<span>·</span>' +
      '<span class="text-[var(--ry-green)]">' +
      escapeHtml(item.antigravityKind) +
      '</span>' +
      '</span>' +
      '</a>'
    );
  }

  const navPlatform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    '';
  const isWindows = /win/i.test(navPlatform);
  const bundleExt = isWindows ? '.ps1' : '.sh';
  const bundleShell = isWindows ? 'PowerShell' : 'Bash';

  function renderCollectionCard(col: HomeCollection): string {
    const pills = col.items
      .map(
        (ci) =>
          '<li><button type="button" data-open-comp="' +
          escapeHtml(ci.id) +
          '" class="inline-flex items-center gap-1 rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 font-ui-mono text-[0.75rem] text-[var(--color-text-secondary)] hover:text-[var(--ry-green)] cursor-pointer">' +
          renderTypeIconSvg(ci.type, 12) +
          '<span>' +
          escapeHtml(ci.slug) +
          '</span></button></li>',
      )
      .join('');

    const previewLabel = `${col.commandPreview}${bundleExt} (${col.items.length} files · ${bundleShell})`;

    return (
      '<div class="ry-async-enter flex flex-col gap-2.5 min-w-0 rounded-xl border ry-glass p-4">' +
      '<div class="text-[14px] font-semibold text-[var(--color-text-primary)]">' +
      escapeHtml(col.title) +
      '</div>' +
      '<p class="text-[12.5px] leading-[1.45] text-[var(--color-text-secondary)]">' +
      escapeHtml(col.description) +
      '</p>' +
      '<ul class="flex flex-wrap gap-1.5 list-none p-0 m-0">' +
      pills +
      '</ul>' +
      '<button type="button" data-collection-copy="' +
      escapeHtml(col.componentIds.join(',')) +
      '" aria-label="Copy the Antigravity install script for ' +
      escapeHtml(col.title) +
      '" class="home-copy group mt-auto flex items-center gap-2 min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-0)] px-2.5 py-2 font-ui-mono text-[0.75rem] text-[var(--color-text-secondary)] hover:border-[var(--ry-green-border)] text-left cursor-pointer">' +
      '<span class="text-[var(--ry-green)]">' +
      (isWindows ? '&gt;' : '$') +
      '</span>' +
      '<span class="truncate min-w-0">' +
      escapeHtml(previewLabel) +
      '</span>' +
      '<span class="home-copy-label ml-auto shrink-0 text-[0.75rem] text-[var(--color-text-tertiary)] border border-[var(--color-border)] rounded px-1.5 group-hover:text-[var(--ry-green)]">Copy</span>' +
      '</button>' +
      '</div>'
    );
  }

  function renderActiveTab(tabType: string) {
    if (!homeData || !featuredGrid) return;
    const list = homeData.byType[tabType] || [];
    featuredGrid.setAttribute('aria-labelledby', `home-tab-${tabType}`);
    featuredGrid.setAttribute('aria-busy', 'false');
    featuredGrid.innerHTML = list.map((item, idx) => renderFeaturedCard(item, idx)).join('');
  }

  function activateTab(targetTab: HTMLButtonElement, moveFocus: boolean) {
    activeTabType = targetTab.dataset.homeTab || 'skills';
    tabs.forEach((tab) => {
      const isSelected = tab === targetTab;
      tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      tab.setAttribute('tabindex', isSelected ? '0' : '-1');
    });
    if (homeData) renderActiveTab(activeTabType);
    if (moveFocus) targetTab.focus();
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateTab(tab, false));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        activateTab(tabs[(idx + 1) % tabs.length], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        activateTab(tabs[(idx - 1 + tabs.length) % tabs.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        activateTab(tabs[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        activateTab(tabs[tabs.length - 1], true);
      }
    });
  });

  async function loadHomeShelves() {
    if (previewMode === 'skeleton') return;
    try {
      const res = await fetch(`${basePrefix}/catalog/home.json`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data: HomePayload = await res.json();
      homeData = data;

      const allItems: ClientCatalogItem[] = [
        ...Object.values(data.byType).flat(),
        ...data.spotlight,
        ...data.recent,
        ...data.collections.flatMap((c) => c.items),
      ];
      window.__agyTemplates?.registerComponents(allItems);

      renderActiveTab(activeTabType);

      spotlightGrid.setAttribute('aria-busy', 'false');
      spotlightGrid.innerHTML = data.spotlight.map((item) => renderCompactCard(item, true)).join('');

      recentGrid.setAttribute('aria-busy', 'false');
      recentGrid.innerHTML = data.recent.map((item) => renderCompactCard(item, false)).join('');

      collectionsGrid.setAttribute('aria-busy', 'false');
      collectionsGrid.innerHTML = data.collections.map(renderCollectionCard).join('');
    } catch {
      for (const grid of [featuredGrid, spotlightGrid, recentGrid, collectionsGrid]) {
        grid.setAttribute('aria-busy', 'false');
      }
    }
  }

  loadHomeShelves();

  // Refresh live fork star count (cached 1h) from julian-schulte/antigravity-templates
  try {
    const cacheKey = 'agy-fork-stars-v1';
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    const updateStars = (n: number) => {
      if (typeof n !== 'number' || !isFinite(n)) return;
      const h1 = document.getElementById('hero-fork-stars');
      const h2 = document.getElementById('header-fork-stars');
      if (h1) h1.textContent = String(n);
      if (h2) h2.textContent = String(n);
    };
    if (cached && typeof cached.stars === 'number') updateStars(cached.stars);
    if (!cached || Date.now() - cached.ts > 3600000) {
      fetch('https://api.github.com/repos/julian-schulte/antigravity-templates')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && typeof d.stargazers_count === 'number') {
            updateStars(d.stargazers_count);
            localStorage.setItem(cacheKey, JSON.stringify({ stars: d.stargazers_count, ts: Date.now() }));
          }
        })
        .catch(() => {});
    }
  } catch {}
})();
