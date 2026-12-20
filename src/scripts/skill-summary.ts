import type { ClientCatalogItem } from './component-utils';
import { parseFrontmatter } from './markdown-renderer';

export interface SummaryTag {
  label: string;
  tone: 'accent' | 'tool' | 'neutral';
}

export interface WQuestionSummary {
  tags: SummaryTag[];
  what: string;
  when: string;
  how: string;
  where: string;
}

const KNOWN_TECH_TOKENS: ReadonlyArray<[RegExp, string]> = [
  [/\btypescript\b/i, 'TypeScript'],
  [/\bjavascript\b/i, 'JavaScript'],
  [/\bpython\b/i, 'Python'],
  [/\breact\b/i, 'React'],
  [/\bnext\.?js\b/i, 'Next.js'],
  [/\bastro\b/i, 'Astro'],
  [/\btailwind\b/i, 'Tailwind CSS'],
  [/\bdocker\b/i, 'Docker'],
  [/\bkubernetes\b/i, 'Kubernetes'],
  [/\bpostgres(?:ql)?\b/i, 'PostgreSQL'],
  [/\bsupabase\b/i, 'Supabase'],
  [/\bgraphql\b/i, 'GraphQL'],
  [/\bplaywright\b/i, 'Playwright'],
  [/\bpytest\b/i, 'pytest'],
  [/\bgit\b/i, 'Git'],
  [/\bsecurity|owasp|audit\b/i, 'Security'],
  [/\baccessibility|wcag|a11y\b/i, 'Accessibility'],
  [/\bchrome devtools|mcp\b/i, 'MCP'],
  [/\bapi|rest\b/i, 'API'],
];

const ANTIGRAVITY_TOOLS = [
  'read_file',
  'edit_file',
  'write_file',
  'run_command',
  'search_web',
  'invoke_subagent',
  'define_subagent',
];

