import {
  detectDefaultShell,
  getComponentUrl,
  getShellFileExt,
  getShellLabel,
  type ClientCatalogItem,
} from './component-utils';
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
    const detailHref = getComponentUrl(item.type, item.slug, basePrefix);
    return (
      '<a href="' +
      escapeHtml(detailHref) +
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
    const detailHref = getComponentUrl(item.type, item.slug, basePrefix);
    return (
      '<a href="' +
      escapeHtml(detailHref) +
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

  const detectedShell = detectDefaultShell();
  const isWindows = detectedShell === 'powershell';
  const bundleExt = '.' + getShellFileExt(detectedShell);
  const bundleShell = getShellLabel(detectedShell);

  function renderCollectionCard(col: HomeCollection): string {
    const pills = col.items
      .map(
        (ci) =>
          '<li><a href="' +
          escapeHtml(getComponentUrl(ci.type, ci.slug, basePrefix)) +
          '" class="inline-flex items-center gap-1 rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 font-ui-mono text-[0.75rem] text-[var(--color-text-secondary)] hover:text-[var(--ry-green)] cursor-pointer">' +
          renderTypeIconSvg(ci.type, 12) +
          '<span>' +
          escapeHtml(ci.slug) +
          '</span></a></li>',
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

  // Official Featured Plugin: AGYTMPL Skill Advisor (1-click install scripts & Open in Antigravity)
  (function initAdvisorPluginCard() {
    const codeEl = document.getElementById('advisor-install-code');
    const copyBtn = document.getElementById('advisor-copy-btn');
    const previewToggle = document.getElementById('advisor-preview-toggle');
    const previewPanel = document.getElementById('advisor-preview-panel');
    const openAgyBtn = document.getElementById('advisor-open-agy-btn') as HTMLAnchorElement | null;
    if (!codeEl || !copyBtn) return;

    let advScope: 'global' | 'workspace' = 'global';
    let advShell: 'macos' | 'powershell' | 'bash' = detectDefaultShell();
    const pluginBaseUrl =
      window.location.hostname.toLowerCase() === 'staging.ryzone.de'
        ? 'https://staging.ryzone.de/agytmpl/plugins/agytmpl-advisor'
        : 'https://agytmpl.ryzone.de/plugins/agytmpl-advisor';

    function buildAdvisorScript(scope: 'global' | 'workspace', shell: 'macos' | 'powershell' | 'bash'): string {
      if (shell === 'powershell') {
        const root =
          scope === 'global'
            ? '$HOME\\.gemini\\config\\plugins\\agytmpl-advisor'
            : '.agents\\plugins\\agytmpl-advisor';
        return [
          '# AGYTMPL Skill Advisor Plugin for Antigravity (Windows PowerShell)',
          `$base = "${root}"`,
          'New-Item -ItemType Directory -Force -Path "$base\\rules", "$base\\skills\\agytmpl-advisor" | Out-Null',
          `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/plugin.json" -OutFile "$base\\plugin.json"`,
          `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/rules/AGENTS.md" -OutFile "$base\\rules\\AGENTS.md"`,
          `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md" -OutFile "$base\\skills\\agytmpl-advisor\\SKILL.md"`,
          'Write-Host "Installed agytmpl-advisor plugin -> $base" -ForegroundColor Green',
        ].join('\n');
      }

      const root =
        scope === 'global'
          ? '$HOME/.gemini/config/plugins/agytmpl-advisor'
          : '.agents/plugins/agytmpl-advisor';
      const header =
        shell === 'macos'
          ? '# AGYTMPL Skill Advisor Plugin for Antigravity (macOS Zsh)'
          : '# AGYTMPL Skill Advisor Plugin for Antigravity (Linux Bash)';
      const doneLine =
        shell === 'macos'
          ? 'print -P "%F{green}✓ Installed agytmpl-advisor plugin -> $base%f"'
          : 'echo "✓ Installed agytmpl-advisor plugin -> $base"';

      return [
        header,
        `base="${root}"`,
        'mkdir -p "$base/rules" "$base/skills/agytmpl-advisor"',
        `curl -fsSL "${pluginBaseUrl}/plugin.json" -o "$base/plugin.json"`,
        `curl -fsSL "${pluginBaseUrl}/rules/AGENTS.md" -o "$base/rules/AGENTS.md"`,
        `curl -fsSL "${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md" -o "$base/skills/agytmpl-advisor/SKILL.md"`,
        doneLine,
      ].join('\n');
    }

    function buildAdvisorDeepLink(scope: 'global' | 'workspace'): string {
      const targetRoot =
        scope === 'global'
          ? '~/.gemini/config/plugins/agytmpl-advisor'
          : '.agents/plugins/agytmpl-advisor';
      const prompt = [
        `Install the official "agytmpl-advisor" plugin from AGY TEMPLATES into ${targetRoot}/:`,
        `- ${pluginBaseUrl}/plugin.json -> ${targetRoot}/plugin.json`,
        `- ${pluginBaseUrl}/rules/AGENTS.md -> ${targetRoot}/rules/AGENTS.md`,
        `- ${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md -> ${targetRoot}/skills/agytmpl-advisor/SKILL.md`,
        'Fetch and inspect all 3 files first, summarize what the plugin does, and ask for my confirmation before writing them.',
      ].join('\n');
      return `antigravity://open?prompt=${encodeURIComponent(prompt)}`;
    }

    function syncAdvisorUi() {
      if (codeEl) codeEl.textContent = buildAdvisorScript(advScope, advShell);
      if (openAgyBtn) openAgyBtn.href = buildAdvisorDeepLink(advScope);

      document.querySelectorAll('.adv-scope-btn').forEach((b) => {
        const on = b.getAttribute('data-adv-scope') === advScope;
        b.className =
          'adv-scope-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
          (on
            ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
      });

      document.querySelectorAll('.adv-shell-btn').forEach((b) => {
        const on = b.getAttribute('data-adv-shell') === advShell;
        b.className =
          'adv-shell-btn px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ' +
          (on
            ? 'border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]');
      });
    }

    document.querySelectorAll('.adv-scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        advScope = (btn.getAttribute('data-adv-scope') as 'global' | 'workspace') || 'global';
        syncAdvisorUi();
      });
    });

    document.querySelectorAll('.adv-shell-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        advShell = (btn.getAttribute('data-adv-shell') as 'macos' | 'powershell' | 'bash') || 'macos';
        syncAdvisorUi();
      });
    });

    previewToggle?.addEventListener('click', () => {
      if (!previewPanel) return;
      const nextOpen = previewPanel.dataset.open !== 'true';
      previewPanel.dataset.open = nextOpen ? 'true' : 'false';
      previewPanel.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
      previewToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    });

    const copyLabel = document.getElementById('advisor-copy-label');
    let copyResetTimer = 0;
    copyBtn.addEventListener('click', () => {
      const script = buildAdvisorScript(advScope, advShell);
      const label = getShellLabel(advShell);
      if (window.__agyTemplates?.copyText) {
        window.__agyTemplates.copyText(script, `Copied agytmpl-advisor install script (${label})`);
      } else {
        navigator.clipboard?.writeText(script).catch(() => {});
      }
      if (copyLabel) {
        copyLabel.textContent = 'Copied!';
        window.clearTimeout(copyResetTimer);
        copyResetTimer = window.setTimeout(() => {
          copyLabel.textContent = 'Copy Script';
        }, 1600);
      }
    });

    syncAdvisorUi();
  })();

  // Animated RYZONE Count-Up for Hero Telemetry Counters
  const prefersReducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const counterCurrentValues = new WeakMap<HTMLElement, number>();

  function animateCounter(el: HTMLElement, target: number, durationMs = 1350, fromValue?: number) {
    const cleanTarget = Math.max(0, Math.round(target));
    const startVal = fromValue !== undefined ? fromValue : 0;
    el.dataset.countTarget = String(cleanTarget);

    if (prefersReducedMotion || cleanTarget === startVal) {
      el.textContent = cleanTarget.toLocaleString('en-US');
      counterCurrentValues.set(el, cleanTarget);
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      // Smooth easeOutExpo curve
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = Math.round(startVal + (cleanTarget - startVal) * eased);
      el.textContent = current.toLocaleString('en-US');
      counterCurrentValues.set(el, current);
      if (progress < 1) {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
  }

  function startHeroCounters() {
    const counters = Array.from(document.querySelectorAll<HTMLElement>('[data-count-target]'));
    counters.forEach((el, idx) => {
      const target = Number(el.dataset.countTarget || 0);
      if (!Number.isFinite(target)) return;
      if (!prefersReducedMotion) el.textContent = '0';
      window.setTimeout(() => {
        animateCounter(el, target, 1250 + idx * 140, 0);
      }, 120 + idx * 95);
    });
  }

  // Trigger count-up cleanly once boot loader clears so users always see the climb
  const bootLoader = document.getElementById('boot-loader');
  if (bootLoader && !bootLoader.classList.contains('is-exiting') && bootLoader.style.display !== 'none') {
    window.setTimeout(startHeroCounters, 320);
  } else {
    startHeroCounters();
  }

  // Subtle scroll parallax on the Home Hex-Constellation
  const constellationEl = document.getElementById('home-bg-constellation');
  if (constellationEl && !prefersReducedMotion) {
    const scroller = document.getElementById('main-content');
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = scroller ? scroller.scrollTop : window.scrollY || 0;
        const shiftY = Math.min(160, y * 0.14);
        const rot = Math.min(18, y * 0.015);
        constellationEl.style.transform = `translate3d(-50%, calc(-50% - ${shiftY.toFixed(1)}px), 0) rotate(${rot.toFixed(2)}deg)`;
      });
    };
    scroller?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Refresh live fork star count (cached 1h) from julian-schulte/antigravity-templates
  try {
    const cacheKey = 'agy-fork-stars-v1';
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    const updateStars = (n: number) => {
      if (typeof n !== 'number' || !isFinite(n)) return;
      const h1 = document.getElementById('hero-fork-stars');
      const h2 = document.getElementById('header-fork-stars');
      if (h1) {
        const cur = counterCurrentValues.get(h1) ?? Number(h1.dataset.countTarget || 0);
        if (cur !== n) animateCounter(h1, n, 700, cur);
      }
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
