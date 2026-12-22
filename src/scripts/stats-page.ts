import { getComponentUrl } from './component-utils';
import { fetchLiveStats, type LiveStatsResponse } from './telemetry';
import { escapeHtml, formatAcronyms, renderTypeIconSvg } from './type-icons';

interface CatalogStatsSnapshot {
  generatedAt: string;
  sourceCommitShort: string;
  totalComponents: number;
  totalUniqueCategories: number;
  totalCollections: number;
  aiSummariesCount: number;
  byType: Array<{ type: string; label: string; count: number; target: string }>;
  topCategories: Array<{ slug: string; count: number }>;
  formats: Array<{ kind: string; count: number }>;
  licenses: Array<{ name: string; count: number }>;
  collections: Array<{ slug: string; title: string; focus: string; count: number }>;
}

(function initStatsPage() {
  const typesContainer = document.getElementById('stats-types-bars');
  if (!typesContainer) return;

  const basePrefix = (document.documentElement.dataset.base || '').replace(/\/+$/, '');

  function setText(id: string, value: string) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function renderLeaderboard(
    containerId: string,
    entries: Array<{ id: string; count: number }>,
    emptyHint: string,
    metricLabel: string,
  ) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (!entries.length) {
      el.innerHTML =
        `<div class="py-8 px-3 text-center rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-1)]/50">` +
        `<p class="font-ui-mono text-[12.5px] font-semibold text-[var(--color-text-secondary)]">No live events recorded yet</p>` +
        `<p class="text-[12px] text-[var(--color-text-tertiary)] mt-1">${escapeHtml(emptyHint)}</p>` +
        `</div>`;
      return;
    }

    const max = Math.max(1, entries[0].count);
    el.innerHTML = entries
      .slice(0, 10)
      .map((entry, idx) => {
        const parts = entry.id.split('/');
        const type = parts[0] || 'skills';
        const slug = parts[parts.length - 1] || entry.id;
        const isAdvisor = entry.id === 'plugins/official/agytmpl-advisor';
        const href = isAdvisor
          ? `${basePrefix}/plugins#plugins-advisor-plugin`
          : type === 'collections'
            ? `${basePrefix}/collections`
            : getComponentUrl(type, slug, basePrefix);
        const pct = Math.max(6, Math.round((entry.count / max) * 100));

        return (
          `<a href="${escapeHtml(href)}" class="group block rounded-lg px-2.5 py-2 hover:bg-[var(--color-surface-2)]/70 transition-colors">` +
          `<div class="flex items-center justify-between gap-2 text-[12.5px]">` +
          `<span class="flex items-center gap-2 min-w-0">` +
          `<span class="font-ui-mono text-[11px] text-[var(--color-text-tertiary)] w-5 tabular-nums">${idx + 1}.</span>` +
          `<span class="shrink-0 text-[var(--color-text-tertiary)] group-hover:text-[var(--ry-green)]">${renderTypeIconSvg(type, 14)}</span>` +
          `<span class="font-ui-mono font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] truncate">${escapeHtml(formatAcronyms(slug.replace(/-/g, ' ')))}</span>` +
          `<span class="font-ui-mono text-[10.5px] text-[var(--color-text-tertiary)] hidden sm:inline shrink-0">${escapeHtml(type)}</span>` +
          `</span>` +
          `<span class="font-ui-mono text-[12px] font-semibold text-[var(--ry-green)] tabular-nums shrink-0">${entry.count.toLocaleString('en-US')} <span class="text-[10.5px] font-normal text-[var(--color-text-tertiary)]">${escapeHtml(metricLabel)}</span></span>` +
          `</div>` +
          `<div class="mt-1.5 h-1 rounded-full bg-[var(--color-surface-2)] overflow-hidden">` +
          `<div class="h-full rounded-full bg-[var(--ry-green)]/75" style="width:${pct}%"></div>` +
          `</div>` +
          `</a>`
        );
      })
      .join('');
  }

  function renderDailyChart(daily: LiveStatsResponse['daily']) {
    const chartEl = document.getElementById('stats-daily-chart');
    const labelsEl = document.getElementById('stats-daily-labels');
    if (!chartEl || !labelsEl) return;

    const maxVal = Math.max(
      1,
      ...daily.map((d) => Math.max(d.views, d.installs)),
    );

    chartEl.innerHTML = daily
      .map((d) => {
        const viewH = d.views > 0 ? Math.max(6, Math.round((d.views / maxVal) * 100)) : 2;
        const instH = d.installs > 0 ? Math.max(6, Math.round((d.installs / maxVal) * 100)) : 2;
        const title = `${d.date}: ${d.views} views, ${d.installs} installs/copies`;
        return (
          `<div class="flex-1 h-full flex items-end justify-center gap-0.5 sm:gap-1 group" title="${escapeHtml(title)}">` +
          `<div class="w-1/2 max-w-[14px] rounded-t transition-all duration-300 ${d.views > 0 ? 'bg-[var(--color-text-secondary)]/55 group-hover:bg-[var(--color-text-primary)]' : 'bg-[var(--color-surface-2)]'}" style="height:${viewH}%"></div>` +
          `<div class="w-1/2 max-w-[14px] rounded-t transition-all duration-300 ${d.installs > 0 ? 'bg-[var(--ry-green)]/85 group-hover:bg-[var(--ry-green)]' : 'bg-[var(--color-surface-2)]'}" style="height:${instH}%"></div>` +
          `</div>`
        );
      })
      .join('');

    labelsEl.innerHTML = daily
      .map((d, idx) => {
        const short = d.date.slice(5);
        const show = idx === 0 || idx === daily.length - 1 || idx % 3 === 0;
        return `<span class="flex-1 text-center truncate">${show ? escapeHtml(short) : ''}</span>`;
      })
      .join('');
  }

  function renderCatalogSnapshot(snap: CatalogStatsSnapshot, live: LiveStatsResponse | null) {
    setText('stats-unique-cats', `${snap.totalUniqueCategories} unique`);

    const maxType = Math.max(1, ...snap.byType.map((t) => t.count));
    typesContainer!.innerHTML = snap.byType
      .map((t) => {
        const pct = Math.max(2, Math.round((t.count / maxType) * 100));
        const liveType = live?.byType?.[t.type];
        const liveExtra =
          liveType && (liveType.views > 0 || liveType.installs > 0)
            ? ` · ${liveType.views} views / ${liveType.installs} installs`
            : '';
        return (
          `<a href="${escapeHtml(`${basePrefix}/${t.type}`)}" class="group block space-y-1.5">` +
          `<div class="flex items-center justify-between gap-2 text-[13px]">` +
          `<span class="inline-flex items-center gap-2 font-ui-mono font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)]">` +
          `<span class="text-[var(--color-text-tertiary)] group-hover:text-[var(--ry-green)]">${renderTypeIconSvg(t.type, 15)}</span>` +
          `<span>${escapeHtml(t.label)}</span>` +
          `</span>` +
          `<span class="font-ui-mono text-[12px] text-[var(--color-text-secondary)] tabular-nums">` +
          `<strong class="text-[var(--color-text-primary)]">${t.count.toLocaleString('en-US')}</strong>${escapeHtml(liveExtra)}` +
          `</span>` +
          `</div>` +
          `<div class="h-2 rounded-full bg-[var(--color-surface-2)] overflow-hidden">` +
          `<div class="h-full rounded-full bg-[var(--ry-green)]/80 group-hover:bg-[var(--ry-green)] transition-all duration-300" style="width:${pct}%"></div>` +
          `</div>` +
          `</a>`
        );
      })
      .join('');

    const catsEl = document.getElementById('stats-categories-bars');
    if (catsEl) {
      const maxCat = Math.max(1, ...snap.topCategories.map((c) => c.count));
      catsEl.innerHTML = snap.topCategories
        .map((c) => {
          const pct = Math.max(3, Math.round((c.count / maxCat) * 100));
          return (
            `<a href="${escapeHtml(`${basePrefix}/skills?category=${encodeURIComponent(c.slug)}`)}" class="group block space-y-1">` +
            `<div class="flex items-center justify-between gap-2 text-[12.5px]">` +
            `<span class="font-ui-mono text-[var(--color-text-secondary)] group-hover:text-[var(--ry-green)] truncate">${escapeHtml(c.slug)}</span>` +
            `<span class="font-ui-mono text-[12px] font-semibold text-[var(--color-text-primary)] tabular-nums">${c.count.toLocaleString('en-US')}</span>` +
            `</div>` +
            `<div class="h-1.5 rounded-full bg-[var(--color-surface-2)] overflow-hidden">` +
            `<div class="h-full rounded-full bg-[var(--color-text-secondary)]/55 group-hover:bg-[var(--ry-green)] transition-all duration-300" style="width:${pct}%"></div>` +
            `</div>` +
            `</a>`
          );
        })
        .join('');
    }

    const fmtEl = document.getElementById('stats-formats-list');
    if (fmtEl) {
      fmtEl.innerHTML = snap.formats
        .map((f) => {
          const share = Math.round((f.count / Math.max(1, snap.totalComponents)) * 100);
          return (
            `<div class="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--color-border)]/50 last:border-b-0 text-[12.5px]">` +
            `<code class="font-ui-mono text-[var(--ry-green)]">${escapeHtml(f.kind)}</code>` +
            `<span class="font-ui-mono text-[var(--color-text-secondary)] tabular-nums">${f.count.toLocaleString('en-US')} <span class="text-[var(--color-text-tertiary)]">(${share}%)</span></span>` +
            `</div>`
          );
        })
        .join('');
    }

    const colEl = document.getElementById('stats-collections-list');
    if (colEl) {
      colEl.innerHTML = snap.collections
        .map((c) => {
          const copies = live?.collections?.[c.slug] || 0;
          return (
            `<a href="${escapeHtml(`${basePrefix}/collections`)}" class="group flex items-center justify-between gap-2 py-1.5 border-b border-[var(--color-border)]/50 last:border-b-0 text-[12.5px]">` +
            `<span class="text-[var(--color-text-primary)] group-hover:text-[var(--ry-green)] truncate">${escapeHtml(c.title)}</span>` +
            `<span class="font-ui-mono text-[11.5px] text-[var(--color-text-tertiary)] tabular-nums shrink-0">${c.count} items${copies > 0 ? ` · ${copies} copies` : ''}</span>` +
            `</a>`
          );
        })
        .join('');
    }
  }

  async function boot() {
    const [snapRes, live] = await Promise.all([
      fetch(`${basePrefix}/catalog/stats.json`)
        .then((r) => (r.ok ? (r.json() as Promise<CatalogStatsSnapshot>) : null))
        .catch(() => null),
      fetchLiveStats(),
    ]);

    const statusDot = document.getElementById('stats-live-dot');
    const statusLabel = document.getElementById('stats-live-label');

    if (live && live.live) {
      if (statusDot) {
        statusDot.className = 'w-2 h-2 rounded-full bg-[var(--ry-green)] ry-pulse-dot';
      }
      if (statusLabel) statusLabel.textContent = 'Live telemetry active';
      setText('stat-page-views', live.totals.pageViews.toLocaleString('en-US'));
      setText('stat-comp-views', live.totals.componentViews.toLocaleString('en-US'));
      setText('stat-script-copies', live.totals.scriptCopies.toLocaleString('en-US'));
      setText('stat-downloads', live.totals.downloads.toLocaleString('en-US'));
      setText('stat-open-agy', live.totals.openAgy.toLocaleString('en-US'));
      setText('stat-col-copies', live.totals.collectionCopies.toLocaleString('en-US'));
      try {
        const dt = new Date(live.updatedAt);
        setText('stats-updated-at', `Updated ${dt.toUTCString().replace(' GMT', ' UTC')}`);
      } catch {
        // ignore
      }
      renderDailyChart(live.daily);
      renderLeaderboard(
        'stats-top-viewed-list',
        live.topViewed,
        'Open any template page to start tracking anonymous views.',
        'views',
      );
      renderLeaderboard(
        'stats-top-installed-list',
        live.topInstalled,
        'Copy an install script, download a file, or click Open in Antigravity.',
        'installs',
      );
    } else {
      if (statusDot) statusDot.className = 'w-2 h-2 rounded-full bg-amber-400';
      if (statusLabel) statusLabel.textContent = 'Static preview (live counters active on server)';
      for (const id of [
        'stat-page-views',
        'stat-comp-views',
        'stat-script-copies',
        'stat-downloads',
        'stat-open-agy',
        'stat-col-copies',
      ]) {
        setText(id, '0');
      }
      const emptyDays = Array.from({ length: 14 }, (_, i) => {
        const d = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10);
        return { date: d, views: 0, installs: 0 };
      });
      renderDailyChart(emptyDays);
      renderLeaderboard(
        'stats-top-viewed-list',
        [],
        'Live view telemetry activates automatically on staging.ryzone.de and agytmpl.ryzone.de.',
        'views',
      );
      renderLeaderboard(
        'stats-top-installed-list',
        [],
        'Live install & download telemetry activates automatically on staging.ryzone.de and agytmpl.ryzone.de.',
        'installs',
      );
    }

    if (snapRes) {
      renderCatalogSnapshot(snapRes, live);
    }
  }

  boot();
})();
