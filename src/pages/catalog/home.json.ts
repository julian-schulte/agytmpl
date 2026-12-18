import type { APIRoute } from 'astro';
import { HOME_TAB_ORDER } from '../../data/typeMeta';
import {
  COMPONENTS_BY_TYPE,
  COLLECTIONS,
  FEATURED_SPOTLIGHT_IDS,
  RECENT_FORK_IDS,
  getComponentById,
} from '../../data/catalog';
import { SITE_CONFIG } from '../../config/site';
import type { CatalogComponent } from '../../data/antigravity';

function toLightItem(c: CatalogComponent) {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    type: c.type,
    category: c.category,
    description: c.description.slice(0, 180),
    downloads: c.downloads,
    antigravityKind: c.antigravityKind,
    workspacePath: c.workspacePath,
    globalPath: c.globalPath,
    rawUrl: c.rawUrl || '',
    githubUrl: c.githubUrl || SITE_CONFIG.sourceRepoUrl,
  };
}

export const GET: APIRoute = () => {
  const byType: Record<string, ReturnType<typeof toLightItem>[]> = {};
  for (const tabType of HOME_TAB_ORDER) {
    byType[tabType] = (COMPONENTS_BY_TYPE[tabType] || []).slice(0, 8).map(toLightItem);
  }

  const spotlight = FEATURED_SPOTLIGHT_IDS
    .map((id) => getComponentById(id))
    .filter((c): c is CatalogComponent => Boolean(c))
    .map(toLightItem);

  const recent = RECENT_FORK_IDS
    .map((id) => getComponentById(id))
    .filter((c): c is CatalogComponent => Boolean(c))
    .map(toLightItem);

  const collections = COLLECTIONS.map((col) => ({
    slug: col.slug,
    title: col.title,
    description: col.description,
    commandPreview: col.commandPreview,
    componentIds: col.componentIds,
    items: col.componentIds
      .map((id) => getComponentById(id))
      .filter((c): c is CatalogComponent => Boolean(c))
      .map(toLightItem),
  }));

  return new Response(
    JSON.stringify({ byType, spotlight, recent, collections }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
    },
  );
};
