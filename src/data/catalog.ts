import type { CatalogComponent, ComponentType } from './antigravity';
import forkSnapshot from './fork-snapshot.json';

export const CATALOG_MANIFEST = forkSnapshot.manifest;
export const CATEGORIES_BY_TYPE: Record<ComponentType, string[]> =
  forkSnapshot.categoriesByType as Record<ComponentType, string[]>;

export interface TopCategory {
  slug: string;
  name: string;
  count: number;
}

export const TOP_CATEGORIES: TopCategory[] =
  (forkSnapshot as unknown as { topCategories?: TopCategory[] }).topCategories || [];

export const COMPONENTS_BY_TYPE: Record<ComponentType, CatalogComponent[]> =
  forkSnapshot.topByType as unknown as Record<ComponentType, CatalogComponent[]>;

export const SKILLS = COMPONENTS_BY_TYPE.skills;
export const AGENTS = COMPONENTS_BY_TYPE.agents;
export const COMMANDS = COMPONENTS_BY_TYPE.commands;
export const SETTINGS = COMPONENTS_BY_TYPE.settings;
export const HOOKS = COMPONENTS_BY_TYPE.hooks;
export const MCPS = COMPONENTS_BY_TYPE.mcps;
export const MODS = COMPONENTS_BY_TYPE.mods;
export const PLUGINS = COMPONENTS_BY_TYPE.plugins;

export const ALL_COMPONENTS: CatalogComponent[] = [
  ...SKILLS,
  ...AGENTS,
  ...COMMANDS,
  ...SETTINGS,
  ...HOOKS,
  ...MCPS,
  ...MODS,
  ...PLUGINS,
];

export interface StarterCollection {
  slug: string;
  title: string;
  description: string;
  componentIds: string[];
  commandPreview: string;
}

function findId(type: ComponentType, slugPart: string): string {
  const found = COMPONENTS_BY_TYPE[type].find(
    (c) => c.slug === slugPart || c.slug.includes(slugPart)
  );
  return found ? found.id : COMPONENTS_BY_TYPE[type][0]?.id || '';
}

export const COLLECTIONS: StarterCollection[] = [
  {
    slug: 'frontend-that-looks-designed',
    title: 'Frontend that looks designed',
    description: 'Design judgment, UI code standards, a frontend builder and a UX reviewer — synced from your fork for .agents/skills/.',
    componentIds: [
      findId('skills', 'frontend-design'),
      findId('skills', 'senior-frontend'),
      findId('agents', 'frontend-developer'),
      findId('agents', 'ui-ux-designer'),
    ].filter(Boolean),
    commandPreview: 'mkdir -p .agents/skills/{frontend-design,senior-frontend,frontend-developer,ui-ux-designer}',
  },
  {
    slug: 'security-baseline',
    title: 'Security baseline',
    description: 'Find vulnerabilities, lock down sensitive files, and add Antigravity PreToolUse hooks from your GitHub fork.',
    componentIds: [
      findId('skills', 'senior-security'),
      findId('settings', 'deny-sensitive-files'),
      findId('hooks', 'security'),
      findId('commands', 'security'),
    ].filter(Boolean),
    commandPreview: 'mkdir -p .agents/skills/senior-security && touch .agents/hooks.json',
  },
  {
    slug: 'code-review-and-tests',
    title: 'Code review and tests',
    description: 'Review a diff, get a second opinion from a specialist agent, and generate missing tests automatically.',
    componentIds: [
      findId('skills', 'code-reviewer'),
      findId('agents', 'code-reviewer'),
      findId('commands', 'generate-tests'),
      findId('commands', 'code-review'),
    ].filter(Boolean),
    commandPreview: 'mkdir -p .agents/skills/{code-reviewer,generate-tests,code-review}',
  },
];

export const FEATURED_SPOTLIGHT_IDS: string[] = [
  SKILLS[0]?.id,
  AGENTS[0]?.id,
  COMMANDS[0]?.id,
].filter((id): id is string => Boolean(id));

export const RECENT_FORK_IDS: string[] = [
  SKILLS[6]?.id,
  AGENTS[6]?.id,
  COMMANDS[6]?.id,
  MCPS[0]?.id,
  HOOKS[0]?.id,
  PLUGINS[0]?.id,
  SETTINGS[0]?.id,
  MODS[0]?.id,
].filter((id): id is string => Boolean(id));

export function getComponentById(id: string): CatalogComponent | undefined {
  return ALL_COMPONENTS.find((c) => c.id === id);
}
