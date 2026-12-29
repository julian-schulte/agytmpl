import {
  ALLOWED_TYPES,
  buildSingleInstall,
  buildStackInstallFromItems,
  detectDefaultShell,
  ensureFallbackContent,
  fetchComponentRawContent,
  getComponentUrl,
  getShellFileExt,
  getShellLabel,
  type ClientCatalogItem,
  type InstallScope,
  type ShellKind,
} from './component-utils';
import { trackTelemetry } from './telemetry';

export type { ClientCatalogItem };

declare global {
  interface Window {
    __agyToastTimer?: number;
    __agyTemplates?: {
      basePrefix: string;
      previewLoadingMode: 'hexagon' | 'skeleton' | null;
      registerComponents: (list: ClientCatalogItem[]) => void;
      fetchTypeShard: (type: string) => Promise<ClientCatalogItem[]>;
      addManyToStack: (ids: string[]) => void;
      isInStack: (id: string) => boolean;
      toggleStack: (id: string, name?: string) => void;
      showToast: (msg: string) => void;
      copyText: (text: string, successMsg?: string) => void;
      navigateToComponent: (comp: Pick<ClientCatalogItem, 'type' | 'slug'>) => void;
    };
  }
}

function getPreviewLoadingMode(): 'hexagon' | 'skeleton' | null {
  const mode = new URLSearchParams(window.location.search).get('loading');
  if (mode === 'hexagon' || mode === 'skeleton') return mode;
  return null;
}

function initBootLoader(previewMode: 'hexagon' | 'skeleton' | null) {
  const bootLoader = document.getElementById('boot-loader');
  if (!bootLoader) return;

  if (previewMode === 'hexagon') {
    bootLoader.classList.add('is-preview');
    return;
  }

  const dismiss = (immediate: boolean) => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (immediate || prefersReduced) {
      bootLoader.remove();
      return;
    }

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      bootLoader.remove();
    };

    bootLoader.addEventListener('transitionend', (ev) => {
      if (ev.target === bootLoader && ev.propertyName === 'opacity') remove();
    });
    bootLoader.classList.add('is-exiting');
    window.setTimeout(remove, 340);
  };

  if (previewMode === 'skeleton') {
    dismiss(true);
    return;
  }

  const windowLoaded =
    document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          window.addEventListener('load', () => resolve(), { once: true });
        });

  const fontsReady =
    'fonts' in document
      ? document.fonts.ready.then(() => undefined, () => undefined)
      : Promise.resolve();

  const safetyTimeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 2500);
  });

  Promise.race([Promise.all([windowLoaded, fontsReady]), safetyTimeout]).then(() => {
    dismiss(false);
  });
}

