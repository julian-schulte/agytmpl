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

export interface PreGeneratedAiSummary {
  hash?: string;
  outcome: string;
  useCases: string[];
  requirements: string[];
  workflow: string[];
}

export interface WQuestionSummary {
  shortDescription: string;
  tags: SummaryTag[];
  source: 'gemini' | 'local';
  outcome: WQuestionAnswer;
  useCases: WQuestionAnswer;
  requirements: WQuestionAnswer;
  workflow: WQuestionAnswer;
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

const RUNTIME_DETECTORS: ReadonlyArray<[RegExp, string]> = [
  [/\bpython\s*3(?:\.\d+)?\+?/i, 'Python 3 runtime'],
  [/\bnode(?:\.js)?\s*(?:v?\d+\+?)?/i, 'Node.js runtime'],
  [/\bdocker\b/i, 'Docker'],
  [/\bffmpeg\b/i, 'FFmpeg CLI'],
  [/\bplaywright\b/i, 'Playwright'],
  [/\bcurl\b/i, 'cURL / HTTP network access'],
  [/\b(?:gh|github)\s+cli\b/i, 'GitHub CLI (gh)'],
];

const META_HEADINGS = new Set([
  'overview',
  'introduction',
  'summary',
  'table of contents',
  'when to use',
  'when to use it',
  'use cases',
  'triggers',
  'activation',
  'steps',
  'workflow',
  'how it works',
  'prerequisites',
  'requirements',
  'installation',
  'setup',
  'references',
  'notes',
  'examples',
  'troubleshooting',
  'license',
]);

function unescapeText(text: string): string {
  return String(text || '')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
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

function extractBodyIntroParagraph(body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const para: string[] = [];
  let inCode = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (!trimmed) {
      if (para.length) break;
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      if (para.length) break;
      continue;
    }
    if (/^(?:[-*+]|\d+\.|>|!\[|<)/.test(trimmed)) {
      if (para.length) break;
      continue;
    }
    para.push(trimmed);
  }

  const joined = unescapeText(para.join(' '));
  return joined.length >= 40 ? joined.slice(0, 320) : '';
}

function buildOutcomeAnswer(primaryDesc: string, body: string, comp: ClientCatalogItem): WQuestionAnswer {
  const intro = extractBodyIntroParagraph(body);
  if (intro) {
    return { text: cleanSentence(intro) };
  }

  const cleaned = unescapeText(primaryDesc)
    .replace(/^(?:you\s+must\s+)?use\s+(?:this\s+\w+\s+)?(?:when|whenever)\s+/i, 'Equips Antigravity for ')
    .replace(/^activate\s+when\s+/i, 'Equips Antigravity for ');

  if (!cleaned) {
    return { text: cleanSentence(`Adds the ${comp.name} ${comp.type.replace(/s$/, '')} capability to Antigravity`) };
  }

  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  const pick = sentences.slice(0, 2).join(' ').slice(0, 280);
  return { text: cleanSentence(pick) };
}

function buildUseCasesAnswer(primaryDesc: string, body: string, comp: ClientCatalogItem): WQuestionAnswer {
  // 1. Prefer real bullet points from "## When to use" / "## Use cases" in the Markdown body
  const whenSection = body.match(
    /^#{1,3}\s+(?:when\s+to\s+use|triggers?|use\s+cases?|activation|examples?)[^\n]*\n+([\s\S]{15,900}?)(?:\n#{1,3}\s+|$)/im,
  );
  if (whenSection) {
    const bullets = whenSection[1]
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim())
      .filter((l) => l.length >= 16 && !l.startsWith('```') && !l.startsWith('|'))
      .map((l) => cleanSentence(l.slice(0, 165)));
    const unique = Array.from(new Set(bullets)).slice(0, 4);
    if (unique.length >= 2) return { points: unique };
    if (unique.length === 1) return { text: unique[0] };
  }

  // 2. Fall back to full sentences in description (never blindly split 1-word nouns!)
  const cleaned = unescapeText(primaryDesc);
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28);
  if (sentences.length >= 2) {
    return { points: sentences.slice(0, 3).map((s) => cleanSentence(s)) };
  }

  const defaultUseByType: Record<string, string> = {
    skills: `Use whenever working on ${comp.category} tasks that need repeatable Antigravity instructions and checks.`,
    agents: `Delegate focused ${comp.category} work to this specialist role for isolated analysis or parallel execution.`,
    commands: `Run this workflow whenever you want a repeatable ${comp.category} procedure without retyping prompts.`,
    hooks: `Runs automatically on Antigravity lifecycle events to enforce ${comp.category} checks.`,
    mcps: `Connects Antigravity to external ${comp.category} tools and live data sources via MCP.`,
    settings: `Apply to enforce consistent ${comp.category} permissions and runtime behavior.`,
    mods: `Enable to adjust Antigravity behavior for ${comp.category} workflows.`,
    plugins: `Install when you want a bundled ${comp.category} setup in one step.`,
  };

  return { text: defaultUseByType[comp.type] || defaultUseByType.skills };
}

