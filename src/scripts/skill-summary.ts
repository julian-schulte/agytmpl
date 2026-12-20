import type { ClientCatalogItem } from './component-utils';
import { parseFrontmatter } from './markdown-renderer';

export interface SummaryTag {
  label: string;
  tone: 'accent' | 'tool' | 'neutral';
}

export interface WQuestionAnswer {
  points?: string[];
  text?: string;
}

export interface WQuestionSummary {
  shortDescription: string;
  tags: SummaryTag[];
  what: WQuestionAnswer;
  when: WQuestionAnswer;
  how: WQuestionAnswer;
  where: { workspace: string; global: string };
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

function unescapeText(text: string): string {
  return String(text || '')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function capitalize(text: string): string {
  const s = text.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function cleanSentence(text: string): string {
  const s = unescapeText(text).replace(/^[#>*\-\s]+/, '').trim();
  if (!s) return '';
  const c = capitalize(s);
  return /[.!?]$/.test(c) ? c : c + '.';
}

/** Shortens long frontmatter/catalog descriptions to a crisp 1–2 sentence hero teaser (~175 chars max) */
export function buildShortHeroDescription(raw: string, fallbackName: string): string {
  const cleaned = unescapeText(raw)
    .replace(/^You\s+MUST\s+use\s+this\s+(?:skill\s+)?when\s+/i, 'Use when ')
    .replace(/^Use\s+this\s+(?:skill\s+)?(?:whenever|when)\s+/i, 'Use when ');

  if (!cleaned) return `Antigravity component for ${fallbackName}.`;
  if (cleaned.length <= 175) return cleanSentence(cleaned);

  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) {
    let out = sentences[0];
    if (out.length < 95 && sentences[1] && out.length + sentences[1].length + 1 <= 190) {
      out = `${out} ${sentences[1]}`;
    }
    if (out.length <= 195) return cleanSentence(out);
  }

  const cut = cleaned.slice(0, 172);
  const lastBreak = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '), cut.lastIndexOf(' '));
  const trimmed = (lastBreak > 100 ? cut.slice(0, lastBreak) : cut).replace(/[,;:\-\s]+$/, '');
  return `${trimmed}…`;
}

/** Splits comma-separated clauses outside parentheses cleanly */
function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function buildWhatPoints(primaryDesc: string, comp: ClientCatalogItem): WQuestionAnswer {
  const cleaned = unescapeText(primaryDesc);
  if (!cleaned) {
    return { text: cleanSentence(`Adds the ${comp.name} ${comp.type.replace(/s$/, '')} capability to Antigravity`) };
  }

  // Split into sentences and remove pure trigger/negation sentences for "What"
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  const capabilitySentences = sentences.filter(
    (s) => !/^(?:you\s+must\s+use\s+this|use\s+this\s+skill|activate\s+when|trigger\s+when)/i.test(s),
  );
  const source = capabilitySentences.length ? capabilitySentences : sentences;

  const points: string[] = [];
  for (const sentence of source) {
    const subClauses = splitTopLevelCommas(sentence.replace(/[.!?]+$/, ''));
    if (subClauses.length >= 3 && subClauses.every((c) => c.length >= 12)) {
      for (const clause of subClauses) {
        const cleanedClause = clause.replace(/^and\s+/i, '').trim();
        if (cleanedClause.length >= 10) {
          points.push(cleanSentence(cleanedClause));
        }
      }
    } else if (sentence.length >= 12) {
      points.push(cleanSentence(sentence));
    }
  }

  const unique = Array.from(new Set(points)).slice(0, 5);
  if (unique.length >= 2) return { points: unique };
  return { text: unique[0] || cleanSentence(cleaned) };
}

function buildWhenAnswer(primaryDesc: string, body: string, comp: ClientCatalogItem): WQuestionAnswer {
  const cleaned = unescapeText(primaryDesc);

  // Extract explicit trigger list after "when asked to ...: a, b, c" or "Use when ..."
  const colonList = cleaned.match(
    /(?:use\s+(?:this\s+\w+\s+)?when|activate\s+when)[^:.]*:\s*([^.]+)/i,
  );
  if (colonList) {
    const items = splitTopLevelCommas(colonList[1])
      .map((s) => s.replace(/^or\s+/i, '').trim())
      .filter((s) => s.length >= 3);
    if (items.length >= 2) {
      return { points: items.slice(0, 5).map((item) => cleanSentence(item)) };
    }
  }

  const whenSection = body.match(
    /^#{1,3}\s+(?:when\s+to\s+use|triggers?|use\s+cases?|activation)[^\n]*\n+([\s\S]{15,500}?)(?:\n#{1,3}\s+|$)/im,
  );
  if (whenSection) {
    const bullets = whenSection[1]
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim())
      .filter((l) => l.length > 10 && !l.startsWith('```'));
    if (bullets.length >= 2) {
      return { points: bullets.slice(0, 4).map((b) => cleanSentence(b.slice(0, 140))) };
    }
  }

  const descMatch = cleaned.match(
    /(?:use\s+(?:this\s+\w+\s+)?when|activate\s+(?:this\s+\w+\s+)?when|ideal\s+for|designed\s+for|trigger\s+when)\s+([^.]+)/i,
  );
  if (descMatch) {
    return { text: cleanSentence('Use when ' + descMatch[1]) };
  }

  const defaultWhenByType: Record<string, string> = {
    skills: `Use whenever working on ${comp.category} tasks that benefit from repeatable Antigravity instructions and checks.`,
    agents: `Delegate focused ${comp.category} work to this specialist role for isolated analysis or parallel execution.`,
    commands: `Run this workflow whenever you want a repeatable ${comp.category} procedure without retyping prompts.`,
    hooks: `Triggers automatically on Antigravity lifecycle events to enforce ${comp.category} checks.`,
    mcps: `Connects Antigravity to external ${comp.category} tools and live data sources via MCP.`,
    settings: `Apply to enforce consistent ${comp.category} permissions and runtime behavior.`,
    mods: `Enable to adjust Antigravity behavior for ${comp.category} workflows.`,
    plugins: `Install when you want a bundled ${comp.category} setup in one step.`,
  };

  return { text: defaultWhenByType[comp.type] || defaultWhenByType.skills };
}

function extractStepsOrHeadings(body: string): string[] {
  const headings: string[] = [];
  const matches = body.matchAll(/^#{2,3}\s+([^\n#]+)$/gm);
  for (const m of matches) {
    const h = unescapeText(m[1])
      .replace(/[`*_]/g, '')
      .replace(/^\d+[.)]\s*/, '')
      .trim();
    if (h && !/^(overview|introduction|table of contents|summary)$/i.test(h)) {
      headings.push(capitalize(h));
    }
    if (headings.length >= 5) break;
  }
  return headings;
}

function buildHowAnswer(comp: ClientCatalogItem, raw: string, body: string): WQuestionAnswer {
  if (comp.antigravityKind === 'SKILL.md' || comp.antigravityKind === 'AGENTS.md') {
    const headings = extractStepsOrHeadings(body);
    if (headings.length >= 2) {
      return { points: headings };
    }
    return {
      text: `Loads via ${comp.antigravityKind} using progressive disclosure so full instructions only enter context when needed.`,
    };
  }

  if (comp.antigravityKind === 'hooks.json') {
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
    if (events.length >= 2) {
      return { points: events.map((ev) => `Hooks into ${ev} lifecycle event`) };
    }
    return {
      text: events.length
        ? `Registers an automated ${events[0]} hook in hooks.json to run commands around tool calls.`
        : `Registers lifecycle commands in hooks.json around Antigravity tool calls.`,
    };
  }

  if (comp.antigravityKind === 'mcp_config.json') {
    let serverNames: string[] = [];
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.mcpServers && typeof parsed.mcpServers === 'object') {
        serverNames = Object.keys(parsed.mcpServers);
      }
    } catch {
      // ignore
    }
    if (serverNames.length >= 2) {
      return { points: serverNames.map((s) => `Configures MCP server "${s}" in mcp_config.json`) };
    }
    return {
      text: serverNames.length
        ? `Configures the "${serverNames[0]}" MCP server in mcp_config.json so Antigravity can call its tools directly.`
        : `Adds an MCP server configuration to mcp_config.json for external tool access.`,
    };
  }

  return {
    text: `Drops a ready-to-use ${comp.antigravityKind} configuration directly into Antigravity's discovery path.`,
  };
}

export function generateWQuestionsSummary(
  comp: ClientCatalogItem,
  content?: string,
): WQuestionSummary {
  const raw = content || comp.fileContent || '';
  const { meta, body } =
    comp.antigravityKind === 'SKILL.md' || comp.antigravityKind === 'AGENTS.md'
      ? parseFrontmatter(raw)
      : { meta: {} as Record<string, string>, body: raw };

  const primaryDesc = unescapeText(meta.description || comp.description || '');
  const fullText = `${comp.name} ${comp.category} ${primaryDesc} ${body.slice(0, 4000)}`;

  // Smart tags (format, category, detected tools & tech stack)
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
    if (tags.length >= 7) break;
    if (rx.test(fullText) && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      tags.push({ label, tone: 'neutral' });
    }
  }

  return {
    shortDescription: buildShortHeroDescription(primaryDesc, comp.name),
    tags,
    what: buildWhatPoints(primaryDesc, comp),
    when: buildWhenAnswer(primaryDesc, body, comp),
    how: buildHowAnswer(comp, raw, body),
    where: {
      workspace: comp.workspacePath,
      global: comp.globalPath,
    },
  };
}
