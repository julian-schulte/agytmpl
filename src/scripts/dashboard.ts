export interface ClientCatalogItem {
  id: string;
  slug: string;
  name: string;
  type: string;
  category: string;
  description: string;
  downloads?: number;
  antigravityKind: string;
  workspacePath: string;
  globalPath: string;
  rawUrl?: string;
  githubUrl?: string;
  fileContent?: string;
}

declare global {
  interface Window {
    __agyToastTimer?: number;
    __agyTemplates?: {
      basePrefix: string;
      previewLoadingMode: 'hexagon' | 'skeleton' | null;
      registerComponents: (list: ClientCatalogItem[]) => void;
      fetchTypeShard: (type: string) => Promise<ClientCatalogItem[]>;
      addManyToStack: (ids: string[]) => void;
      openComponent: (id: string, externalComp?: ClientCatalogItem) => void;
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
    const inner = bootLoader.querySelector<HTMLElement>('.boot-loader-inner');
    const innerOpacity = inner ? parseFloat(window.getComputedStyle(inner).opacity) : 0;

    if (immediate || prefersReduced || innerOpacity < 0.05) {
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
    window.setTimeout(remove, 360);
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

  const navPlatform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    '';
  const defaultShell: 'powershell' | 'bash' = /win/i.test(navPlatform) ? 'powershell' : 'bash';

  let fullSearchLoaded = false;
  let fullSearchPromise: Promise<void> | null = null;

  const STACK_KEY = 'agy-templates-stack-v1';
  const THEME_KEY = 'agy-ryzone-theme';
  const SIDEBAR_KEY = 'agy-templates-sidebar-collapsed';

  const state: {
    stack: string[];
    activeComp: ClientCatalogItem | null;
    cmScope: 'workspace' | 'global';
    cmView: 'install' | 'file';
    cmShell: 'powershell' | 'bash';
    stackScope: 'workspace' | 'global';
    stackShell: 'powershell' | 'bash';
    searchFilter: string;
  } = {
    stack: [],
    activeComp: null,
    cmScope: 'workspace',
    cmView: 'install',
    cmShell: defaultShell,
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

  const ALLOWED_TYPES = new Set([
    'skills',
    'agents',
    'commands',
    'settings',
    'hooks',
    'mcps',
    'mods',
    'plugins',
  ]);
  const DEFAULT_REPO_URL = 'https://github.com/julian-schulte/antigravity-templates';

  function isAllowedRawUrl(url?: string): url is string {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'raw.githubusercontent.com' &&
        parsed.pathname.startsWith('/julian-schulte/antigravity-templates/')
      );
    } catch {
      return false;
    }
  }

  function sanitizeGithubUrl(url?: string): string {
    if (!url) return DEFAULT_REPO_URL;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
        return parsed.href;
      }
    } catch {}
    return DEFAULT_REPO_URL;
  }

  function sanitizeShellPath(p: string): string {
    const cleaned = String(p || '')
      .replace(/[^A-Za-z0-9._/~-]/g, '-')
      .replace(/\/{2,}/g, '/');
    const parts = cleaned.split('/').filter((seg) => seg !== '..');
    return parts.join('/') || '.agents/skills/component/SKILL.md';
  }

  function sanitizeSlug(slug: string): string {
    return String(slug || 'component').replace(/[^A-Za-z0-9._-]/g, '-') || 'component';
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

  function sanitizeBrandText(text: string): string {
    return String(text || '')
      .replace(/Claude\s+Code\s+Templates/gi, 'AGY TEMPLATES')
      .replace(/claude-code-templates/gi, 'antigravity-templates')
      .replace(/Claude\s+Code/gi, 'Antigravity')
      .replace(/claude-code/gi, 'antigravity')
      .replace(/Claude\s+Opus/gi, 'Gemini Ultra')
      .replace(/Claude\s+Sonnet/gi, 'Gemini Pro')
      .replace(/Claude\s+Haiku/gi, 'Gemini Flash')
      .replace(/\bCLAUDE\.md\b/g, 'GEMINI.md')
      .replace(/~\/\.claude\//g, '~/.gemini/config/')
      .replace(/\.claude\/skills\//g, '.agents/skills/')
      .replace(/\.claude\/commands\//g, '.agents/skills/')
      .replace(/\.claude\/agents\//g, '.agents/skills/')
      .replace(/\.claude\//g, '.agents/')
      .replace(/\bAnthropic\b/gi, 'Google Gemini')
      .replace(/\bClaude\b/gi, 'Gemini')
      .replace(/\bclaude\b/g, 'gemini');
  }

  function convertToAntigravity(comp: ClientCatalogItem, rawText: string): string {
    if (!rawText || !rawText.trim()) return comp.fileContent || '';
    const kind = comp.antigravityKind;

    if (kind === 'SKILL.md') {
      const body = sanitizeBrandText(rawText).replace(
        /\ballowed-tools:\s*([^\n]+)/gi,
        (_, tools: string) => {
          const mapped = tools
            .replace(/\bRead\b/g, 'read_file')
            .replace(/\bWrite\b/g, 'write_file')
            .replace(/\bEdit\b/g, 'edit_file')
            .replace(/\bBash\b/g, 'run_command')
            .replace(/\bWebFetch\b/g, 'search_web');
          return 'antigravity-tools: ' + mapped;
        },
      );

      if (/^---\r?\n/.test(body)) {
        const fmMatch = body.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (fmMatch) {
          let fm = fmMatch[1];
          if (!/^name\s*:/m.test(fm)) fm = 'name: ' + comp.slug + '\n' + fm;
          if (!/^description\s*:/m.test(fm)) {
            fm = fm + '\ndescription: "' + (comp.description || comp.name).replace(/"/g, '\\"') + '"';
          }
          return '---\n' + fm + '\n---' + body.slice(fmMatch[0].length);
        }
      }
      return (
        '---\nname: ' +
        comp.slug +
        '\ndescription: >-\n  ' +
        (comp.description || comp.name) +
        '\n---\n\n' +
        body
      );
    }

    if (kind === 'hooks.json') {
      try {
        const parsedHook = JSON.parse(rawText);
        const rawHooks = parsedHook.hooks || parsedHook;
        const converted: Record<string, unknown> = {};
        const eventMap: Record<string, string> = {
          PreToolUse: 'PreToolUse',
          PostToolUse: 'PostToolUse',
          SessionStart: 'SessionStart',
          UserPromptSubmit: 'PreInvocation',
          Stop: 'Stop',
        };
        const outEvents: Record<string, unknown> = {};
        for (const evKey of Object.keys(rawHooks)) {
          const targetEv = eventMap[evKey];
          if (!targetEv) continue;
          const entries = Array.isArray(rawHooks[evKey]) ? rawHooks[evKey] : [];
          if (targetEv === 'PreToolUse' || targetEv === 'PostToolUse') {
            outEvents[targetEv] = entries.map((g: { matcher?: string; hooks?: Array<{ command?: string; timeout?: number }> }) => {
              const matcher = String(g.matcher || '*')
                .replace(/\bBash\b/g, 'run_command')
                .replace(/\bEdit\b/g, 'edit_file')
                .replace(/\bWrite\b/g, 'write_file')
                .replace(/\bRead\b/g, 'read_file');
              const list = Array.isArray(g.hooks) ? g.hooks : [];
              return {
                matcher,
                hooks: list.map((h) => ({
                  type: 'command',
                  command: String(h.command || '').replace(/\.claude\//g, '.agents/'),
                  timeout: h.timeout || 15,
                })),
              };
            });
          } else {
            const flat: Array<{ type: string; command: string; timeout: number }> = [];
            for (const g of entries) {
              const list = Array.isArray(g.hooks) ? g.hooks : [g];
              for (const h of list) {
                if (h && h.command) {
                  flat.push({
                    type: 'command',
                    command: String(h.command).replace(/\.claude\//g, '.agents/'),
                    timeout: h.timeout || 15,
                  });
                }
              }
            }
            if (flat.length) outEvents[targetEv] = flat;
          }
        }
        converted[comp.slug] = Object.keys(outEvents).length
          ? outEvents
          : {
              SessionStart: [
                {
                  type: 'command',
                  command: 'echo "Antigravity hook ' + comp.slug + ' active"',
                  timeout: 10,
                },
              ],
            };
        return JSON.stringify(converted, null, 2);
      } catch {
        return rawText;
      }
    }

    if (kind === 'mcp_config.json') {
      try {
        const parsedMcp = JSON.parse(rawText);
        const servers = parsedMcp.mcpServers || parsedMcp;
        const cleanServers: Record<string, unknown> = {};
        for (const k of Object.keys(servers)) {
          const srv = servers[k];
          if (!srv || typeof srv !== 'object') continue;
          if (srv.url || srv.serverUrl) {
            cleanServers[k] = { url: srv.url || srv.serverUrl };
          } else if (srv.command) {
            const obj: Record<string, unknown> = { command: srv.command };
            if (Array.isArray(srv.args)) obj.args = srv.args;
            if (srv.env && typeof srv.env === 'object') obj.env = srv.env;
            cleanServers[k] = obj;
          }
        }
        if (Object.keys(cleanServers).length) {
          return JSON.stringify({ mcpServers: cleanServers }, null, 2);
        }
      } catch {}
      return rawText;
    }

    return sanitizeBrandText(rawText);
  }

  function ensureFallbackContent(comp: ClientCatalogItem): string {
    if (comp.fileContent) return comp.fileContent;
    if (comp.antigravityKind === 'SKILL.md') {
      return (
        '---\nname: ' +
        comp.slug +
        '\ndescription: >-\n  ' +
        (comp.description || comp.name) +
        '\n---\n\n# ' +
        comp.name +
        '\n\n' +
        (comp.description || '') +
        '\n'
      );
    }
    return JSON.stringify(
      { name: comp.slug, description: comp.description, source: comp.githubUrl },
      null,
      2,
    );
  }

  function ensureLiveComponentFile(comp: ClientCatalogItem): Promise<boolean> {
    if (!comp) return Promise.resolve(false);
    if (RAW_CACHE[comp.id]) {
      comp.fileContent = RAW_CACHE[comp.id];
      return Promise.resolve(true);
    }
    if (!isAllowedRawUrl(comp.rawUrl)) {
      comp.fileContent = ensureFallbackContent(comp);
      return Promise.resolve(false);
    }
    const pending = RAW_PROMISES[comp.id];
    if (pending) return pending;

    const req = fetch(comp.rawUrl)
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then((txt) => {
        const adapted = convertToAntigravity(comp, txt);
        RAW_CACHE[comp.id] = adapted;
        comp.fileContent = adapted;
        return true;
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

  function fetchLiveComponentFile(comp: ClientCatalogItem, onReady: (fromGithub: boolean) => void) {
    ensureLiveComponentFile(comp).then(onReady);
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
  } catch {}

  function saveStack() {
    try {
      localStorage.setItem(STACK_KEY, JSON.stringify(state.stack));
    } catch {}
    updateStackBadges();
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
    } catch {}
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

  function resolveUniqueTargetPath(
    comp: ClientCatalogItem,
    scope: 'workspace' | 'global',
    usedTargets: Set<string>,
  ): string {
    const base = scope === 'workspace' ? comp.workspacePath : comp.globalPath;
    if (!usedTargets.has(base)) {
      usedTargets.add(base);
      return base;
    }
    const suffix = comp.type.replace(/s$/, '');
    let candidate = base.endsWith('/SKILL.md')
      ? base.replace(/\/SKILL\.md$/, `-${suffix}/SKILL.md`)
      : base.replace(/(\.[^./]+)$/, `-${suffix}$1`);
    let counter = 2;
    while (usedTargets.has(candidate)) {
      candidate = base.endsWith('/SKILL.md')
        ? base.replace(/\/SKILL\.md$/, `-${suffix}-${counter}/SKILL.md`)
        : base.replace(/(\.[^./]+)$/, `-${suffix}-${counter}$1`);
      counter++;
    }
    usedTargets.add(candidate);
    return candidate;
  }

  function buildSingleInstall(
    comp: ClientCatalogItem,
    scope: 'workspace' | 'global',
    shell: 'powershell' | 'bash',
    targetOverride?: string,
  ): string {
    const target = sanitizeShellPath(
      targetOverride || (scope === 'workspace' ? comp.workspacePath : comp.globalPath),
    );
    const safeSlug = sanitizeSlug(comp.slug);
    const content = ensureFallbackContent(comp);
    if (shell === 'powershell') {
      const psTarget = target.replace(/^~\//, '$HOME/').replace(/\//g, '\\');
      const safe = content.replace(/(^|\r?\n)'@/g, "$1 '@").replace(/'@/g, "' @");
      return [
        '$target = "' + psTarget + '"',
        '$dir = Split-Path -Parent $target',
        'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
        "@'",
        safe,
        "'@ | Set-Content -Path $target -Encoding UTF8",
        'Write-Host "Installed ' + safeSlug + ' for Antigravity -> $target" -ForegroundColor Green',
      ].join('\n');
    }
    const shTarget = target.replace(/^~\//, '$HOME/');
    let eof = 'ANTIGRAVITY_EOF';
    let eofIdx = 2;
    while (content.includes(eof)) {
      eof = 'ANTIGRAVITY_EOF_' + eofIdx++;
    }
    return [
      'mkdir -p "$(dirname "' + shTarget + '")"',
      `cat << '${eof}' > "${shTarget}"`,
      content,
      eof,
      'echo "Installed ' + safeSlug + ' for Antigravity -> ' + shTarget + '"',
    ].join('\n');
  }

  async function buildStackInstallScript(
    ids: string[],
    scope: 'workspace' | 'global',
    shell: 'powershell' | 'bash',
  ): Promise<string> {
    const items = await ensureComponentsByIds(ids);
    if (!items.length) return '';
    await Promise.all(items.map((c) => ensureLiveComponentFile(c)));

    const usedTargets = new Set<string>();
    const header =
      shell === 'powershell'
        ? '# Antigravity Stack Installer (' + items.length + ' components, scope: ' + scope + ')\n$ErrorActionPreference = "Stop"\n'
        : '#!/usr/bin/env bash\nset -euo pipefail\n# Antigravity Stack Installer (' + items.length + ' components, scope: ' + scope + ')\n';
    return (
      header +
      '\n' +
      items
        .map((c) => {
          const target = resolveUniqueTargetPath(c, scope, usedTargets);
          return buildSingleInstall(c, scope, shell, target);
        })
        .join('\n\n')
    );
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

  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    const isDark = document.documentElement.classList.contains('dark');
    const next = isDark ? 'light' : 'dark';
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
    syncThemeIcons();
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
      applySidebarToggleA11y(true);
    }
    sidebarToggle.addEventListener('click', () => {
      const next = sidebar.dataset.collapsed !== 'true';
      sidebar.dataset.collapsed = next ? 'true' : 'false';
      document.body.classList.toggle('sidebar-is-collapsed', next);
      applySidebarToggleA11y(next);
      try {
        localStorage.setItem(SIDEBAR_KEY, String(next));
      } catch {}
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
    });
    if (state.activeComp) {
      const toggleBtn = document.getElementById('cm-stack-toggle');
      if (toggleBtn) {
        const has = state.stack.indexOf(state.activeComp.id) !== -1;
        toggleBtn.textContent = has ? '✓ In Stack (Remove)' : '+ Add to Stack';
      }
    }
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
        '<div class="text-center py-5 px-3"><p class="font-ui-mono text-[12.5px] font-semibold text-[var(--color-text-primary)] mb-1">No components selected yet</p><p class="text-[11.5px] text-[var(--color-text-tertiary)]">Click any component or "+ Add Page to Stack" to generate a single Antigravity install script.</p></div>';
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
        return (
          '<div class="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)]">' +
          '<button type="button" data-open-comp="' +
          escapeHtml(c.id) +
          '" class="text-left min-w-0 flex-1 cursor-pointer">' +
          '<div class="font-ui-mono text-[12px] font-bold text-[var(--color-text-primary)] truncate hover:text-[var(--color-accent)]">' +
          escapeHtml(c.name) +
          '</div>' +
          '<div class="font-ui-mono text-[10.5px] text-[var(--color-text-tertiary)] truncate">' +
          escapeHtml(target) +
          '</div>' +
          '</button>' +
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

  function renderComponentModal() {
    const comp = state.activeComp;
    if (!comp) return;
    const typeBadge = document.getElementById('cm-type-badge');
    const catBadge = document.getElementById('cm-cat-badge');
    const titleEl = document.getElementById('cm-title');
    const descEl = document.getElementById('cm-desc');
    const targetPathEl = document.getElementById('cm-target-path');
    const codeBox = document.getElementById('cm-code-box');
    const shellSwitcher = document.getElementById('cm-shell-switcher');
    const copyBtn = document.getElementById('cm-copy-btn');

    if (typeBadge) typeBadge.textContent = comp.type;
    if (catBadge) catBadge.textContent = comp.category;
    if (titleEl) titleEl.textContent = comp.name;
    if (descEl) descEl.textContent = comp.description;
    const target = state.cmScope === 'workspace' ? comp.workspacePath : comp.globalPath;
    if (targetPathEl) targetPathEl.textContent = target;

    if (codeBox && shellSwitcher && copyBtn) {
      if (state.cmView === 'install') {
        codeBox.textContent = buildSingleInstall(comp, state.cmScope, state.cmShell);
        shellSwitcher.classList.remove('hidden');
        copyBtn.textContent = 'Copy Install Command';
      } else {
        codeBox.textContent = ensureFallbackContent(comp);
        shellSwitcher.classList.add('hidden');
        copyBtn.textContent = 'Copy ' + comp.antigravityKind;
      }
    }

    document.querySelectorAll('.cm-scope-btn').forEach((b) => {
      const active = b.getAttribute('data-cm-scope') === state.cmScope;
      b.className =
        'cm-scope-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
        (active
          ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
          : 'text-[var(--color-text-tertiary)]');
    });
    document.querySelectorAll('.cm-view-btn').forEach((b) => {
      const active = b.getAttribute('data-cm-view') === state.cmView;
      b.className =
        'cm-view-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
        (active
          ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
          : 'text-[var(--color-text-tertiary)]');
    });
    document.querySelectorAll('.cm-shell-btn').forEach((b) => {
      const active = b.getAttribute('data-cm-shell') === state.cmShell;
      b.className =
        'cm-shell-btn px-2 py-0.5 rounded border font-semibold cursor-pointer ' +
        (active
          ? 'border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-accent)]'
          : 'border-[var(--color-border)] text-[var(--color-text-tertiary)]');
    });
    updateStackBadges();
  }

  async function openComponentModal(id: string, externalComp?: ClientCatalogItem) {
    let comp: ClientCatalogItem | undefined = CATALOG_MAP[id] || externalComp;
    if (!comp && id) {
      const resolved = await ensureComponentsByIds([id]);
      comp = resolved[0];
    }
    if (!comp) return;
    registerComponents([comp]);
    state.activeComp = comp;

    const ghLink = document.getElementById('cm-github-link') as HTMLAnchorElement | null;
    if (ghLink) ghLink.href = sanitizeGithubUrl(comp.githubUrl);
    const statusEl = document.getElementById('cm-sync-status');
    if (statusEl) statusEl.textContent = RAW_CACHE[comp.id] ? 'Live from GitHub' : 'Loading from GitHub...';

    renderComponentModal();
    document.getElementById('component-modal')?.classList.remove('hidden');

    fetchLiveComponentFile(comp, (fromGithub) => {
      if (state.activeComp && state.activeComp.id === comp!.id) {
        if (statusEl) {
          statusEl.textContent = fromGithub
            ? 'Live from julian-schulte/antigravity-templates'
            : 'Cached Antigravity template';
        }
        renderComponentModal();
      }
    });
  }

  function closeComponentModal() {
    document.getElementById('component-modal')?.classList.add('hidden');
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
      .map(
        (c) =>
          '<button type="button" data-search-pick="' +
          escapeHtml(c.id) +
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
          '</button>',
      )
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
  document.getElementById('close-component-modal')?.addEventListener('click', closeComponentModal);
  document.getElementById('open-stack-fab')?.addEventListener('click', toggleStackDrawer);
  ['open-guide-sidebar-btn', 'header-guide-btn', 'footer-guide-btn'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', openGuideModal);
  });
  document.getElementById('close-guide-modal')?.addEventListener('click', closeGuideModal);

  document.getElementById('cm-copy-btn')?.addEventListener('click', () => {
    if (!state.activeComp) return;
    const txt =
      state.cmView === 'install'
        ? buildSingleInstall(state.activeComp, state.cmScope, state.cmShell)
        : ensureFallbackContent(state.activeComp);
    copyText(
      txt,
      state.cmView === 'install'
        ? 'Copied Antigravity install command'
        : 'Copied ' + state.activeComp.antigravityKind,
    );
  });

  document.getElementById('cm-download-btn')?.addEventListener('click', () => {
    if (!state.activeComp) return;
    const fname =
      state.activeComp.antigravityKind === 'SKILL.md'
        ? state.activeComp.slug + '-SKILL.md'
        : state.activeComp.slug + '-' + state.activeComp.antigravityKind;
    downloadFile(fname, ensureFallbackContent(state.activeComp));
  });

  document.getElementById('cm-stack-toggle')?.addEventListener('click', () => {
    if (!state.activeComp) return;
    const id = state.activeComp.id;
    const idx = state.stack.indexOf(id);
    if (idx === -1) {
      state.stack.push(id);
      showToast('Added ' + state.activeComp.name + ' to Antigravity Stack');
    } else {
      state.stack.splice(idx, 1);
      showToast('Removed ' + state.activeComp.name + ' from Stack');
    }
    saveStack();
  });

  document.getElementById('copy-stack-script-btn')?.addEventListener('click', (ev) => {
    if (!state.stack.length) {
      showToast('Add components to your stack first');
      return;
    }
    const btn = ev.currentTarget as HTMLButtonElement | null;
    const prevText = btn?.textContent || 'Copy Combined Install Script';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Loading files from GitHub...';
    }
    const scriptPromise = buildStackInstallScript(state.stack, state.stackScope, state.stackShell);
    copyAsyncText(
      scriptPromise,
      'Copied full Antigravity installer (' + state.stack.length + ' items)',
    ).finally(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    });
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
        const ext = state.stackShell === 'powershell' ? 'ps1' : 'sh';
        downloadFile('install-antigravity-stack.' + ext, script);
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

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const searchPick = target.closest('[data-search-pick]');
    if (searchPick) {
      const pid = searchPick.getAttribute('data-search-pick');
      closeSearchModal();
      if (pid) openComponentModal(pid);
      return;
    }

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

    const cmScopeBtn = target.closest('[data-cm-scope]');
    if (cmScopeBtn) {
      state.cmScope = (cmScopeBtn.getAttribute('data-cm-scope') as 'workspace' | 'global') || 'workspace';
      renderComponentModal();
      return;
    }

    const cmViewBtn = target.closest('[data-cm-view]');
    if (cmViewBtn) {
      state.cmView = (cmViewBtn.getAttribute('data-cm-view') as 'install' | 'file') || 'install';
      renderComponentModal();
      return;
    }

    const cmShellBtn = target.closest('[data-cm-shell]');
    if (cmShellBtn) {
      state.cmShell = (cmShellBtn.getAttribute('data-cm-shell') as 'powershell' | 'bash') || 'powershell';
      renderComponentModal();
      return;
    }

    const stackScopeBtn = target.closest('[data-stack-scope]');
    if (stackScopeBtn) {
      state.stackScope =
        (stackScopeBtn.getAttribute('data-stack-scope') as 'workspace' | 'global') || 'workspace';
      document.querySelectorAll('.stack-scope-btn').forEach((b) => {
        const on = b.getAttribute('data-stack-scope') === state.stackScope;
        b.className =
          'stack-scope-btn px-2 py-1 rounded cursor-pointer ' +
          (on ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] font-semibold' : 'text-[var(--color-text-tertiary)]');
      });
      renderStackDrawer();
      return;
    }

    const stackShellBtn = target.closest('[data-stack-shell]');
    if (stackShellBtn) {
      state.stackShell =
        (stackShellBtn.getAttribute('data-stack-shell') as 'powershell' | 'bash') || 'powershell';
      document.querySelectorAll('.stack-shell-btn').forEach((b) => {
        const on = b.getAttribute('data-stack-shell') === state.stackShell;
        b.className =
          'stack-shell-btn px-2 py-1 rounded cursor-pointer ' +
          (on ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] font-semibold' : 'text-[var(--color-text-tertiary)]');
      });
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
        const shellName = shell === 'powershell' ? 'PowerShell' : 'Bash';
        const scriptPromise = ensureComponentsByIds([qid]).then(async ([qcomp]) => {
          if (!qcomp) return '';
          await ensureLiveComponentFile(qcomp);
          return buildSingleInstall(qcomp, state.stackScope, shell);
        });
        copyAsyncText(scriptPromise, 'Copied full ' + shellName + ' install script');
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
      const shellLabel = shell === 'powershell' ? 'PowerShell' : 'Bash';
      if (labelEl) labelEl.textContent = 'Loading...';
      copyCollection.disabled = true;

      const scriptPromise = buildStackInstallScript(colIds, state.stackScope, shell);
      copyAsyncText(
        scriptPromise,
        'Copied full ' + shellLabel + ' bundle (' + colIds.length + ' components)',
      )
        .then((ok) => {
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

    const openComp = target.closest('[data-open-comp]');
    if (openComp) {
      e.preventDefault();
      const oid = openComp.getAttribute('data-open-comp');
      closeStackDrawer();
      if (oid) openComponentModal(oid);
      return;
    }

    if (target.id === 'search-modal') closeSearchModal();
    if (target.id === 'component-modal') closeComponentModal();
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
  document.querySelectorAll('.stack-shell-btn').forEach((b) => {
    const on = b.getAttribute('data-stack-shell') === state.stackShell;
    b.className =
      'stack-shell-btn px-2 py-1 rounded cursor-pointer ' +
      (on ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] font-semibold' : 'text-[var(--color-text-tertiary)]');
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearchModal();
    } else if (e.key === 'Escape') {
      closeSearchModal();
      closeComponentModal();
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
    openComponent: openComponentModal,
  };

  updateStackBadges();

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
