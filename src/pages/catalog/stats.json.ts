import type { APIRoute } from 'astro';
import { CATALOG_MANIFEST } from '../../data/catalog';
import catalogStats from '../../data/catalog-stats.json';
import { CURATED_COLLECTIONS } from '../../data/collections';
import { BROWSE_TYPES, TYPE_META } from '../../data/typeMeta';

export const GET: APIRoute = () => {
  const byType = BROWSE_TYPES.map((t) => ({
    type: t,
    label: TYPE_META[t].label,
    count: (CATALOG_MANIFEST.counts as Record<string, number>)[t] || 0,
    target: TYPE_META[t].antigravityTarget,
  })).sort((a, b) => b.count - a.count);

  const collections = CURATED_COLLECTIONS.map((c) => ({
    slug: c.slug,
    title: c.title,
    focus: c.focus,
    count: c.items.length,
  }));

  const manifestAny = CATALOG_MANIFEST as Record<string, unknown>;
  return new Response(
    JSON.stringify({
      generatedAt: CATALOG_MANIFEST.syncedAt,
      sourceCommitShort: manifestAny.sourceCommitShort || '',
      totalComponents: CATALOG_MANIFEST.totalComponents,
      totalUniqueCategories: catalogStats.totalUniqueCategories,
      totalCollections: CURATED_COLLECTIONS.length,
      aiSummariesCount: catalogStats.aiSummariesCount,
      repoStats: manifestAny.repoStats || { stars: 0, forks: 0 },
      quality: manifestAny.quality || null,
      byType,
      topCategories: catalogStats.topCategories,
      formats: catalogStats.formats,
      licenses: catalogStats.licenses,
      collections,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
    },
  );
};
