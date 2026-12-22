import {
  buildStackInstallFromItems,
  detectDefaultShell,
  ensureFallbackContent,
  fetchComponentRawContent,
  getShellFileExt,
  getShellLabel,
  type ClientCatalogItem,
  type InstallScope,
  type ShellKind,
} from './component-utils';
import { trackTelemetry } from './telemetry';

(function initCollectionsPage() {
  const grid = document.getElementById('collections-grid');
  if (!grid) return;

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-collection-card="true"]'));
  const focusBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-col-focus]'));
  const searchInput = document.getElementById('collections-search-input') as HTMLInputElement | null;
  const emptyState = document.getElementById('collections-empty-state');

  let activeFocus = 'all';

  function applyFilters() {
    const q = (searchInput?.value || '').trim().toLowerCase();
    let visible = 0;
    for (const card of cards) {
      const focus = card.dataset.colFocusVal || '';
      const hay = card.dataset.colSearch || '';
      const okFocus = activeFocus === 'all' || focus === activeFocus;
      const okQ = !q || hay.includes(q);
      const show = okFocus && okQ;
      card.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    emptyState?.classList.toggle('hidden', visible > 0);
  }

  focusBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFocus = btn.dataset.colFocus || 'all';
      focusBtns.forEach((b) => {
        const on = (b.dataset.colFocus || 'all') === activeFocus;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.className =
          'col-focus-btn shrink-0 px-3 py-1.5 rounded-lg border font-ui-mono text-[12px] cursor-pointer ' +
          (on
            ? 'font-semibold border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
            : 'font-medium border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]');
      });
      applyFilters();
    });
  });

  searchInput?.addEventListener('input', applyFilters);

  async function resolveCollectionItems(ids: string[]): Promise<ClientCatalogItem[]> {
    const neededTypes = Array.from(new Set(ids.map((id) => id.split('/')[0]).filter(Boolean)));
    const shards = await Promise.all(
      neededTypes.map((t) => window.__agyTemplates?.fetchTypeShard(t) || Promise.resolve([])),
    );
    const byId = new Map<string, ClientCatalogItem>();
    for (const list of shards) {
      for (const item of list) byId.set(item.id, item);
    }
    const items = ids.map((id) => byId.get(id)).filter((c): c is ClientCatalogItem => Boolean(c));
    window.__agyTemplates?.registerComponents(items);
    return items;
  }

  async function buildCollectionBundle(
    ids: string[],
    scope: InstallScope,
    shell: ShellKind,
  ): Promise<string> {
    const items = await resolveCollectionItems(ids);
    if (!items.length) return '';
    if (shell !== 'npx') {
      await Promise.all(
        items.map(async (item) => {
          if (item.fileContent) return;
          const res = await fetchComponentRawContent(item);
          item.fileContent = res.content || ensureFallbackContent(item);
        }),
      );
    }
    return buildStackInstallFromItems(items, scope, shell);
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
    window.__agyTemplates?.showToast(`Downloaded ${filename}`);
  }

  const defaultShell: ShellKind = detectDefaultShell();

  for (const card of cards) {
    const slug = card.dataset.colSlug || 'collection';
    const previewBase = card.dataset.colPreview || `install-${slug}`;
    const ids = (card.dataset.colIds || '').split(',').filter(Boolean);
    const copyBtn = card.querySelector<HTMLButtonElement>('[data-col-copy-btn]');
    const copyLabel = card.querySelector<HTMLElement>('[data-col-copy-label]');
    const stackBtn = card.querySelector<HTMLButtonElement>('[data-col-stack-btn]');
    const optToggle = card.querySelector<HTMLButtonElement>('[data-col-opt-toggle]');
    const optPanel = card.querySelector<HTMLElement>('[data-col-opt-panel]');
    const dlBtn = card.querySelector<HTMLButtonElement>('[data-col-download-btn]');
    const shellBadge = card.querySelector<HTMLElement>('[data-col-shell-badge]');

    let scope: InstallScope = 'workspace';
    let shell: ShellKind = defaultShell;
    let resetTimer = 0;

    function syncCardOptions() {
      if (shellBadge) {
        shellBadge.textContent = `${scope === 'workspace' ? 'Workspace' : 'Global'} · ${getShellLabel(shell)}`;
      }
      if (dlBtn) {
        dlBtn.classList.toggle('hidden', shell === 'npx');
      }
      card.querySelectorAll('.col-scope-btn').forEach((b) => {
        const on = b.getAttribute('data-col-scope') === scope;
        b.className =
          'col-scope-btn px-2 py-1 rounded-md font-medium cursor-pointer ' +
          (on
            ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
      });
      card.querySelectorAll('.col-shell-btn').forEach((b) => {
        const on = b.getAttribute('data-col-shell') === shell;
        b.className =
          'col-shell-btn px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ' +
          (on
            ? 'border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]');
      });
    }

    card.querySelectorAll('.col-scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        scope = (btn.getAttribute('data-col-scope') as InstallScope) || 'workspace';
        syncCardOptions();
      });
    });

    card.querySelectorAll('.col-shell-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        shell = (btn.getAttribute('data-col-shell') as ShellKind) || defaultShell;
        syncCardOptions();
      });
    });

    optToggle?.addEventListener('click', () => {
      if (!optPanel) return;
      const nextOpen = optPanel.dataset.open !== 'true';
      optPanel.dataset.open = nextOpen ? 'true' : 'false';
      optPanel.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
      optToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    });

    copyBtn?.addEventListener('click', async () => {
      if (!ids.length) return;
      copyBtn.disabled = true;
      if (copyLabel) copyLabel.textContent = shell === 'npx' ? 'Building...' : 'Loading...';
      try {
        const script = await buildCollectionBundle(ids, scope, shell);
        if (script) {
          window.__agyTemplates?.copyText(
            script,
            `Copied ${getShellLabel(shell)} collection (${ids.length} components)`,
          );
          trackTelemetry({ event: 'collection_copy', id: slug, type: 'collections' });
          if (copyLabel) {
            copyLabel.textContent = 'Copied!';
            window.clearTimeout(resetTimer);
            resetTimer = window.setTimeout(() => {
              copyLabel.textContent = 'Copy Script';
            }, 1600);
          }
        }
      } finally {
        copyBtn.disabled = false;
        if (copyLabel && copyLabel.textContent !== 'Copied!') {
          copyLabel.textContent = 'Copy Script';
        }
      }
    });

    stackBtn?.addEventListener('click', async () => {
      if (!ids.length) return;
      stackBtn.disabled = true;
      try {
        await resolveCollectionItems(ids);
        window.__agyTemplates?.addManyToStack(ids);
      } finally {
        stackBtn.disabled = false;
      }
    });

    dlBtn?.addEventListener('click', async () => {
      if (!ids.length || shell === 'npx') return;
      dlBtn.disabled = true;
      const prev = dlBtn.textContent || 'Download';
      dlBtn.textContent = 'Loading...';
      try {
        const script = await buildCollectionBundle(ids, scope, shell);
        if (script) {
          downloadFile(`${previewBase}.${getShellFileExt(shell)}`, script);
          trackTelemetry({ event: 'download', id: `collections/${slug}`, type: 'collections' });
        }
      } finally {
        dlBtn.disabled = false;
        dlBtn.textContent = prev;
      }
    });

    syncCardOptions();
  }
})();
