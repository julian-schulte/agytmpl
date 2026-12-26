import type { ComponentType } from './antigravity';
import catalogStats from './catalog-stats.json';

export interface CollectionComponentRef {
  id: string;
  slug: string;
  name: string;
  type: ComponentType;
  category: string;
  description: string;
  antigravityKind: string;
  workspacePath: string;
  globalPath: string;
  rawUrl: string;
  githubUrl: string;
}

export interface CuratedCollectionDef {
  slug: string;
  title: string;
  focus: string;
  harmonyNote: string;
  description: string;
  commandPreview: string;
  componentIds: string[];
}

export interface ResolvedCollection extends CuratedCollectionDef {
  items: CollectionComponentRef[];
}

const CURATED_COLLECTION_DEFS: CuratedCollectionDef[] = [
  {
    slug: 'frontend-ui-craft',
    title: 'Frontend & UI Craft',
    focus: 'Design & UI',
    harmonyNote: 'Design taste -> tokens & design system -> production frontend -> UX review',
    description:
      'Pairs aesthetic direction and design-system tokens with senior React/TypeScript execution and UX review so interfaces feel authored, not templated.',
    commandPreview: 'install-frontend-ui-craft',
    componentIds: [
      'skills/creative-design/frontend-design',
      'skills/creative-design/web-design-guidelines',
      'skills/creative-design/accessibility-auditor',
      'skills/creative-design/ui-design-system',
      'skills/development/senior-frontend',
      'agents/development-team/frontend-developer',
    ],
  },
  {
    slug: 'security-hardening',
    title: 'Security Hardening Suite',
    focus: 'Security',
    harmonyNote: 'Threat review -> audit -> file protection, force-push guard & sensitive-file deny rules',
    description:
      'Combines senior AppSec guidance and an audit specialist with SkillSpector-verified security hooks and permission rules protecting sensitive files and Git history.',
    commandPreview: 'install-security-hardening',
    componentIds: [
      'skills/development/senior-security',
      'agents/security/security-auditor',
      'hooks/security/security-scanner',
      'hooks/security/file-protection',
      'hooks/security/force-push-blocker',
      'settings/permissions/deny-sensitive-files',
    ],
  },
  {
    slug: 'code-quality-testing',
    title: 'Code Quality & Testing',
    focus: 'Engineering',
    harmonyNote: 'Clean code -> automated linting -> diff review -> targeted test generation',
    description:
      'A tight daily engineering loop: write cleaner modules, auto-lint on save, review every diff systematically, and generate missing unit or integration tests.',
    commandPreview: 'install-code-quality-testing',
    componentIds: [
      'skills/development/clean-code',
      'skills/development/code-reviewer',
      'agents/development-tools/test-engineer',
      'commands/testing/generate-tests',
      'commands/utilities/refactor-code',
      'hooks/development-tools/lint-on-save',
    ],
  },
  {
    slug: 'fullstack-typescript',
    title: 'Full-Stack Web & TypeScript',
    focus: 'Full-Stack',
    harmonyNote: 'Strict TypeScript + React patterns + live docs + browser verification',
    description:
      'Everything for modern web apps: full-stack architecture, strict TypeScript, React best practices, live library docs via Context7, and real Playwright E2E checks.',
    commandPreview: 'install-fullstack-typescript',
    componentIds: [
      'skills/development/senior-fullstack',
      'skills/development/typescript-pro',
      'skills/web-development/react-best-practices',
      'skills/development/webapp-testing',
      'skills/ai-research/context7-auto-research',
      'mcps/browser_automation/playwright-mcp-server',
    ],
  },
  {
    slug: 'backend-database',
    title: 'Backend & Database Architecture',
    focus: 'Backend',
    harmonyNote: 'System design -> schema modeling -> live PostgreSQL -> API & architecture docs',
    description:
      'Aligns backend engineering and system architecture with database schema design, direct PostgreSQL MCP access, and up-to-date API/architecture documentation.',
    commandPreview: 'install-backend-database',
    componentIds: [
      'skills/development/senior-backend',
      'skills/development/senior-architect',
      'agents/database/database-architect',
      'mcps/database/postgresql-integration',
      'commands/documentation/create-architecture-documentation',
      'commands/documentation/generate-api-documentation',
    ],
  },
  {
    slug: 'ai-prompt-engineering',
    title: 'AI Engineering & Skill Authoring',
    focus: 'AI & Agents',
    harmonyNote: 'Prompt craft -> custom skill creation -> persistent memory & context hygiene',
    description:
      'For building and tuning AI workflows inside Antigravity: structured prompting, custom SKILL.md authoring, persistent memory MCP, and context management.',
    commandPreview: 'install-ai-prompt-engineering',
    componentIds: [
      'skills/development/senior-prompt-engineer',
      'agents/data-ai/ai-engineer',
      'skills/development/skill-creator',
      'mcps/integration/memory-integration',
      'agents/development-tools/context-manager',
    ],
  },
  {
    slug: 'content-seo-studio',
    title: 'Content, Copy & SEO Studio',
    focus: 'Content & Growth',
    harmonyNote: 'Research -> sharp copy -> natural human tone -> technical SEO & docs sync',
    description:
      'Turns rough product notes into clear, natural, search-ready writing without generic AI phrasing, while keeping technical docs aligned.',
    commandPreview: 'install-content-seo-studio',
    componentIds: [
      'skills/productivity/humanizer',
      'skills/business-marketing/copywriting',
      'skills/business-marketing/seo-optimizer',
      'skills/business-marketing/content-research-writer',
      'commands/documentation/update-docs',
    ],
  },
  {
    slug: 'git-devops-release',
    title: 'Git, DevOps & Release Flow',
    focus: 'DevOps',
    harmonyNote: 'Clean commits -> GitHub automation -> CI/CD -> structured changelogs',
    description:
      'Streamlines shipping from branch to release with smart commit helpers, GitHub MCP integration, DevOps infrastructure expertise, and clean changelogs.',
    commandPreview: 'install-git-devops-release',
    componentIds: [
      'agents/devops-infrastructure/devops-engineer',
      'mcps/integration/github-integration',
      'skills/development/git-commit-helper',
      'hooks/git-workflow/smart-commit',
      'commands/deployment/add-changelog',
    ],
  },
  {
    slug: 'debug-investigation',
    title: 'Debug & Deep Investigation',
    focus: 'Productivity',
    harmonyNote: 'Root-cause tracing -> structured hypotheses -> live Chrome DevTools inspection',
    description:
      'Pair systematic root-cause debugging and log forensics with structured brainstorming and live Chrome DevTools inspection to squash stubborn bugs fast.',
    commandPreview: 'install-debug-investigation',
    componentIds: [
      'skills/productivity/debugger',
      'agents/development-tools/error-detective',
      'skills/development/brainstorming',
      'mcps/devtools/chrome-devtools',
    ],
  },
];

const lookup = (catalogStats.collectionItems || {}) as Record<string, CollectionComponentRef>;

export const CURATED_COLLECTIONS: ResolvedCollection[] = CURATED_COLLECTION_DEFS.map((def) => {
  const items = def.componentIds
    .map((id) => lookup[id])
    .filter((item): item is CollectionComponentRef => Boolean(item));
  return {
    ...def,
    componentIds: items.map((i) => i.id),
    items,
  };
}).filter((c) => c.items.length > 0);

export const COLLECTION_FOCUS_AREAS = Array.from(
  new Set(CURATED_COLLECTIONS.map((c) => c.focus)),
);