(function initDashboard() {
  const BASE = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  const previewMode = getPreviewLoadingMode();

  initBootLoader(previewMode);

  const CATALOG: ClientCatalogItem[] = [];
  const CATALOG_MAP: Record<string, ClientCatalogItem> = {};
  const RAW_CACHE: Record<string, string> = {};
  const RAW_PROMISES: Record<string, Promise<boolean>> = {};
  const SHARD_PROMISES: Record<string, Promise<ClientCatalogItem[]>> = {};

  const defaultShell: ShellKind = detectDefaultShell();

  let fullSearchLoaded = false;
  let fullSearchPromise: Promise<void> | null = null;

  const STACK_KEY = 'agy-templates-stack-v1';
  const THEME_KEY = 'agy-ryzone-theme';
  const SIDEBAR_KEY = 'agy-templates-sidebar-collapsed';

  const state: {
    stack: string[];
    stackScope: InstallScope;
    stackShell: ShellKind;
    searchFilter: string;
  } = {
    stack: [],
    stackScope: 'workspace',
    stackShell: defaultShell,
    searchFilter: 'all',
  };

  function registerComponents(list: ClientCatalogItem[]) {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || !item.id) continue;
      const existing = CATALOG_MAP[item.id];
      if (!existing) {
        CATALOG.push(item);
        CATALOG_MAP[item.id] = item;
      } else {
        existing.rawUrl = existing.rawUrl || item.rawUrl;
        existing.githubUrl = existing.githubUrl || item.githubUrl;
        existing.fileContent = existing.fileContent || item.fileContent;
      }
    }
  }

  function fetchTypeShard(type: string): Promise<ClientCatalogItem[]> {
    if (!ALLOWED_TYPES.has(type)) return Promise.resolve([]);
    const existing = SHARD_PROMISES[type];
    if (existing) return existing;
    const req = fetch(`${BASE}/catalog/${type}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const items: ClientCatalogItem[] = data && Array.isArray(data.items) ? data.items : [];
        registerComponents(items);
        return items;
      })
      .catch(() => []);
    SHARD_PROMISES[type] = req;
    return req;
  }

  async function ensureComponentsByIds(ids: string[]): Promise<ClientCatalogItem[]> {
    const missingTypes = new Set<string>();
    for (const id of ids) {
      if (!CATALOG_MAP[id]) {
        const t = id.split('/')[0];
        if (t) missingTypes.add(t);
      }
    }
    if (missingTypes.size > 0) {
      await Promise.all(Array.from(missingTypes).map((t) => fetchTypeShard(t)));
    }
    return ids.map((id) => CATALOG_MAP[id]).filter(Boolean);
  }

  function ensureLiveComponentFile(comp: ClientCatalogItem): Promise<boolean> {
    if (!comp) return Promise.resolve(false);
    if (RAW_CACHE[comp.id]) {
      comp.fileContent = RAW_CACHE[comp.id];
      return Promise.resolve(true);
    }
    const pending = RAW_PROMISES[comp.id];
    if (pending) return pending;

    const req = fetchComponentRawContent(comp)
      .then((res) => {
        if (res.content) {
          RAW_CACHE[comp.id] = res.content;
          comp.fileContent = res.content;
          return true;
        }
        comp.fileContent = ensureFallbackContent(comp);
        return false;
      })
      .catch(() => {
        comp.fileContent = ensureFallbackContent(comp);
        return false;
      })
      .finally(() => {
        delete RAW_PROMISES[comp.id];
      });
    RAW_PROMISES[comp.id] = req;
    return req;
  }

  function loadFullSearchIndex(): Promise<void> {
    if (fullSearchLoaded) return Promise.resolve();
    if (fullSearchPromise) return fullSearchPromise;
    fullSearchPromise = fetch(`${BASE}/catalog/search-index.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.items)) {
          registerComponents(data.items);
          fullSearchLoaded = true;
          const sm = document.getElementById('search-modal');
          if (sm && !sm.classList.contains('hidden')) renderSearchResults();
        }
      })
      .catch(() => {})
      .finally(() => {
        fullSearchPromise = null;
      });
    return fullSearchPromise;
  }

  // Restore saved stack IDs directly without blocking on catalog JSON
  try {
    const savedStack = JSON.parse(localStorage.getItem(STACK_KEY) || '[]');
    if (Array.isArray(savedStack)) {
      state.stack = savedStack.filter((id): id is string => typeof id === 'string' && id.length > 0);
    }
  } catch {
    // ignore
  }

  function saveStack() {
    try {
      localStorage.setItem(STACK_KEY, JSON.stringify(state.stack));
    } catch {
      // ignore
    }
    updateStackBadges();
    window.dispatchEvent(new CustomEvent('agy-stack-updated'));
  }

  function showToast(msg: string) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    window.clearTimeout(window.__agyToastTimer);
    window.__agyToastTimer = window.setTimeout(() => {
      toast.classList.add('hidden');
    }, 2400);
  }

  function fallbackCopy(text: string, successMsg?: string) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // ignore
    }
    document.body.removeChild(ta);
    showToast(successMsg || 'Copied to clipboard');
  }

  function copyText(text: string, successMsg?: string) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg || 'Copied to clipboard'))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function copyAsyncText(textPromise: Promise<string>, successMsg?: string): Promise<boolean> {
    if (
      typeof ClipboardItem !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function'
    ) {
      const item = new ClipboardItem({
        'text/plain': textPromise.then((text) => new Blob([text], { type: 'text/plain' })),
      });
      return navigator.clipboard
        .write([item])
        .then(() => {
          showToast(successMsg || 'Copied to clipboard');
          return true;
        })
        .catch(() =>
          textPromise.then((text) => {
            if (!text) return false;
            copyText(text, successMsg);
            return true;
          }),
        );
    }

    return textPromise.then((text) => {
      if (!text) return false;
      copyText(text, successMsg);
      return true;
    });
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

  async function buildStackInstallScript(
    ids: string[],
    scope: InstallScope,
    shell: ShellKind,
  ): Promise<string> {
    const items = await ensureComponentsByIds(ids);
    if (!items.length) return '';
    if (shell !== 'npx') {
      await Promise.all(items.map((c) => ensureLiveComponentFile(c)));
    }
    return buildStackInstallFromItems(items, scope, shell);
  }

  function navigateToComponent(comp: Pick<ClientCatalogItem, 'type' | 'slug'>) {
    window.location.assign(getComponentUrl(comp.type, comp.slug, BASE));
  }

  async function navigateToComponentById(id: string) {
    let comp: ClientCatalogItem | undefined = CATALOG_MAP[id];
    if (!comp) {
      const resolved = await ensureComponentsByIds([id]);
      comp = resolved[0];
    }
    if (comp) {
      navigateToComponent(comp);
      return;
    }
    const parts = id.split('/');
    if (parts.length >= 2) {
      navigateToComponent({ type: parts[0], slug: parts[parts.length - 1] });
    }
  }

  // Theme toggle
  function syncThemeIcons() {
    const isDark = document.documentElement.classList.contains('dark');
    const sun = document.getElementById('theme-icon-sun');
    const moon = document.getElementById('theme-icon-moon');
    if (sun && moon) {
      sun.classList.toggle('hidden', isDark);
      moon.classList.toggle('hidden', !isDark);
    }
  }
  syncThemeIcons();

  document.getElementById('theme-toggle')?.addEventListener('click', (event) => {
    const isDark = document.documentElement.classList.contains('dark');
    const next = isDark ? 'light' : 'dark';
    const applyTheme = () => {
      document.documentElement.classList.remove('light', 'dark');
      document.documentElement.classList.add(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      syncThemeIcons();
    };

    const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
    };

    if (reducedMotion || typeof docWithVT.startViewTransition !== 'function') {
      applyTheme();
      return;
    }

    const trigger = event.currentTarget as HTMLElement | null;
    const rect = trigger?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : 24;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    document.documentElement.classList.add('ry-theme-wipe');
    const vt = docWithVT.startViewTransition(applyTheme);
    vt.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 520,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {});
    vt.finished.finally(() => {
      document.documentElement.classList.remove('ry-theme-wipe');
    });
  });

  // Sidebar collapse & mobile toggle
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const sidebarToggle = document.getElementById('sidebar-toggle');

  function setMobileSidebar(open: boolean) {
    if (!sidebar || !overlay) return;
    sidebar.dataset.mobileOpen = open ? 'true' : 'false';
    sidebar.classList.toggle('-translate-x-full', !open);
    sidebar.classList.toggle('translate-x-0', open);
    overlay.classList.toggle('hidden', !open);
  }

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => setMobileSidebar(true));
  document.getElementById('mobile-sidebar-close')?.addEventListener('click', () => setMobileSidebar(false));
  overlay?.addEventListener('click', () => setMobileSidebar(false));

  if (sidebarToggle && sidebar) {
    const applySidebarToggleA11y = (isCollapsed: boolean) => {
      sidebarToggle.setAttribute('aria-label', isCollapsed ? 'Expand sidebar' : 'Collapse sidebar');
      sidebarToggle.title = isCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
    };
    const savedCol = localStorage.getItem(SIDEBAR_KEY) === 'true';
    if (savedCol && window.innerWidth >= 768) {
      sidebar.dataset.collapsed = 'true';
      document.body.classList.add('sidebar-is-collapsed');
      document.documentElement.classList.add('sidebar-is-collapsed');
      applySidebarToggleA11y(true);
    } else {
      document.documentElement.classList.remove('sidebar-is-collapsed');
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.documentElement.classList.add('is-ready');
      });
    });
    sidebarToggle.addEventListener('click', () => {
      const next = sidebar.dataset.collapsed !== 'true';
      sidebar.dataset.collapsed = next ? 'true' : 'false';
      document.body.classList.toggle('sidebar-is-collapsed', next);
      document.documentElement.classList.toggle('sidebar-is-collapsed', next);
      applySidebarToggleA11y(next);
      try {
        localStorage.setItem(SIDEBAR_KEY, String(next));
      } catch {
        // ignore
      }
    });
  }

  function escapeHtml(str: string): string {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateStackBadges() {
    const count = state.stack.length;
    const fabCount = document.getElementById('fab-stack-count');
    const panelCount = document.getElementById('stack-panel-count');
    if (fabCount) fabCount.textContent = String(count);
    if (panelCount) panelCount.textContent = String(count);
    document.querySelectorAll('[data-stack-add]').forEach((btn) => {
      const id = btn.getAttribute('data-stack-add');
      const inStack = Boolean(id && state.stack.indexOf(id) !== -1);
      btn.setAttribute('data-in-stack', inStack ? 'true' : 'false');
      (btn as HTMLElement).title = inStack ? 'Remove from Stack' : 'Add to Antigravity Stack';
      const labelEl = btn.querySelector('[data-stack-label]');
      if (labelEl) {
        labelEl.textContent = inStack ? 'In Stack' : 'Add to Stack';
      }
    });
    const dockEl = document.getElementById('my-components-dock');
    if (dockEl && dockEl.dataset.open === 'true') {
      renderStackDrawer();
    }
  }

  function renderStackDrawer() {
    const list = document.getElementById('stack-items-list');
    if (!list) return;
    if (!state.stack.length) {
      list.innerHTML =
        '<div class="text-center py-5 px-3"><p class="font-ui-mono text-[12.5px] font-semibold text-[var(--color-text-primary)] mb-1">No components selected yet</p><p class="text-[11.5px] text-[var(--color-text-tertiary)]">Click "+ Add to Stack" on any component page to generate a combined Antigravity installer.</p></div>';
      return;
    }

    const hasMissing = state.stack.some((id) => !CATALOG_MAP[id]);
    if (hasMissing) {
      list.innerHTML = state.stack
        .slice(0, 4)
        .map(
          () =>
            '<div class="p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)] space-y-1.5"><div class="skel h-3.5 w-3/5"></div><div class="skel h-3 w-4/5"></div></div>',
        )
        .join('');
      ensureComponentsByIds(state.stack).then(() => renderStackDrawer());
      return;
    }

    list.innerHTML = state.stack
      .map((id) => {
        const c = CATALOG_MAP[id];
        if (!c) return '';
        const target = state.stackScope === 'workspace' ? c.workspacePath : c.globalPath;
        const href = getComponentUrl(c.type, c.slug, BASE);
        return (
          '<div class="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)]">' +
          '<a href="' +
          escapeHtml(href) +
          '" class="text-left min-w-0 flex-1 cursor-pointer">' +
          '<div class="font-ui-mono text-[12px] font-bold text-[var(--color-text-primary)] truncate hover:text-[var(--color-accent)]">' +
          escapeHtml(c.name) +
          '</div>' +
          '<div class="font-ui-mono text-[10.5px] text-[var(--color-text-tertiary)] truncate">' +
          escapeHtml(target) +
          '</div>' +
          '</a>' +
          '<button type="button" data-remove-stack="' +
          escapeHtml(c.id) +
          '" class="px-1.5 py-0.5 rounded text-[11px] font-ui-mono text-[var(--color-text-tertiary)] hover:text-red-500 cursor-pointer" aria-label="Remove ' +
          escapeHtml(c.name) +
          '">✕</button>' +
          '</div>'
        );
      })
      .join('');
  }

  function setStackOpen(open: boolean) {
    const dock = document.getElementById('my-components-dock');
    const wrap = document.getElementById('stack-drawer-wrap');
    const fab = document.getElementById('open-stack-fab');
    if (open) renderStackDrawer();
    if (dock) dock.dataset.open = open ? 'true' : 'false';
    if (wrap) wrap.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (fab) {
      fab.setAttribute('aria-expanded', open ? 'true' : 'false');
      fab.setAttribute('aria-label', open ? 'Minimize My Components' : 'Open My Components');
    }
  }

  function openStackDrawer() {
    setStackOpen(true);
  }
  function closeStackDrawer() {
    setStackOpen(false);
  }
  function toggleStackDrawer() {
    const dock = document.getElementById('my-components-dock');
    setStackOpen(!(dock && dock.dataset.open === 'true'));
  }

  function renderSearchSkeletons(box: HTMLElement) {
    box.innerHTML = Array.from({ length: 5 }, () => {
      return (
        '<div class="px-3 py-2.5 rounded-lg space-y-2">' +
        '<div class="flex items-center justify-between gap-3">' +
        '<div class="flex items-center gap-2 flex-1">' +
        '<div class="skel h-3.5 w-36"></div>' +
        '<div class="skel h-4 w-14"></div>' +
        '</div>' +
        '<div class="skel h-3.5 w-16"></div>' +
        '</div>' +
        '<div class="skel h-3 w-4/5"></div>' +
        '</div>'
      );
    }).join('');
  }

  function renderSearchResults() {
    const input = document.getElementById('global-search-input') as HTMLInputElement | null;
    const box = document.getElementById('global-search-results');
    const countEl = document.getElementById('search-results-count');
    if (!box) return;

    if (!fullSearchLoaded && CATALOG.length === 0) {
      if (countEl) countEl.textContent = 'Loading catalog...';
      renderSearchSkeletons(box);
      return;
    }

    const q = (input ? input.value : '').trim().toLowerCase();
    const matches = CATALOG.filter((c) => {
      if (state.searchFilter !== 'all' && c.type !== state.searchFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    }).slice(0, 30);

    if (countEl) countEl.textContent = matches.length + (fullSearchLoaded ? ' results' : '+ results (loading...)');
    if (!matches.length) {
      box.innerHTML =
        '<div class="py-8 text-center font-ui-mono text-[12.5px] text-[var(--color-text-tertiary)]">No matching Antigravity components found.</div>';
      return;
    }

    box.innerHTML = matches
      .map((c) => {
        const href = getComponentUrl(c.type, c.slug, BASE);
        return (
          '<a href="' +
          escapeHtml(href) +
          '" class="w-full text-left flex items-start justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-[var(--color-surface-2)] transition-colors cursor-pointer">' +
          '<div class="min-w-0">' +
          '<div class="flex items-center gap-2">' +
          '<span class="font-ui-mono text-[13px] font-bold text-[var(--color-text-primary)] truncate">' +
          escapeHtml(c.name) +
          '</span>' +
          '<span class="font-ui-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--color-surface-3)] text-[var(--color-text-secondary)]">' +
          escapeHtml(c.type) +
          '</span>' +
          '</div>' +
          '<p class="text-[12px] text-[var(--color-text-secondary)] line-clamp-1 mt-0.5">' +
          escapeHtml(c.description) +
          '</p>' +
          '</div>' +
          '<span class="font-ui-mono text-[11px] text-[var(--color-accent)] shrink-0 mt-0.5">' +
          escapeHtml(c.antigravityKind) +
          '</span>' +
          '</a>'
        );
      })
      .join('');
  }

  function openSearchModal() {
    const m = document.getElementById('search-modal');
    if (!m) return;
    m.classList.remove('hidden');
    renderSearchResults();
    loadFullSearchIndex();
    const inp = document.getElementById('global-search-input') as HTMLInputElement | null;
    if (inp) window.setTimeout(() => inp.focus(), 20);
  }

  function closeSearchModal() {
    document.getElementById('search-modal')?.classList.add('hidden');
  }
  function openGuideModal() {
    document.getElementById('guide-modal')?.classList.remove('hidden');
  }
  function closeGuideModal() {
    document.getElementById('guide-modal')?.classList.add('hidden');
  }

  document.getElementById('searchTrigger')?.addEventListener('click', openSearchModal);
  document.getElementById('close-search-modal')?.addEventListener('click', closeSearchModal);
  document.getElementById('global-search-input')?.addEventListener('input', renderSearchResults);
  document.getElementById('open-stack-fab')?.addEventListener('click', toggleStackDrawer);
  ['open-guide-sidebar-btn', 'header-guide-btn', 'footer-guide-btn'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', openGuideModal);
  });
  document.getElementById('close-guide-modal')?.addEventListener('click', closeGuideModal);

  document.getElementById('copy-stack-script-btn')?.addEventListener('click', (ev) => {
    if (!state.stack.length) {
      showToast('Add components to your stack first');
      return;
    }
    const btn = ev.currentTarget as HTMLButtonElement | null;
    const prevText = btn?.textContent || 'Copy Combined Install Script';
    if (btn) {
      btn.disabled = true;
      btn.textContent = state.stackShell === 'npx' ? 'Building command...' : 'Loading files from GitHub...';
    }
    const scriptPromise = buildStackInstallScript(state.stack, state.stackScope, state.stackShell);
    copyAsyncText(
      scriptPromise,
      'Copied ' + getShellLabel(state.stackShell) + ' installer (' + state.stack.length + ' items)',
    ).finally(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    });
    trackTelemetry({ event: 'copy_script', id: state.stack[0], type: state.stack[0]?.split('/')[0] });
  });

  document.getElementById('download-stack-script-btn')?.addEventListener('click', async (ev) => {
    if (!state.stack.length) {
      showToast('Add components to your stack first');
      return;
    }
    const btn = ev.currentTarget as HTMLButtonElement | null;
    const prevText = btn?.textContent || 'Download Script';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Loading...';
    }
    try {
      const script = await buildStackInstallScript(state.stack, state.stackScope, state.stackShell);
      if (script) {
        const ext = getShellFileExt(state.stackShell);
        downloadFile('install-antigravity-stack.' + ext, script);
        trackTelemetry({ event: 'download', id: state.stack[0], type: state.stack[0]?.split('/')[0] });
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }
  });

  document.getElementById('clear-stack-btn')?.addEventListener('click', () => {
    state.stack = [];
    saveStack();
    renderStackDrawer();
    showToast('Cleared stack');
  });

  function syncStackShellButtons() {
    document.querySelectorAll('.stack-shell-btn').forEach((b) => {
      const on = b.getAttribute('data-stack-shell') === state.stackShell;
      b.className =
        'stack-shell-btn flex-1 px-1.5 py-1 rounded cursor-pointer ' +
        (on ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] font-semibold' : 'text-[var(--color-text-tertiary)]');
    });
  }

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const sf = target.closest('[data-search-filter]');
    if (sf) {
      state.searchFilter = sf.getAttribute('data-search-filter') || 'all';
      document.querySelectorAll('[data-search-filter]').forEach((b) => {
        const on = b.getAttribute('data-search-filter') === state.searchFilter;
        b.className =
          'px-2.5 py-1 rounded-md font-ui-mono text-[11.5px] font-medium capitalize shrink-0 cursor-pointer border transition-colors ' +
          (on
            ? 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-primary)]'
            : 'border-transparent text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
      });
      renderSearchResults();
      return;
    }

    const stackScopeBtn = target.closest('[data-stack-scope]');
    if (stackScopeBtn) {
      state.stackScope = (stackScopeBtn.getAttribute('data-stack-scope') as InstallScope) || 'workspace';
      document.querySelectorAll('.stack-scope-btn').forEach((b) => {
        const on = b.getAttribute('data-stack-scope') === state.stackScope;
        b.className =
          'stack-scope-btn flex-1 px-2 py-1 rounded cursor-pointer ' +
          (on ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] font-semibold' : 'text-[var(--color-text-tertiary)]');
      });
      renderStackDrawer();
      return;
    }

    const stackShellBtn = target.closest('[data-stack-shell]');
    if (stackShellBtn) {
      state.stackShell = (stackShellBtn.getAttribute('data-stack-shell') as ShellKind) || defaultShell;
      syncStackShellButtons();
      return;
    }

    const removeBtn = target.closest('[data-remove-stack]');
    if (removeBtn) {
      const rid = removeBtn.getAttribute('data-remove-stack');
      state.stack = state.stack.filter((x) => x !== rid);
      saveStack();
      renderStackDrawer();
      return;
    }

    const quickCopy = target.closest('[data-quick-copy]');
    if (quickCopy) {
      e.preventDefault();
      e.stopPropagation();
      const qid = quickCopy.getAttribute('data-quick-copy');
      if (qid) {
        const shell = state.stackShell;
        const shellName = getShellLabel(shell);
        const scriptPromise = ensureComponentsByIds([qid]).then(async ([qcomp]) => {
          if (!qcomp) return '';
          if (shell !== 'npx') await ensureLiveComponentFile(qcomp);
          return buildSingleInstall(qcomp, state.stackScope, shell);
        });
        copyAsyncText(scriptPromise, 'Copied ' + shellName + ' install command');
        trackTelemetry({ event: 'copy_script', id: qid, type: qid.split('/')[0] });
      }
      return;
    }

    const openAgyCard = target.closest('[data-card-open-agy]');
    if (openAgyCard) {
      e.stopPropagation();
      const aid = openAgyCard.getAttribute('data-card-open-agy') || '';
      if (aid) {
        trackTelemetry({ event: 'open_agy', id: aid, type: aid.split('/')[0] || 'skills' });
      }
      return;
    }

    const addStack = target.closest('[data-stack-add]');
    if (addStack) {
      e.preventDefault();
      e.stopPropagation();
      const sid = addStack.getAttribute('data-stack-add');
      if (!sid) return;
      const sidx = state.stack.indexOf(sid);
      if (sidx === -1) {
        state.stack.push(sid);
        showToast('Added to Antigravity Stack');
      } else {
        state.stack.splice(sidx, 1);
        showToast('Removed from Stack');
      }
      saveStack();
      return;
    }

    const copyCollection = target.closest('[data-collection-copy]') as HTMLButtonElement | null;
    if (copyCollection) {
      const idsRaw = copyCollection.getAttribute('data-collection-copy') || '';
      const colIds = idsRaw.split(',').filter(Boolean);
      if (!colIds.length) return;
      const labelEl = copyCollection.querySelector('.home-copy-label');
      const shell = state.stackShell;
      const shellLabel = getShellLabel(shell);
      if (labelEl) labelEl.textContent = 'Loading...';
      copyCollection.disabled = true;

      const scriptPromise = buildStackInstallScript(colIds, state.stackScope, shell);
      const colSlug = copyCollection.getAttribute('data-collection-slug') || '';
      copyAsyncText(
        scriptPromise,
        'Copied ' + shellLabel + ' bundle (' + colIds.length + ' components)',
      )
        .then((ok) => {
          if (ok) {
            trackTelemetry({ event: 'collection_copy', id: colSlug || colIds[0], type: 'collections' });
          }
          if (labelEl) {
            labelEl.textContent = ok ? 'Copied!' : 'Copy';
            if (ok) {
              window.setTimeout(() => {
                labelEl.textContent = 'Copy';
              }, 1600);
            }
          }
        })
        .finally(() => {
          copyCollection.disabled = false;
        });
      return;
    }

    // Legacy [data-open-comp] fallback -> navigate cleanly to dedicated page
    const openComp = target.closest('[data-open-comp]');
    if (openComp && !(openComp instanceof HTMLAnchorElement)) {
      const oid = openComp.getAttribute('data-open-comp');
      if (oid) {
        e.preventDefault();
        closeStackDrawer();
        void navigateToComponentById(oid);
      }
      return;
    }

    if (target.id === 'search-modal') closeSearchModal();
    if (target.id === 'guide-modal') closeGuideModal();
  });

  // OS shortcut badge + sync default stack shell toggle
  const navWithUAD = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = navWithUAD.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  if (!/mac|iphone|ipad|ipod/i.test(platform)) {
    document.querySelectorAll('[data-search-shortcut]').forEach((el) => {
      el.textContent = 'CTRL + K';
    });
  }
  syncStackShellButtons();

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearchModal();
    } else if (e.key === 'Escape') {
      closeSearchModal();
      closeStackDrawer();
      closeGuideModal();
      setMobileSidebar(false);
    }
  });

  window.__agyTemplates = {
    basePrefix: BASE,
    previewLoadingMode: previewMode,
    registerComponents,
    fetchTypeShard,
    addManyToStack: (ids: string[]) => {
      let added = 0;
      for (const id of ids) {
        if (CATALOG_MAP[id] && state.stack.indexOf(id) === -1) {
          state.stack.push(id);
          added++;
        }
      }
      saveStack();
      showToast(
        added > 0
          ? 'Added ' + added + ' components to Antigravity Stack'
          : 'All visible components already in Stack',
      );
      openStackDrawer();
    },
    isInStack: (id: string) => state.stack.indexOf(id) !== -1,
    toggleStack: (id: string, name?: string) => {
      const idx = state.stack.indexOf(id);
      if (idx === -1) {
        state.stack.push(id);
        showToast('Added ' + (name || 'component') + ' to Antigravity Stack');
      } else {
        state.stack.splice(idx, 1);
        showToast('Removed ' + (name || 'component') + ' from Stack');
      }
      saveStack();
    },
    showToast,
    copyText,
    navigateToComponent,
  };

  updateStackBadges();

  // Privacy-first anonymous page view counter (component pages track component_view directly)
  if (!document.getElementById('comp-main-body')) {
    const seg = window.location.pathname.replace(BASE, '').replace(/^\/+|\/+$/g, '').split('/')[0] || '';
    const pageType = ALLOWED_TYPES.has(seg) || seg === 'collections' ? seg : undefined;
    trackTelemetry({ event: 'page_view', type: pageType });
  }

  // Sticky header depth + Scroll Reveal
  const mainScroller = document.getElementById('main-content');
  const siteHeader = document.getElementById('site-header');
  if (mainScroller && siteHeader) {
    const syncHeaderScroll = () => {
      siteHeader.classList.toggle('is-scrolled', mainScroller.scrollTop > 8);
    };
    mainScroller.addEventListener('scroll', syncHeaderScroll, { passive: true });
    syncHeaderScroll();
  }

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const revealTargets = Array.from(
    document.querySelectorAll<HTMLElement>('#main-content section, #main-content footer'),
  );
  if (revealTargets.length) {
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      revealTargets.forEach((el) => el.setAttribute('data-visible', 'true'));
    } else {
      const rootRect = mainScroller
        ? mainScroller.getBoundingClientRect()
        : { top: 0, bottom: window.innerHeight };
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.setAttribute('data-visible', 'true');
              observer.unobserve(entry.target);
            }
          }
        },
        { root: mainScroller || null, threshold: 0.06, rootMargin: '0px 0px -32px 0px' },
      );

      let visibleIdx = 0;
      for (const el of revealTargets) {
        el.classList.add('reveal');
        const r = el.getBoundingClientRect();
        if (r.top < rootRect.bottom - 20) {
          el.style.setProperty('--reveal-delay', Math.min(visibleIdx * 55, 220) + 'ms');
          el.setAttribute('data-reveal-ready', 'true');
          visibleIdx++;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => el.setAttribute('data-visible', 'true'));
          });
        } else {
          el.setAttribute('data-reveal-ready', 'true');
          observer.observe(el);
        }
      }
    }
  }
})();
