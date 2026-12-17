export type ComponentType =
  | 'skills'
  | 'agents'
  | 'commands'
  | 'settings'
  | 'hooks'
  | 'mcps'
  | 'mods'
  | 'plugins';

export interface CatalogComponent {
  id: string;
  slug: string;
  name: string;
  type: ComponentType;
  category: string;
  description: string;
  downloads: number;
  weeklyInstalls?: number;
  growth?: string;
  addedDate?: string;
  author?: string;
  repoPath?: string;
  rawUrl?: string;
  githubUrl?: string;
  antigravityKind: 'SKILL.md' | 'AGENTS.md' | 'hooks.json' | 'mcp_config.json' | 'config.json' | 'plugin.json';
  workspacePath: string;
  globalPath: string;
  fileContent: string;
  steps?: string[];
  verifyHint?: string;
}

export function formatDownloads(n: number): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function buildSkillMarkdown(opts: {
  slug: string;
  title: string;
  description: string;
  category: string;
  roleIntro: string;
  steps: string[];
  checks: string[];
  extraTools?: string[];
}): string {
  const tools = opts.extraTools?.length
    ? opts.extraTools.join(', ')
    : 'read_file, edit_file, write_file, run_command';
  return [
    '---',
    `name: ${opts.slug}`,
    'description: >-',
    `  ${opts.description}`,
    '---',
    '',
    `# ${opts.title}`,
    '',
    opts.roleIntro,
    '',
    '## Antigravity Tooling',
    '',
    `- Native tools: \`${tools}\``,
    `- Category: \`${opts.category}\``,
    '- Progressive disclosure: keep workspace edits minimal, verify outputs before finishing.',
    '',
    '## Procedure',
    '',
    ...opts.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Verification',
    '',
    ...opts.checks.map((c) => `- [ ] ${c}`),
    '',
  ].join('\n');
}

export function buildAgentSkillMarkdown(opts: {
  slug: string;
  title: string;
  description: string;
  category: string;
  focus: string[];
  checklist: string[];
}): string {
  return [
    '---',
    `name: ${opts.slug}`,
    'description: >-',
    `  ${opts.description} Activate this Antigravity specialist skill or delegate via invoke_subagent.`,
    '---',
    '',
    `# ${opts.title} (Antigravity Specialist)`,
    '',
    'You operate as a focused specialist inside Antigravity. Read existing files with `read_file` before changing code, make minimal localized edits with `edit_file`, and validate with `run_command`.',
    '',
    '## Core Responsibilities',
    '',
    ...opts.focus.map((f) => `- ${f}`),
    '',
    '## Subagent & Delegation Pattern',
    '',
    '- When running in parallel or isolating heavy exploration, use `define_subagent` / `invoke_subagent` with a concise prompt and clear deliverable.',
    '- Return concrete file paths, diffs, and verification command results.',
    '',
    '## Quality Gate',
    '',
    ...opts.checklist.map((c) => `- [ ] ${c}`),
    '',
  ].join('\n');
}

export function buildCommandSkillMarkdown(opts: {
  slug: string;
  title: string;
  description: string;
  category: string;
  triggerHint: string;
  steps: string[];
}): string {
  return [
    '---',
    `name: ${opts.slug}`,
    'description: >-',
    `  Antigravity workflow command: ${opts.description} Use when the user asks for "${opts.triggerHint}" or mentions /${opts.slug}.`,
    '---',
    '',
    `# /${opts.slug} — ${opts.title}`,
    '',
    `> Trigger in Antigravity by asking for **${opts.triggerHint}** or referencing \`${opts.slug}\`.`,
    '',
    '## Workflow Steps',
    '',
    ...opts.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Output Format',
    '',
    '- Summarize modified files and verification status concisely.',
    '- Never leave broken builds or uncommitted secrets behind.',
    '',
  ].join('\n');
}

export function buildHookJson(
  hookName: string,
  event: 'PreToolUse' | 'PostToolUse' | 'SessionStart' | 'PreInvocation' | 'Stop',
  matcher: string | null,
  command: string,
  timeout = 15
): string {
  const payload =
    event === 'PreToolUse' || event === 'PostToolUse'
      ? {
          [hookName]: {
            [event]: [
              {
                matcher: matcher ?? 'run_command',
                hooks: [
                  {
                    type: 'command',
                    command,
                    timeout,
                  },
                ],
              },
            ],
          },
        }
      : {
          [hookName]: {
            [event]: [
              {
                type: 'command',
                command,
                timeout,
              },
            ],
          },
        };
  return JSON.stringify(payload, null, 2);
}

export function buildMcpJson(
  serverKey: string,
  config:
    | { command: string; args: string[]; env?: Record<string, string> }
    | { url: string }
): string {
  return JSON.stringify(
    {
      mcpServers: {
        [serverKey]: config,
      },
    },
    null,
    2
  );
}

export function buildPluginJson(
  slug: string,
  name: string,
  description: string,
  bundles: string[]
): string {
  return JSON.stringify(
    {
      name: slug,
      displayName: name,
      description,
      antigravity: {
        discoveryRoot: `.agents/plugins/${slug}`,
        includes: bundles,
      },
    },
    null,
    2
  );
}

export function generatePowerShellInstall(comp: CatalogComponent, scope: 'workspace' | 'global'): string {
  const target = scope === 'workspace' ? comp.workspacePath : comp.globalPath;
  const normalizedTarget = target.replace(/^~\//, '$HOME/').replace(/\//g, '\\');
  const safeContent = comp.fileContent.replace(/'@/g, "' @");
  return [
    `$target = "${normalizedTarget}"`,
    `$dir = Split-Path -Parent $target`,
    `New-Item -ItemType Directory -Force -Path $dir | Out-Null`,
    `@'`,
    safeContent,
    `'@ | Set-Content -Path $target -Encoding UTF8`,
    `Write-Host "Installed ${comp.slug} for Antigravity -> $target" -ForegroundColor Green`,
  ].join('\n');
}

export function generateBashInstall(comp: CatalogComponent, scope: 'workspace' | 'global'): string {
  const target = scope === 'workspace' ? comp.workspacePath : comp.globalPath;
  const expanded = target.replace(/^~\//, '$HOME/');
  return [
    `mkdir -p "$(dirname "${expanded}")"`,
    `cat << 'ANTIGRAVITY_EOF' > "${expanded}"`,
    comp.fileContent,
    `ANTIGRAVITY_EOF`,
    `echo "Installed ${comp.slug} for Antigravity -> ${expanded}"`,
  ].join('\n');
}
