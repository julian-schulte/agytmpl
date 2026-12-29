import fs from 'node:fs';
import path from 'node:path';
import type { ComponentType } from './antigravity';
import { BROWSE_TYPES } from './typeMeta';

export interface CategoryItemSummary {
  id: string;
  slug: string;
  name: string;
  type: ComponentType;
  category: string;
  description: string;
  antigravityKind: string;
  workspacePath?: string;
  rawUrl?: string;
  security?: {
    status: 'clean' | 'low';
    issueCount: number;
    score: number;
  };
}

export interface TypeCategoryEntry {
  slug: string;
  label: string;
  count: number;
  hasDedicatedPage: boolean;
}

export interface GlobalCategoryEntry {
  slug: string;
  label: string;
  total: number;
  byType: Partial<Record<ComponentType, number>>;
  primaryType: ComponentType;
  hasDedicatedPage: boolean;
  description: string;
  items: CategoryItemSummary[];
}

export const DEDICATED_CATEGORY_MIN_ITEMS = 15;

const ACRONYM_MAP: Array<[RegExp, string]> = [
  [/\bAi\b/g, 'AI'],
  [/\bApi\b/g, 'API'],
  [/\bApis\b/g, 'APIs'],
  [/\bCli\b/g, 'CLI'],
  [/\bCss\b/g, 'CSS'],
  [/\bDb\b/g, 'DB'],
  [/\bDevops\b/g, 'DevOps'],
  [/\bDevtools\b/g, 'DevTools'],
  [/\bHtml\b/g, 'HTML'],
  [/\bIde\b/g, 'IDE'],
  [/\bIos\b/g, 'iOS'],
  [/\bLlm\b/g, 'LLM'],
  [/\bLlms\b/g, 'LLMs'],
  [/\bMcp\b/g, 'MCP'],
  [/\bMcps\b/g, 'MCPs'],
  [/\bMl\b/g, 'ML'],
  [/\bQa\b/g, 'QA'],
  [/\bSeo\b/g, 'SEO'],
  [/\bSql\b/g, 'SQL'],
  [/\bUi\b/g, 'UI'],
  [/\bUx\b/g, 'UX'],
];

const CURATED_DESCRIPTIONS: Record<string, string> = {
  development:
    'Core software engineering skills, coding agents, workflow commands, and workspace configs for full-stack development in Antigravity & Gemini.',
  scientific:
    'Domain-specific scientific computing, bioinformatics, data analysis, and research workflows formatted as native Antigravity templates.',
  'ai-research':
    'Templates for LLM evaluation, agent architectures, prompt engineering, RAG pipelines, and applied AI research.',
  productivity:
    'Practical helpers, workflow automations, note-taking tools, and daily developer shortcuts for faster work in Antigravity.',
  devtools:
    'Build tooling, package managers, linters, repository utilities, and local developer environment integrations.',
  'business-marketing':
    'Copywriting frameworks, positioning helpers, campaign checklists, and go-to-market templates for product launches.',
  security:
    'Application security audits, secret scanning hooks, least-privilege workspace rules, and hardening guides verified by NVIDIA SkillSpector.',
  'programming-languages':
    'Language-specific idioms, style guides, and specialist coding assistants for TypeScript, Python, Rust, Go, Swift, and more.',
  'expert-advisors':
    'Role-focused reviewer agents and architectural advisors for structured second opinions on code, product, and system design.',
  'google-workspace':
    'Integrations and skills for Gmail, Google Drive, Docs, Sheets, and Calendar automation.',
  database:
    'Schema design, query optimization, migrations, and MCP connectors for PostgreSQL, SQLite, Prisma, Supabase, and MongoDB.',
  'development-tools':
    'CLI wrappers, debugging helpers, git utilities, and IDE extensions tailored to Antigravity workspaces.',
  'data-ai':
    'Data pipelines, analytics workflows, ETL helpers, and machine learning tooling for Gemini-powered agents.',
  'devops-infrastructure':
    'Docker, Kubernetes, Terraform, CI/CD pipelines, and cloud infrastructure templates.',
  'web-data':
    'Structured web extraction, API integration, and browser automation components.',
  'creative-design':
    'UI/UX craft guidelines, design systems, typography scales, CSS motion patterns, and visual frontend workflows.',
  marketing:
    'SEO checks, content strategy templates, analytics workflows, and conversion copy helpers.',
  'enterprise-communication':
    'Structured documentation, technical writing, release notes, and stakeholder communication workflows.',
  'web-development':
    'Modern frontend and backend templates covering React, Next.js, Astro, Tailwind CSS, and TypeScript.',
  utilities:
    'Focused single-purpose scripts, converters, and quick helpers ready to drop into .agents/.',
  statusline:
    'Compact terminal status bar scripts and telemetry indicators for developer workflows.',
  documentation:
    'API docs, architecture decision records, README generators, and technical writing workflows.',
  git:
    'Commit hygiene, branch automation, PR reviews, and safety hooks for Git repositories.',
  'project-management':
    'Task breakdowns, sprint planning templates, issue triage workflows, and milestone tracking.',
  testing:
    'Unit testing, end-to-end browser checks, coverage analysis, and QA verification workflows.',
  'document-processing':
    'Tools and skills for reading, converting, and structuring PDF, Markdown, DOCX, and spreadsheet files.',
};

