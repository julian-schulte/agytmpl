import {
  ALLOWED_TYPES,
  buildSingleInstall,
  convertToAntigravity,
  detectDefaultShell,
  ensureFallbackContent,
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
import { renderStyledJsonView, renderStyledMarkdown } from './markdown-renderer';
import { generateWQuestionsSummary, type WQuestionAnswer } from './skill-summary';
import { escapeHtml, formatAcronyms, renderTypeIconSvg } from './type-icons';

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
  let activeReadMode: 'rendered' | 'raw' = 'rendered';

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
    if (!btn) return;
    const inStack = window.__agyTemplates?.isInStack(activeComp.id) ?? false;
    btn.textContent = inStack ? '✓ In Stack' : '+ Add to Stack';
  }

  function renderSummaryAndHeroMeta(comp: ClientCatalogItem) {
    const summary = generateWQuestionsSummary(comp, comp.fileContent);

    const descEl = document.getElementById('comp-desc');
    const heroTagsEl = document.getElementById('comp-hero-tags');
    const whatEl = document.getElementById('comp-w-what');
    const whenEl = document.getElementById('comp-w-when');
    const howEl = document.getElementById('comp-w-how');
    const whereEl = document.getElementById('comp-w-where');

    if (descEl) descEl.textContent = summary.shortDescription;

    if (heroTagsEl) {
      heroTagsEl.innerHTML = summary.tags
        .map((t) => {
          const cls =
            t.tone === 'accent'
              ? 'border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
              : t.tone === 'tool'
                ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-2)] text-[var(--color-text-primary)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)]';
          return `<span class="px-2.5 py-0.5 rounded-full border font-ui-mono text-[11px] font-medium ${cls}">${escapeHtml(t.label)}</span>`;
        })
        .join('');
    }

    if (whatEl) whatEl.innerHTML = renderWAnswerHtml(summary.what);
    if (whenEl) whenEl.innerHTML = renderWAnswerHtml(summary.when);
    if (howEl) howEl.innerHTML = renderWAnswerHtml(summary.how);
    if (whereEl) {
      whereEl.innerHTML =
        '<ol class="agy-w-list font-ui-mono text-[11.5px]">' +
        `<li><span class="agy-w-num">1.</span><span><strong>Workspace:</strong> ${escapeHtml(summary.where.workspace)}</span></li>` +
        `<li><span class="agy-w-num">2.</span><span><strong>Global:</strong> ${escapeHtml(summary.where.global)}</span></li>` +
        '</ol>';
    }
  }

  function renderInstallBox(comp: ClientCatalogItem) {
    const targetEl = document.getElementById('comp-target-path');
    const codeEl = document.getElementById('comp-install-code');
    const npxNote = document.getElementById('comp-npx-note');
    const dlScriptBtn = document.getElementById('comp-download-script-btn');

    const target = activeScope === 'workspace' ? comp.workspacePath : comp.globalPath;
    if (targetEl) targetEl.textContent = target;
    if (codeEl) codeEl.textContent = buildSingleInstall(comp, activeScope, activeShell);
    if (npxNote) npxNote.classList.toggle('hidden', activeShell !== 'npx');
    if (dlScriptBtn) dlScriptBtn.classList.toggle('hidden', activeShell === 'npx');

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
    const rawWrap = document.getElementById('comp-raw-view');
    const rawCode = document.getElementById('comp-raw-code');
    const content = ensureFallbackContent(comp);

    if (rawCode) rawCode.textContent = content;
    if (renderedEl) {
      const isMarkdown = comp.antigravityKind === 'SKILL.md' || comp.antigravityKind === 'AGENTS.md';
      renderedEl.innerHTML = isMarkdown
        ? renderStyledMarkdown(content)
        : renderStyledJsonView(content, comp.antigravityKind);
    }

    if (renderedEl && rawWrap) {
      renderedEl.classList.toggle('hidden', activeReadMode !== 'rendered');
      rawWrap.classList.toggle('hidden', activeReadMode !== 'raw');
    }

    document.querySelectorAll('.cp-read-btn').forEach((b) => {
      const on = b.getAttribute('data-cp-read') === activeReadMode;
      b.className =
        'cp-read-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
        (on
          ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
          : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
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

  function renderHeader(comp: ClientCatalogItem) {
    const displayName = formatAcronyms(comp.name);
    const typeLabel = typeLabelMap[comp.type] || comp.type;
    document.title = `${displayName} — ${typeLabel} — AGY TEMPLATES`;
    syncSidebarHighlight(comp.type);

    const backLink = document.getElementById('comp-back-link') as HTMLAnchorElement | null;
    const backLabel = document.getElementById('comp-back-label');
    const iconBox = document.getElementById('comp-type-icon');
    const titleEl = document.getElementById('comp-title');
    const ghLink = document.getElementById('comp-github-link') as HTMLAnchorElement | null;

    if (backLink) backLink.href = `${basePrefix}/${comp.type}`;
    if (backLabel) backLabel.textContent = `Back to ${typeLabel}`;
    if (iconBox) iconBox.innerHTML = renderTypeIconSvg(comp.type, 28);
    if (titleEl) titleEl.textContent = displayName;
    if (ghLink) ghLink.href = sanitizeGithubUrl(comp.githubUrl);

    syncStackButton();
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

    renderHeader(comp);
    renderSummaryAndHeroMeta(comp);
    renderInstallBox(comp);
    renderReadView(comp);
    renderRelated(comp, items);

    loadingEl?.classList.add('hidden');
    bodyEl?.classList.remove('hidden');

    // Fetch full live Markdown / JSON from GitHub
    if (isAllowedRawUrl(comp.rawUrl)) {
      try {
        const res = await fetch(comp.rawUrl);
        if (res.ok) {
          const txt = await res.text();
          comp.fileContent = convertToAntigravity(comp, txt);
          renderSummaryAndHeroMeta(comp);
          renderInstallBox(comp);
          renderReadView(comp);
        }
      } catch {
        // keep cached template
      }
    }
  }

  // Smooth AI Summary Accordion Toggle
  const summaryCard = document.getElementById('comp-summary-card');
  const summaryToggle = document.getElementById('comp-summary-toggle');
  const summaryPanel = document.getElementById('comp-summary-panel');
  summaryToggle?.addEventListener('click', () => {
    if (!summaryCard || !summaryToggle || !summaryPanel) return;
    const nextOpen = summaryCard.dataset.open !== 'true';
    summaryCard.dataset.open = nextOpen ? 'true' : 'false';
    summaryToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    summaryPanel.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
  });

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
      activeReadMode = (readBtn.getAttribute('data-cp-read') as 'rendered' | 'raw') || 'rendered';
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
    copyText(shareUrl, 'Share link copied to clipboard');
  });

  document.getElementById('comp-copy-link-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    const shareUrl = getCanonicalShareUrl(activeComp.type, activeComp.slug, basePrefix);
    copyText(shareUrl, 'Direct link copied');
  });

  document.getElementById('comp-stack-toggle')?.addEventListener('click', () => {
    if (!activeComp) return;
    window.__agyTemplates?.toggleStack(activeComp.id, activeComp.name);
    syncStackButton();
  });

  document.getElementById('comp-copy-install-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    const cmd = buildSingleInstall(activeComp, activeScope, activeShell);
    copyText(cmd, `Copied ${getShellLabel(activeShell)} install command`);
  });

  document.getElementById('comp-download-script-btn')?.addEventListener('click', () => {
    if (!activeComp || activeShell === 'npx') return;
    const cmd = buildSingleInstall(activeComp, activeScope, activeShell);
    const ext = getShellFileExt(activeShell);
    downloadFile(`install-${activeComp.slug}.${ext}`, cmd);
  });

  document.getElementById('comp-copy-file-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    copyText(ensureFallbackContent(activeComp), `Copied ${activeComp.antigravityKind}`);
  });

  document.getElementById('comp-download-file-btn')?.addEventListener('click', () => {
    if (!activeComp) return;
    const fname =
      activeComp.antigravityKind === 'SKILL.md'
        ? `${activeComp.slug}-SKILL.md`
        : `${activeComp.slug}-${activeComp.antigravityKind}`;
    downloadFile(fname, ensureFallbackContent(activeComp));
  });

  window.addEventListener('agy-stack-updated', syncStackButton);

  boot();
})();