function cleanSentence(text: string): string {
  const s = String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^[#>*\-\s]+/, '')
    .trim();
  if (!s) return '';
  return /[.!?]$/.test(s) ? s : s + '.';
}

function extractWhenClause(description: string, body: string): string {
  const descMatch = description.match(
    /(?:use\s+(?:this\s+\w+\s+)?when|activate\s+(?:this\s+\w+\s+)?when|ideal\s+for|designed\s+for|trigger\s+when)\s+([^.]+(?:\.[^.]+)?)/i,
  );
  if (descMatch) {
    return cleanSentence('Use when ' + descMatch[1].replace(/^(?:the\s+user|you)\s+/i, (m) => m.toLowerCase()));
  }

  const whenSection = body.match(
    /^#{1,3}\s+(?:when\s+to\s+use|triggers?|use\s+cases?|activation)[^\n]*\n+([\s\S]{15,320}?)(?:\n#{1,3}\s+|\n\n\n|$)/im,
  );
  if (whenSection) {
    const firstBulletOrPara = whenSection[1]
      .split('\n')
      .map((l) => l.replace(/^\s*[-*+\d.]+\s*/, '').trim())
      .filter((l) => l.length > 10)
      .slice(0, 2)
      .join(' ');
    if (firstBulletOrPara) return cleanSentence(firstBulletOrPara.slice(0, 220));
  }

  return '';
}

function extractHeadings(body: string): string[] {
  const headings: string[] = [];
  const matches = body.matchAll(/^#{2,3}\s+([^\n#]+)$/gm);
  for (const m of matches) {
    const h = m[1].replace(/[`*_]/g, '').trim();
    if (h && !/^(overview|introduction|table of contents)$/i.test(h)) {
      headings.push(h);
    }
    if (headings.length >= 5) break;
  }
  return headings;
}

export function generateWQuestionsSummary(
  comp: ClientCatalogItem,
  content?: string,
): WQuestionSummary {
  const raw = content || comp.fileContent || '';
  const { meta, body } = comp.antigravityKind === 'SKILL.md'
    ? parseFrontmatter(raw)
    : { meta: {} as Record<string, string>, body: raw };

  const fullText = `${comp.name} ${comp.category} ${comp.description} ${meta.description || ''} ${body.slice(0, 4000)}`;

  // 1. Collect smart tags (format, category, detected tools & tech stack)
  const tags: SummaryTag[] = [
    { label: comp.antigravityKind, tone: 'accent' },
    { label: comp.category, tone: 'neutral' },
  ];
  const seen = new Set(tags.map((t) => t.label.toLowerCase()));

  const fmTools = (meta['antigravity-tools'] || meta['allowed-tools'] || '')
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const tool of [...fmTools, ...ANTIGRAVITY_TOOLS]) {
    if (tags.length >= 7) break;
    if (fullText.includes(tool) && !seen.has(tool.toLowerCase())) {
      seen.add(tool.toLowerCase());
      tags.push({ label: tool, tone: 'tool' });
    }
  }

  for (const [rx, label] of KNOWN_TECH_TOKENS) {
    if (tags.length >= 8) break;
    if (rx.test(fullText) && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      tags.push({ label, tone: 'neutral' });
    }
  }

  // 2. WHAT does it do?
  const primaryDesc = (meta.description || comp.description || '').trim();
  const whatBase = primaryDesc
    ? cleanSentence(primaryDesc.split(/(?:Use when|Activate when|Trigger when)/i)[0].trim() || primaryDesc)
    : cleanSentence(`Adds the ${comp.name} ${comp.type.replace(/s$/, '')} capability to Antigravity`);

  // 3. WHEN to use it?
  const extractedWhen = extractWhenClause(primaryDesc, body);
  const defaultWhenByType: Record<string, string> = {
    skills: `Activate whenever you are working on ${comp.category} tasks and want repeatable instructions and guardrails inside Antigravity.`,
    agents: `Delegate focused ${comp.category} tasks to this specialist role when you want isolated analysis or parallel execution.`,
    commands: `Invoke this workflow whenever you want to run a repeatable ${comp.category} procedure without retyping the steps.`,
    hooks: `Runs automatically on matching Antigravity lifecycle events to enforce ${comp.category} checks in the background.`,
    mcps: `Connects Antigravity to external ${comp.category} tools and live data sources via Model Context Protocol.`,
    settings: `Apply to lock in consistent ${comp.category} permissions and runtime behavior across sessions.`,
    mods: `Enable to tune Antigravity's behavior and output style for ${comp.category} workflows.`,
    plugins: `Install when you want a bundled multi-component ${comp.category} setup in a single step.`,
  };
  const whenText = extractedWhen || defaultWhenByType[comp.type] || defaultWhenByType.skills;

  // 4. HOW does it work?
  let howText = '';
  if (comp.antigravityKind === 'SKILL.md') {
    const headings = extractHeadings(body);
    if (headings.length >= 2) {
      howText = `Guides Antigravity step by step through ${headings.slice(0, 4).join(' → ')} using progressive disclosure so it only loads full context when needed.`;
    } else {
      howText = `Injects structured instructions via ${comp.antigravityKind} and loads on demand through Antigravity's progressive disclosure mechanism.`;
    }
  } else if (comp.antigravityKind === 'hooks.json') {
    let events: string[] = [];
    try {
      const parsed = JSON.parse(raw);
      const firstVal = Object.values(parsed)[0];
      if (firstVal && typeof firstVal === 'object') {
        events = Object.keys(firstVal as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    howText = events.length
      ? `Registers automated lifecycle hook(s) on ${events.join(', ')} in hooks.json and executes shell commands automatically around tool calls.`
      : `Registers lifecycle commands in hooks.json so Antigravity executes automated checks around tool calls.`;
  } else if (comp.antigravityKind === 'mcp_config.json') {
    let serverNames: string[] = [];
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.mcpServers && typeof parsed.mcpServers === 'object') {
        serverNames = Object.keys(parsed.mcpServers);
      }
    } catch {
      // ignore
    }
    howText = serverNames.length
      ? `Configures the ${serverNames.join(', ')} MCP server entry inside mcp_config.json so Antigravity can call its tools directly.`
      : `Adds an MCP server definition to mcp_config.json so Antigravity can query external tools and APIs directly.`;
  } else {
    howText = `Drops a ready-to-use ${comp.antigravityKind} configuration directly into Antigravity's discovery path.`;
  }

  // 5. WHERE does it live?
  const whereText = `Workspace: ${comp.workspacePath} (project-local, highest priority) · Global: ${comp.globalPath} (available in all workspaces).`;

  return {
    tags,
    what: whatBase,
    when: whenText,
    how: howText,
    where: whereText,
  };
}
