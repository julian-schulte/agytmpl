import { getComponentUrl, type ClientCatalogItem } from './component-utils';
import { escapeHtml, formatAcronyms, renderTypeIconSvg } from './type-icons';

(function initCatalogPage() {
  const gridEl = document.getElementById('catalog-cards-grid');
  if (!gridEl) return;
  const grid: HTMLElement = gridEl;

  const pageType = grid.dataset.catalogType || '';
  if (!pageType) return;

  const basePrefix = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  const previewMode = new URLSearchParams(window.location.search).get('loading');

  const searchInput = document.getElementById('catalog-search-input') as HTMLInputElement | null;
  const sortSelect = document.getElementById('catalog-sort-select') as HTMLSelectElement | null;
  const countLabel = document.getElementById('catalog-count-label');
  const emptyState = document.getElementById('catalog-empty-state');
  const filtersBtn = document.getElementById('catalog-filters-toggle');
  const extraFilters = document.getElementById('catalog-extra-filters');
  const resetBtn = document.getElementById('catalog-reset-filters');
  const addPageBtn = document.getElementById('add-page-to-stack-btn');
  const viewGridBtn = document.getElementById('view-grid-btn');
  const viewListBtn = document.getElementById('view-list-btn');
  const paginationWrap = document.getElementById('catalog-pagination-wrap');
  const prevBtn = document.getElementById('catalog-prev-btn') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('catalog-next-btn') as HTMLButtonElement | null;
  const pageIndicator = document.getElementById('catalog-page-indicator');

  const catPills = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cat-pill]'));
  const moreToggleBtn = document.getElementById('catalog-more-cats-toggle');
  const moreDrawer = document.getElementById('catalog-more-cats-drawer');
  const catFilterInput = document.getElementById('catalog-category-filter-input') as HTMLInputElement | null;
  const overflowPills = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#catalog-overflow-pills [data-cat-pill]'),
  );
  const dedicatedCatLink = document.getElementById('catalog-dedicated-cat-link') as HTMLAnchorElement | null;

  const PAGE_SIZE = 24;
  let currentPage = 1;
  let selectedCategory = 'all';
  let fullList: ClientCatalogItem[] | null = null;
  const typeIconSvg = renderTypeIconSvg(pageType, 20);

  function syncCategoryPillUI() {
    let activePill: HTMLButtonElement | null = null;
    for (const pill of catPills) {
      const isMatch = (pill.dataset.catPill || 'all') === selectedCategory;
      pill.classList.toggle('is-active', isMatch);
      pill.setAttribute('aria-pressed', String(isMatch));
      if (isMatch) activePill = pill;
    }

    if (dedicatedCatLink) {
      const hasDedicated =
        selectedCategory !== 'all' && activePill?.dataset.catDedicated === 'true';
      if (hasDedicated) {
        const label = activePill?.dataset.catLabel || selectedCategory;
        dedicatedCatLink.href = `${basePrefix}/categories/${encodeURIComponent(selectedCategory)}`;
        dedicatedCatLink.textContent = `Open full ${label} hub →`;
        dedicatedCatLink.classList.remove('hidden');
      } else {
        dedicatedCatLink.classList.add('hidden');
      }
    }

    if (activePill && overflowPills.includes(activePill) && moreDrawer && moreToggleBtn) {
      moreDrawer.classList.remove('hidden');
      moreToggleBtn.setAttribute('aria-expanded', 'true');
    }
  }

  function updateCategoryQueryParam(slug: string) {
    try {
      const url = new URL(window.location.href);
      if (slug === 'all') {
        url.searchParams.delete('category');
      } else {
        url.searchParams.set('category', slug);
      }
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history errors
    }
  }

  function renderCardSecurityBadge(item: ClientCatalogItem): string {
    const sec = item.security;
    if (!sec) return '';
    if (sec.status === 'clean' && sec.issueCount === 0) {
      return (
        '<span class="sp-card-check" title="Verified by NVIDIA SkillSpector — 0 findings across 71 security patterns (Score 0/100)" aria-label="SkillSpector Verified: 0 findings">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />' +
        '<polyline points="22 4 12 14.01 9 11.01" />' +
        '</svg>' +
        '</span>'
      );
    }
    const n = sec.issueCount || 1;
    const tip = `NVIDIA SkillSpector: ${n} low-severity static ${n === 1 ? 'note' : 'notes'} (Score ${sec.score}/100) — open page to inspect`;
    return (
      '<span class="sp-card-note" title="' +
      escapeHtml(tip) +
      '" aria-label="' +
      escapeHtml(tip) +
      '">' +
      n +
      ' low ' +
      (n === 1 ? 'note' : 'notes') +
      '</span>'
    );
  }

  function buildCardHtml(item: ClientCatalogItem): string {
    const displayName = formatAcronyms(item.name);
    const detailHref = getComponentUrl(item.type, item.slug, basePrefix);
    const secBadge = renderCardSecurityBadge(item);
    return (
      '<div data-comp-card="true" data-open-comp="' +
      escapeHtml(item.id) +
      '" data-comp-id="' +
      escapeHtml(item.id) +
      '" class="ry-async-enter group rounded-2xl border ry-glass ry-card-interactive p-4 lg:p-5 flex items-start gap-3 lg:gap-4 relative cursor-pointer overflow-hidden">' +
      '<div class="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border mt-0.5 transition-shadow group-hover:shadow-[0_0_16px_var(--ry-green-glow)]" style="background-color:var(--ry-green-subtle);border-color:var(--ry-green-border);color:var(--ry-green);">' +
      typeIconSvg +
      '</div>' +
      '<div class="min-w-0 flex-1">' +
      '<div class="flex items-start justify-between gap-2">' +
      '<h3 class="font-ui-mono text-[14px] font-bold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] transition-colors leading-snug inline-flex items-center gap-1.5 flex-wrap">' +
      '<a href="' +
      escapeHtml(detailHref) +
      '" class="hover:underline focus-visible:outline-none">' +
      escapeHtml(displayName) +
      '</a>' +
      secBadge +
      '</h3>' +
      '<div class="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">' +
      '<a href="#copy-' +
      escapeHtml(item.slug) +
      '" role="button" data-quick-copy="' +
      escapeHtml(item.id) +
      '" class="p-1.5 rounded-md border border-transparent hover:border-[var(--color-border)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer" title="Copy Antigravity install command" aria-label="Copy install command for ' +
      escapeHtml(displayName) +
      '">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>' +
      '</a>' +
      '<a href="#stack-' +
      escapeHtml(item.slug) +
      '" role="button" data-stack-add="' +
      escapeHtml(item.id) +
      '" class="p-1.5 rounded-md border border-transparent hover:border-[var(--color-border)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-tertiary)] hover:text-[var(--color-accent)] data-[in-stack=true]:text-[var(--color-accent)] cursor-pointer" title="Add to Antigravity Stack" aria-label="Add ' +
      escapeHtml(displayName) +
      ' to stack">' +
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>' +
      '</a>' +
      '</div>' +
      '</div>' +
      '<p class="text-[12px] text-[var(--color-text-secondary)] line-clamp-2 leading-[1.6] mt-1">' +
      escapeHtml(item.description) +
      '</p>' +
      '<div class="flex flex-wrap items-center gap-2 mt-3">' +
      '<span class="px-2 py-[3px] rounded bg-[var(--color-surface-2)] border border-[var(--color-border)] font-ui-mono text-[11.5px] font-medium text-[var(--color-text-secondary)]">' +
      escapeHtml(item.category) +
      '</span>' +
      '<span class="inline-flex items-center gap-1 px-2 py-[2px] rounded-full badge-downloads font-ui-mono text-[10.5px] lg:text-[11px] font-semibold whitespace-nowrap max-w-full">' +
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--ry-green)" stroke-width="2.2" class="shrink-0" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>' +
      '<span class="truncate">Antigravity ' +
      escapeHtml(item.antigravityKind) +
      '</span>' +
      '</span>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function renderFromFullList() {
    if (!fullList || !grid) return;
    const q = (searchInput?.value || '').trim().toLowerCase();
    const cat = selectedCategory;
    const sortBy = sortSelect ? sortSelect.value : 'featured';

    const matches = fullList.filter((item) => {
      const matchCat = cat === 'all' || item.category === cat;
      const matchQ =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    if (sortBy === 'name') {
      matches.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === 'category') {
      matches.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    }

    const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const start = (currentPage - 1) * PAGE_SIZE;
    const slice = matches.slice(start, start + PAGE_SIZE);

    grid.setAttribute('aria-busy', 'false');
    grid.innerHTML = slice.map(buildCardHtml).join('');

    if (countLabel) {
      countLabel.textContent = matches.length.toLocaleString('en-US') + ' components';
    }
    if (emptyState) {
      emptyState.classList.toggle('hidden', matches.length > 0);
    }
    if (paginationWrap) {
      paginationWrap.classList.toggle('hidden', totalPages <= 1);
      if (pageIndicator) pageIndicator.textContent = 'Page ' + currentPage + ' of ' + totalPages;
      if (prevBtn) prevBtn.disabled = currentPage <= 1;
      if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
    }
  }

  async function loadCatalogShard() {
    if (previewMode === 'skeleton') return;
    try {
      const items = window.__agyTemplates?.fetchTypeShard
        ? await window.__agyTemplates.fetchTypeShard(pageType)
        : await fetch(`${basePrefix}/catalog/${pageType}.json`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => (d && Array.isArray(d.items) ? d.items : []));

      fullList = items;
      window.__agyTemplates?.registerComponents(items);
      renderFromFullList();
    } catch {
      grid.setAttribute('aria-busy', 'false');
      grid.innerHTML =
        '<div class="col-span-full text-center py-12 px-4 rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-1)]">' +
        '<p class="font-ui-mono text-[13.5px] font-semibold text-[var(--color-text-primary)]">Could not load components</p>' +
        '<button type="button" id="catalog-retry-btn" class="mt-3 px-3.5 py-1.5 rounded-lg border border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)] font-ui-mono text-[12px] cursor-pointer">Retry</button>' +
        '</div>';
      document.getElementById('catalog-retry-btn')?.addEventListener('click', loadCatalogShard);
    }
  }

  function onFilterChanged() {
    currentPage = 1;
    if (fullList) renderFromFullList();
  }

  // Apply URL ?category= filter immediately so initial render matches
  const urlCat = new URLSearchParams(window.location.search).get('category')?.trim().toLowerCase();
  if (urlCat && catPills.some((p) => p.dataset.catPill === urlCat)) {
    selectedCategory = urlCat;
  }
  syncCategoryPillUI();

  for (const pill of catPills) {
    pill.addEventListener('click', () => {
      selectedCategory = pill.dataset.catPill || 'all';
      syncCategoryPillUI();
      updateCategoryQueryParam(selectedCategory);
      onFilterChanged();
    });
  }

  moreToggleBtn?.addEventListener('click', () => {
    if (!moreDrawer) return;
    const isHidden = moreDrawer.classList.toggle('hidden');
    moreToggleBtn.setAttribute('aria-expanded', String(!isHidden));
    if (!isHidden) {
      catFilterInput?.focus();
    }
  });

  catFilterInput?.addEventListener('input', () => {
    const q = catFilterInput.value.trim().toLowerCase();
    for (const pill of overflowPills) {
      const hay = (pill.dataset.catSearch || pill.textContent || '').toLowerCase();
      pill.classList.toggle('hidden', Boolean(q) && !hay.includes(q));
    }
  });

  searchInput?.addEventListener('input', onFilterChanged);
  sortSelect?.addEventListener('change', onFilterChanged);

  prevBtn?.addEventListener('click', () => {
    if (currentPage > 1 && fullList) {
      currentPage--;
      renderFromFullList();
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  nextBtn?.addEventListener('click', () => {
    if (fullList) {
      currentPage++;
      renderFromFullList();
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  filtersBtn?.addEventListener('click', () => {
    if (!extraFilters) return;
    const isHidden = extraFilters.classList.toggle('hidden');
    filtersBtn.setAttribute('aria-expanded', String(!isHidden));
  });

  resetBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (catFilterInput) {
      catFilterInput.value = '';
      overflowPills.forEach((p) => p.classList.remove('hidden'));
    }
    selectedCategory = 'all';
    syncCategoryPillUI();
    updateCategoryQueryParam('all');
    if (sortSelect) sortSelect.value = 'featured';
    currentPage = 1;
    if (fullList) renderFromFullList();
  });

  addPageBtn?.addEventListener('click', () => {
    const visibleIds = Array.from(grid.querySelectorAll('[data-comp-card]'))
      .filter((c) => !c.classList.contains('hidden'))
      .map((c) => c.getAttribute('data-comp-id'))
      .filter((id): id is string => Boolean(id));
    window.__agyTemplates?.addManyToStack(visibleIds);
  });

  if (viewGridBtn && viewListBtn) {
    viewGridBtn.addEventListener('click', () => {
      grid.classList.remove('md:grid-cols-1');
      grid.classList.add('md:grid-cols-2');
      viewGridBtn.className =
        'h-full px-2 rounded-md bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs cursor-pointer inline-flex items-center justify-center';
      viewListBtn.className =
        'h-full px-2 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer inline-flex items-center justify-center';
    });
    viewListBtn.addEventListener('click', () => {
      grid.classList.remove('md:grid-cols-2');
      grid.classList.add('md:grid-cols-1');
      viewListBtn.className =
        'h-full px-2 rounded-md bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs cursor-pointer inline-flex items-center justify-center';
      viewGridBtn.className =
        'h-full px-2 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] cursor-pointer inline-flex items-center justify-center';
    });
  }

  loadCatalogShard();
})();