export function formatCategoryLabel(slug: string): string {
  const spaced = slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
  let formatted = spaced;
  for (const [pattern, replacement] of ACRONYM_MAP) {
    formatted = formatted.replace(pattern, replacement);
  }
  return formatted || 'General';
}

function buildFallbackDescription(label: string, total: number, typeNames: string[]): string {
  const typesText = typeNames.slice(0, 3).join(', ');
  return `Browse ${total} NVIDIA SkillSpector-verified ${label} templates (${typesText}) formatted for Google Antigravity & Gemini.`;
}

let cachedAll: GlobalCategoryEntry[] | null = null;
let cachedByType: Record<ComponentType, TypeCategoryEntry[]> | null = null;

function loadAllShards(): void {
  if (cachedAll && cachedByType) return;

  const catalogDir = path.resolve(process.cwd(), 'public', 'catalog');
  const globalMap = new Map<
    string,
    {
      slug: string;
      total: number;
      byType: Partial<Record<ComponentType, number>>;
      items: CategoryItemSummary[];
    }
  >();

  const perTypeCounts: Record<ComponentType, Map<string, number>> = {
    skills: new Map(),
    agents: new Map(),
    commands: new Map(),
    settings: new Map(),
    hooks: new Map(),
    mcps: new Map(),
    mods: new Map(),
    plugins: new Map(),
  };

  for (const type of BROWSE_TYPES) {
    const shardPath = path.join(catalogDir, `${type}.json`);
    if (!fs.existsSync(shardPath)) continue;
    const raw = JSON.parse(fs.readFileSync(shardPath, 'utf8')) as {
      items?: CategoryItemSummary[];
    };
    const items = Array.isArray(raw.items) ? raw.items : [];

    for (const item of items) {
      const slug = (item.category || 'general').trim().toLowerCase();
      perTypeCounts[type].set(slug, (perTypeCounts[type].get(slug) || 0) + 1);

      let entry = globalMap.get(slug);
      if (!entry) {
        entry = { slug, total: 0, byType: {}, items: [] };
        globalMap.set(slug, entry);
      }
      entry.total += 1;
      entry.byType[type] = (entry.byType[type] || 0) + 1;
      entry.items.push({
        id: item.id,
        slug: item.slug,
        name: item.name,
        type,
        category: slug,
        description: item.description || '',
        antigravityKind: item.antigravityKind || type,
        workspacePath: item.workspacePath,
        rawUrl: item.rawUrl,
        security: item.security,
      });
    }
  }

  const dedicatedSlugs = new Set<string>();
  const allEntries: GlobalCategoryEntry[] = Array.from(globalMap.values())
    .sort((a, b) => b.total - a.total || a.slug.localeCompare(b.slug))
    .map((entry) => {
      const hasDedicatedPage = entry.total >= DEDICATED_CATEGORY_MIN_ITEMS;
      if (hasDedicatedPage) dedicatedSlugs.add(entry.slug);

      const sortedTypes = (Object.entries(entry.byType) as Array<[ComponentType, number]>).sort(
        (a, b) => b[1] - a[1],
      );
      const primaryType = sortedTypes[0]?.[0] || 'skills';
      const label = formatCategoryLabel(entry.slug);
      const typeNames = sortedTypes.map(([t]) => t.charAt(0).toUpperCase() + t.slice(1));

      return {
        slug: entry.slug,
        label,
        total: entry.total,
        byType: entry.byType,
        primaryType,
        hasDedicatedPage,
        description:
          CURATED_DESCRIPTIONS[entry.slug] ||
          buildFallbackDescription(label, entry.total, typeNames),
        items: entry.items,
      };
    });

  const byTypeResult = {} as Record<ComponentType, TypeCategoryEntry[]>;
  for (const type of BROWSE_TYPES) {
    byTypeResult[type] = Array.from(perTypeCounts[type].entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([slug, count]) => ({
        slug,
        label: formatCategoryLabel(slug),
        count,
        hasDedicatedPage: dedicatedSlugs.has(slug),
      }));
  }

  cachedAll = allEntries;
  cachedByType = byTypeResult;
}