function buildRequirementsAnswer(
  meta: Record<string, string>,
  raw: string,
  comp: ClientCatalogItem,
): WQuestionAnswer {
  const reqs: string[] = [];

  if (meta.compatibility && meta.compatibility.trim().length >= 8) {
    reqs.push(cleanSentence(meta.compatibility));
  }
  if (meta.requires && meta.requires.trim().length >= 4) {
    reqs.push(cleanSentence(`Requires: ${meta.requires}`));
  }

  // Detect explicit environment variables / API keys in the skill content
  const envMatches = Array.from(
    new Set(
      (raw.match(/\b[A-Z][A-Z0-9]{1,22}_(?:API_KEY|KEY|TOKEN|SECRET|URL|ENDPOINT|AUTH)\b/g) || []).filter(
        (v) => !/^YOUR_|^EXAMPLE_|^MY_/i.test(v),
      ),
    ),
  ).slice(0, 4);
  if (envMatches.length && !reqs.some((r) => envMatches.every((k) => r.includes(k)))) {
    reqs.push(`Environment variable${envMatches.length > 1 ? 's' : ''}: ${envMatches.join(', ')}.`);
  }

  // Detect runtimes / CLI tools mentioned in code blocks or instructions
  const detectedRuntimes: string[] = [];
  for (const [rx, label] of RUNTIME_DETECTORS) {
    if (rx.test(raw) && !reqs.some((r) => r.toLowerCase().includes(label.split(' ')[0].toLowerCase()))) {
      detectedRuntimes.push(label);
    }
    if (detectedRuntimes.length >= 3) break;
  }
  if (detectedRuntimes.length) {
    reqs.push(`Local tooling / runtime: ${detectedRuntimes.join(', ')}.`);
  }

  if (comp.antigravityKind === 'mcp_config.json') {
    reqs.push('Configured in Antigravity MCP settings (requires the target MCP server command or URL).');
  }

  const unique = Array.from(new Set(reqs)).slice(0, 4);
  if (unique.length >= 2) return { points: unique };
  if (unique.length === 1) return { text: unique[0] };

  return { text: 'No external API keys or extra runtimes detected — works out of the box in Antigravity.' };
}

function buildWorkflowAnswer(comp: ClientCatalogItem, raw: string, body: string): WQuestionAnswer {
  if (comp.antigravityKind === 'SKILL.md' || comp.antigravityKind === 'AGENTS.md') {
    const steps: string[] = [];
    const matches = body.matchAll(/^#{2,3}\s+([^\n#]+)$/gm);
    for (const m of matches) {
      const h = unescapeText(m[1])
        .replace(/^\d+[.)]\s*/, '')
        .trim();
      if (!h || h.length < 4 || META_HEADINGS.has(h.toLowerCase())) continue;
      steps.push(cleanSentence(h));
      if (steps.length >= 4) break;
    }
    if (steps.length >= 2) return { points: steps };

    // Fall back to numbered list items under Steps / Workflow
    const stepBlock = body.match(
      /^#{1,3}\s+(?:steps|workflow|process|how\s+it\s+works)[^\n]*\n+([\s\S]{15,900}?)(?:\n#{1,2}\s+|$)/im,
    );
    if (stepBlock) {
      const items = stepBlock[1]
        .split('\n')
        .filter((l) => /^\s*(?:\d+\.|[-*+])\s+/.test(l))
        .map((l) => cleanSentence(l.replace(/^\s*(?:\d+\.|[-*+])\s+/, '').slice(0, 155)))
        .filter((l) => l.length >= 12)
        .slice(0, 4);
      if (items.length >= 2) return { points: items };
    }

    return {
      text: `Loaded automatically via ${comp.antigravityKind} when your prompt matches the skill scope, keeping context lean until needed.`,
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
      return { points: events.map((ev) => `Hooks into the ${ev} lifecycle event automatically.`) };
    }
    return {
      text: events.length
        ? `Registers an automated ${events[0]} hook in hooks.json around Antigravity tool calls.`
        : 'Registers automated lifecycle commands in hooks.json around Antigravity tool calls.',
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
      return { points: serverNames.map((s) => `Connects the "${s}" MCP server in mcp_config.json.`) };
    }
    return {
      text: serverNames.length
        ? `Connects the "${serverNames[0]}" MCP server so Antigravity can invoke its tools directly.`
        : 'Adds an MCP server configuration to mcp_config.json for external tool access.',
    };
  }

  return {
    text: `Installs a ready-to-use ${comp.antigravityKind} configuration into Antigravity's workspace or global discovery folder.`,
  };
}

function toAnswer(arr?: string[], fallbackText?: string): WQuestionAnswer {
  const clean = Array.isArray(arr) ? arr.map((s) => s.trim()).filter(Boolean) : [];
  if (clean.length >= 2) return { points: clean };
  if (clean.length === 1) return { text: clean[0] };
  return { text: fallbackText || '' };
}

export function generateWQuestionsSummary(
  comp: ClientCatalogItem,
  content?: string,
  preGenerated?: PreGeneratedAiSummary | null,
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

  if (preGenerated && preGenerated.outcome && preGenerated.useCases?.length) {
    return {
      shortDescription: buildShortHeroDescription(primaryDesc, comp.name),
      tags,
      source: 'gemini',
      outcome: { text: preGenerated.outcome },
      useCases: toAnswer(preGenerated.useCases),
      requirements: toAnswer(
        preGenerated.requirements,
        'No external dependencies — works out of the box in Antigravity.',
      ),
      workflow: toAnswer(preGenerated.workflow),
    };
  }

  return {
    shortDescription: buildShortHeroDescription(primaryDesc, comp.name),
    tags,
    source: 'local',
    outcome: buildOutcomeAnswer(primaryDesc, body, comp),
    useCases: buildUseCasesAnswer(primaryDesc, body, comp),
    requirements: buildRequirementsAnswer(meta, raw, comp),
    workflow: buildWorkflowAnswer(comp, raw, body),
  };
}