export function getAllGlobalCategories(): GlobalCategoryEntry[] {
  loadAllShards();
  return cachedAll || [];
}

export function getDedicatedCategories(): GlobalCategoryEntry[] {
  return getAllGlobalCategories().filter((c) => c.hasDedicatedPage);
}

export function getCategoryStatsForType(type: ComponentType): TypeCategoryEntry[] {
  loadAllShards();
  return cachedByType?.[type] || [];
}

export function getCategoryBySlug(slug: string): GlobalCategoryEntry | undefined {
  return getAllGlobalCategories().find((c) => c.slug === slug);
}

export const TYPE_SEO_GUIDES: Record<
  ComponentType,
  {
    installPath: string;
    summary: string;
    howItWorks: string;
  }
> = {
  skills: {
    installPath: '.agents/skills/<name>/SKILL.md',
    summary:
      'Skills are reusable markdown playbooks that teach Antigravity & Gemini specialized workflows, coding standards, or domain checklists on demand.',
    howItWorks:
      'Antigravity discovers skills via progressive disclosure: only names and descriptions stay in context until a matching task activates the full instructions.',
  },
  agents: {
    installPath: '.agents/skills/<name>/SKILL.md',
    summary:
      'Specialist agents provide focused reviewer, architect, debugger, and domain-expert personas that can be invoked directly or via subagents.',
    howItWorks:
      'Every agent template is normalized from upstream formats into clean Antigravity skill packages and scanned by NVIDIA SkillSpector before publishing.',
  },
  commands: {
    installPath: '.agents/skills/<name>/SKILL.md',
    summary:
      'Workflow commands turn repeatable tasks like code reviews, PR generation, release checklists, and test scaffolding into one-step instructions.',
    howItWorks:
      'Drop them into your workspace .agents/ folder to share consistent workflows across a repository, or install globally in ~/.gemini/config/.',
  },
  settings: {
    installPath: '~/.gemini/config/config.json',
    summary:
      'Settings templates provide safe default rules, permission boundaries, and workspace configurations ready to merge into your Antigravity config.',
    howItWorks:
      'The installer automatically merges multiple settings JSON blocks cleanly without overwriting unrelated keys in your existing configuration.',
  },
  hooks: {
    installPath: '.agents/hooks.json',
    summary:
      'Lifecycle hooks run shell checks automatically before or after tool calls (PreToolUse, PostToolUse, SessionStart, Stop) to catch secrets or enforce guards.',
    howItWorks:
      'AGY TEMPLATES converts upstream hook events to Antigravity protojson, bundles companion .py/.sh scripts automatically, and merges multiple hooks into one hooks.json.',
  },
  mcps: {
    installPath: '~/.gemini/config/mcp_config.json',
    summary:
      'Model Context Protocol (MCP) templates connect Antigravity to external tools, databases, browsers, APIs, and local services.',
    howItWorks:
      'Each MCP server config is formatted for mcp_config.json and merges cleanly alongside existing servers in your setup.',
  },
  mods: {
    installPath: '.agents/plugins/<name>/plugin.json',
    summary:
      'Mods extend Antigravity with interactive helpers, statusline integrations, and multi-file bundles packaged cleanly with a native plugin manifest.',
    howItWorks:
      'All markdown-based mods are automatically packaged with a valid plugin.json and README.md for direct discovery.',
  },
  plugins: {
    installPath: '.agents/plugins/<name>/plugin.json',
    summary:
      'Plugins combine rules (AGENTS.md), skills, hooks, and MCP configurations into a single shareable Antigravity package.',
    howItWorks:
      'Install any plugin into workspace or global scope with one script, or open it directly in Antigravity.',
  },
};
