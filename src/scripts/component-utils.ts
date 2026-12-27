export interface SupportingFile {
  filename: string;
  relPath: string;
  content: string;
  executable?: boolean;
}

export interface SecurityFinding {
  id: string;
  category: string;
  pattern: string;
  severity: string;
  finding: string;
}

export interface ComponentSecurityInfo {
  status: 'clean' | 'low';
  score: number;
  severity?: string;
  recommendation?: string;
  issueCount: number;
  scannedAt?: string;
  version?: string;
  issues?: SecurityFinding[];
}

export interface ClientCatalogItem {
  id: string;
  slug: string;
  name: string;
  type: string;
  category: string;
  description: string;
  author?: string;
  license?: string;
  downloads?: number;
  security?: ComponentSecurityInfo;
  antigravityKind: string;
  workspacePath: string;
  globalPath: string;
  rawUrl?: string;
  githubUrl?: string;
  fileContent?: string;
  supportingFiles?: SupportingFile[];
}

export type InstallScope = 'workspace' | 'global';
export type ShellKind = 'macos' | 'powershell' | 'bash' | 'npx';

export const ALLOWED_TYPES = new Set([
  'skills',
  'agents',
  'commands',
  'settings',
  'hooks',
  'mcps',
  'mods',
  'plugins',
]);

export const DEFAULT_REPO_URL = 'https://github.com/julian-schulte/antigravity-templates';

export function detectDefaultShell(): 'macos' | 'powershell' | 'bash' {
  if (typeof navigator === 'undefined') return 'bash';
  const navWithUAD = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = navWithUAD.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  if (/mac|iphone|ipad|ipod/i.test(platform)) return 'macos';
  if (/win/i.test(platform)) return 'powershell';
  return 'bash';
}

export function getShellLabel(shell: ShellKind): string {
  switch (shell) {
    case 'macos':
      return 'macOS (Zsh)';
    case 'powershell':
      return 'Windows (PowerShell)';
    case 'bash':
      return 'Linux (Bash)';
    case 'npx':
      return 'npx';
  }
}

export function getShellFileExt(shell: ShellKind): string {
  switch (shell) {
    case 'powershell':
      return 'ps1';
    case 'macos':
      return 'zsh';
    case 'bash':
      return 'sh';
    case 'npx':
      return 'txt';
  }
}

export function getComponentUrl(type: string, slug: string, basePrefix = ''): string {
  const cleanBase = basePrefix.replace(/\/+$/, '');
  const cleanType = encodeURIComponent(type);
  const cleanSlug = encodeURIComponent(slug);
  // In subpath preview (e.g. /agytmpl-preview without Apache rewrite), route via /component/?id=...
  if (cleanBase) {
    return `${cleanBase}/component/?id=${cleanType}/${cleanSlug}`;
  }
  return `/${cleanType}/${cleanSlug}`;
}

export function getCanonicalShareUrl(type: string, slug: string, basePrefix = ''): string {
  const cleanType = encodeURIComponent(type);
  const cleanSlug = encodeURIComponent(slug);
  const cleanBase = basePrefix.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location.hostname.toLowerCase() === 'staging.ryzone.de') {
    return `${window.location.origin}${cleanBase}/${cleanType}/${cleanSlug}`;
  }
  if (typeof window === 'undefined' || cleanBase) {
    return `https://agytmpl.ryzone.de/${cleanType}/${cleanSlug}`;
  }
  return `${window.location.origin}/${cleanType}/${cleanSlug}`;
}

const ALLOWED_RAW_REPO_PREFIXES = [
  '/julian-schulte/antigravity-templates/',
  '/julian-schulte/MiraLite-Plugins/',
];

export function isAllowedRawUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'raw.githubusercontent.com' &&
      ALLOWED_RAW_REPO_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))
    );
  } catch {
    return false;
  }
}

export function deriveDashboardCacheFallbackUrl(rawUrl?: string): string | null {
  if (!isAllowedRawUrl(rawUrl)) return null;
  const m = rawUrl.match(
    /^(https:\/\/raw\.githubusercontent\.com\/julian-schulte\/antigravity-templates\/[^/]+)\/cli-tool\/components\/([^/]+)\/(.+)$/,
  );
  if (!m) return null;
  const [, prefix, type, rest] = m;
  const cleanRest = rest
    .replace(/\/(?:SKILL|README)\.md$/i, '')
    .replace(/\/source\.json$/i, '')
    .replace(/\.(?:md|json)$/i, '');
  if (!cleanRest) return null;
  const candidate = `${prefix}/dashboard/public/component-content/${type}/${cleanRest}.json`;
  return isAllowedRawUrl(candidate) ? candidate : null;
}

export function extractRawPayload(rawUrl: string, rawText: string): string {
  if (!rawText) return '';
  if (rawUrl.includes('/dashboard/public/component-content/')) {
    try {
      const parsed = JSON.parse(rawText) as { content?: unknown };
      if (parsed && typeof parsed.content === 'string' && parsed.content.trim()) {
        return parsed.content;
      }
    } catch {
      // fall back to raw text
    }
  }
  return rawText;
}

async function fetchHookSupportingFiles(
  comp: ClientCatalogItem,
  rawText: string,
  baseRawUrl: string,
): Promise<SupportingFile[]> {
  if (comp.antigravityKind !== 'hooks.json' || !isAllowedRawUrl(baseRawUrl)) return [];
  const baseDir = baseRawUrl.replace(/\/[^/]+$/, '');
  const specs = new Map<string, { source: string; relPath: string; executable?: boolean }>();

  try {
    const parsed = JSON.parse(rawText) as {
      supportingFiles?: Array<{ source?: string; destination?: string; executable?: boolean }>;
    };
    if (Array.isArray(parsed.supportingFiles)) {
      for (const sf of parsed.supportingFiles) {
        const src = String(sf.source || '').trim();
        if (!src || !/^[A-Za-z0-9._-]+$/.test(src)) continue;
        const dest = String(sf.destination || `hooks/${src}`)
          .replace(/^\.(?:claude|agents)\//, '')
          .replace(/^\/+/, '');
        specs.set(src, { source: src, relPath: dest || `hooks/${src}`, executable: Boolean(sf.executable) });
      }
    }
  } catch {
    // ignore JSON parse issues
  }

  // Also detect companion scripts referenced directly in hook commands (e.g. .claude/hooks/secret-scanner.py)
  const cmdRefs = rawText.matchAll(/(?:\.(?:claude|agents)\/hooks\/|\bhooks\/)([A-Za-z0-9._-]+\.(?:py|sh|mjs|js))/g);
  for (const m of cmdRefs) {
    const src = m[1];
    if (src && !specs.has(src)) {
      specs.set(src, {
        source: src,
        relPath: `hooks/${src}`,
        executable: src.endsWith('.sh') || src.endsWith('.py'),
      });
    }
  }

  if (!specs.size) return [];

  const fetched: SupportingFile[] = [];
  await Promise.all(
    Array.from(specs.values()).map(async (spec) => {
      const candidateUrl = `${baseDir}/${spec.source}`;
      if (!isAllowedRawUrl(candidateUrl)) return;
      try {
        const res = await fetch(candidateUrl);
        if (!res.ok) return;
        const text = await res.text();
        if (!text || !text.trim()) return;
        const cleaned = text
          .replace(/\.claude\//g, '.agents/')
          .replace(/\$CLAUDE_TOOL_FILE_PATH\b/g, '$ANTIGRAVITY_FILE_PATH')
          .replace(/\$CLAUDE_PROJECT_DIR\b/g, '$ANTIGRAVITY_WORKSPACE_DIR')
          .replace(/\bCLAUDE_TOOL_FILE_PATH\b/g, 'ANTIGRAVITY_FILE_PATH')
          .replace(/\bCLAUDE_PROJECT_DIR\b/g, 'ANTIGRAVITY_WORKSPACE_DIR');
        fetched.push({
          filename: spec.source,
          relPath: spec.relPath,
          content: cleaned,
          executable: spec.executable,
        });
      } catch {
        // companion file unavailable
      }
    }),
  );
  return fetched;
}

export async function fetchComponentRawContent(
  comp: ClientCatalogItem,
): Promise<{ content: string | null; usedFallback: boolean }> {
  const candidates: string[] = [];
  if (isAllowedRawUrl(comp.rawUrl)) candidates.push(comp.rawUrl);
  const fallbackUrl = deriveDashboardCacheFallbackUrl(comp.rawUrl);
  if (fallbackUrl && !candidates.includes(fallbackUrl)) candidates.push(fallbackUrl);

  for (let i = 0; i < candidates.length; i++) {
    const url = candidates[i];
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const text = extractRawPayload(url, await res.text());
      if (text && text.trim()) {
        if (comp.antigravityKind === 'hooks.json' && !comp.supportingFiles) {
          comp.supportingFiles = await fetchHookSupportingFiles(comp, text, comp.rawUrl || url);
        }
        return {
          content: convertToAntigravity(comp, text),
          usedFallback: i > 0,
        };
      }
    } catch {
      // try next candidate
    }
  }
  return { content: null, usedFallback: false };
}

export function sanitizeGithubUrl(url?: string): string {
  if (!url) return DEFAULT_REPO_URL;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
      return parsed.href;
    }
  } catch {
    // ignore
  }
  return DEFAULT_REPO_URL;
}

export function sanitizeShellPath(p: string): string {
  const cleaned = String(p || '')
    .replace(/[^A-Za-z0-9._/~-]/g, '-')
    .replace(/\/{2,}/g, '/');
  const parts = cleaned.split('/').filter((seg) => seg !== '..');
  return parts.join('/') || '.agents/skills/component/SKILL.md';
}

export function sanitizeSlug(slug: string): string {
  return String(slug || 'component').replace(/[^A-Za-z0-9._-]/g, '-') || 'component';
}

export function sanitizeBrandText(text: string): string {
  return String(text || '')
    .replace(/Claude\s+Code\s+Templates/gi, 'AGY TEMPLATES')
    .replace(/claude-code-templates/gi, 'antigravity-templates')
    .replace(/Claude\s+Code/gi, 'Antigravity')
    .replace(/claude-code/gi, 'antigravity')
    .replace(/Claude\s+Opus/gi, 'Gemini Ultra')
    .replace(/Claude\s+Sonnet/gi, 'Gemini Pro')
    .replace(/Claude\s+Haiku/gi, 'Gemini Flash')
    .replace(/\bCLAUDE\.md\b/g, 'GEMINI.md')
    .replace(/\bCLAUDE_CODE_/g, 'ANTIGRAVITY_')
    .replace(/\bCLAUDE_TOOL_FILE_PATH\b/g, 'ANTIGRAVITY_FILE_PATH')
    .replace(/\bCLAUDE_PROJECT_DIR\b/g, 'ANTIGRAVITY_WORKSPACE_DIR')
    .replace(/\bCLAUDE_/g, 'ANTIGRAVITY_')
    .replace(/~\/\.claude\//g, '~/.gemini/config/')
    .replace(/\.claude\/skills\//g, '.agents/skills/')
    .replace(/\.claude\/commands\//g, '.agents/skills/')
    .replace(/\.claude\/agents\//g, '.agents/skills/')
    .replace(/\.claude\//g, '.agents/')
    .replace(/\bAnthropic\b/gi, 'Google Gemini')
    .replace(/\bClaude\b/gi, 'Gemini')
    .replace(/\bclaude\b/gi, 'gemini');
}

function sanitizeHookMatcher(rawMatcher?: string): string {
  const mapped = String(rawMatcher || '*')
    .replace(/\bMultiEdit\b/g, 'edit_file')
    .replace(/\bNotebookEdit\b/g, 'edit_file')
    .replace(/\bBash\b/g, 'run_command')
    .replace(/\bEdit\b/g, 'edit_file')
    .replace(/\bWrite\b/g, 'write_file')
    .replace(/\bRead\b/g, 'read_file')
    .replace(/\bWebFetch\b/g, 'search_web')
    .replace(/\bWebSearch\b/g, 'search_web')
    .replace(/\bTodoWrite\b/g, 'update_steps')
    .replace(/\bAskUserQuestion\b/g, 'ask_question')
    .replace(/\bGrep\b/g, 'grep')
    .replace(/\bGlob\b/g, 'glob');
  if (!mapped.includes('|')) return mapped;
  return Array.from(new Set(mapped.split('|').map((s) => s.trim()).filter(Boolean))).join('|');
}

function sanitizeHookCommand(rawCmd?: string): string {
  return String(rawCmd || '')
    .replace(/"\$CLAUDE_PROJECT_DIR"\/\.(?:claude|agents)\/hooks\//g, './hooks/')
    .replace(/\$CLAUDE_PROJECT_DIR\/\.(?:claude|agents)\/hooks\//g, './hooks/')
    .replace(/\.(?:claude|agents)\/hooks\//g, './hooks/')
    .replace(/\.claude\//g, '.agents/')
    .replace(/\$CLAUDE_TOOL_FILE_PATH\b/g, '$ANTIGRAVITY_FILE_PATH')
    .replace(/\$CLAUDE_PROJECT_DIR\b/g, '$ANTIGRAVITY_WORKSPACE_DIR')
    .replace(/\bCLAUDE_TOOL_FILE_PATH\b/g, 'ANTIGRAVITY_FILE_PATH')
    .replace(/\bCLAUDE_PROJECT_DIR\b/g, 'ANTIGRAVITY_WORKSPACE_DIR')
    .replace(/\bCLAUDE_CODE_/g, 'ANTIGRAVITY_')
    .replace(/\bCLAUDE_/g, 'ANTIGRAVITY_');
}

function mapAntigravityToolList(tools: string): string {
  return tools
    .replace(/\bMultiEdit\b/g, 'edit_file')
    .replace(/\bNotebookEdit\b/g, 'edit_file')
    .replace(/\bRead\b/g, 'read_file')
    .replace(/\bWrite\b/g, 'write_file')
    .replace(/\bEdit\b/g, 'edit_file')
    .replace(/\bBash\b/g, 'run_command')
    .replace(/\bWebFetch\b/g, 'search_web')
    .replace(/\bWebSearch\b/g, 'search_web')
    .replace(/\bTodoWrite\b/g, 'update_steps')
    .replace(/\bAskUserQuestion\b/g, 'ask_question')
    .replace(/\bGrep\b/g, 'grep')
    .replace(/\bGlob\b/g, 'glob');
}

function deepMergeJsonObjects(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [key, val] of Object.entries(source)) {
    const existing = out[key];
    if (Array.isArray(existing) && Array.isArray(val)) {
      const seen = new Set(existing.map((x) => JSON.stringify(x)));
      const merged = [...existing];
      for (const item of val) {
        const sig = JSON.stringify(item);
        if (!seen.has(sig)) {
          seen.add(sig);
          merged.push(item);
        }
      }
      out[key] = merged;
    } else if (
      existing &&
      val &&
      typeof existing === 'object' &&
      typeof val === 'object' &&
      !Array.isArray(existing) &&
      !Array.isArray(val)
    ) {
      out[key] = deepMergeJsonObjects(
        existing as Record<string, unknown>,
        val as Record<string, unknown>,
      );
    } else {
      out[key] = val;
    }
  }
  return out;
}

function isValidJsonObject(text: string): boolean {
  const t = text.trim();
  if (!t.startsWith('{')) return false;
  try {
    const p = JSON.parse(t);
    return Boolean(p && typeof p === 'object' && !Array.isArray(p));
  } catch {
    return false;
  }
}

function buildPluginManifestJson(comp: ClientCatalogItem): string {
  return JSON.stringify(
    {
      name: sanitizeSlug(comp.slug),
      version: '1.0.0',
      description: sanitizeBrandText(comp.description || comp.name),
      repository: sanitizeGithubUrl(comp.githubUrl),
    },
    null,
    2,
  );
}

export function convertToAntigravity(comp: ClientCatalogItem, rawText: string): string {
  if (!rawText || !rawText.trim()) return comp.fileContent || '';
  const kind = comp.antigravityKind;

  if (kind === 'SKILL.md') {
    const body = sanitizeBrandText(rawText)
      .replace(
        /^(?:allowed-tools|tools):\s*([^\n]+)/gim,
        (_, tools: string) => 'antigravity-tools: ' + mapAntigravityToolList(tools),
      )
      .replace(/\bTodoWrite\b/g, 'update_steps')
      .replace(/\bMultiEdit\b/g, 'edit_file')
      .replace(/\bWebSearch\b/g, 'search_web')
      .replace(/\bAskUserQuestion\b/g, 'ask_question')
      .replace(/\bNotebookEdit\b/g, 'edit_file');

    if (/^---\r?\n/.test(body)) {
      const fmMatch = body.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (fmMatch) {
        let fm = fmMatch[1];
        if (!/^name\s*:/m.test(fm)) fm = 'name: ' + comp.slug + '\n' + fm;
        if (!/^description\s*:/m.test(fm)) {
          fm = fm + '\ndescription: "' + (comp.description || comp.name).replace(/"/g, '\\"') + '"';
        }
        return '---\n' + fm + '\n---' + body.slice(fmMatch[0].length);
      }
    }
    return (
      '---\nname: ' +
      comp.slug +
      '\ndescription: >-\n  ' +
      (comp.description || comp.name) +
      '\n---\n\n' +
      body
    );
  }

  if (kind === 'hooks.json') {
    try {
      const parsedHook = JSON.parse(rawText);
      const rawHooks = parsedHook.hooks || parsedHook;
      const converted: Record<string, unknown> = {};
      const eventMap: Record<string, string> = {
        PreToolUse: 'PreToolUse',
        PostToolUse: 'PostToolUse',
        PostToolUseFailure: 'PostToolUse',
        PreSkillShellCommand: 'PreToolUse',
        SessionStart: 'SessionStart',
        UserPromptSubmit: 'PreInvocation',
        Notification: 'PostInvocation',
        Stop: 'Stop',
        SubagentStop: 'Stop',
        SessionEnd: 'Stop',
      };
      const outEvents: Record<string, unknown[]> = {};
      for (const evKey of Object.keys(rawHooks)) {
        const targetEv = eventMap[evKey];
        if (!targetEv) continue;
        const entries = Array.isArray(rawHooks[evKey]) ? rawHooks[evKey] : [];
        if (targetEv === 'PreToolUse' || targetEv === 'PostToolUse') {
          const grouped = entries
            .map(
              (g: { matcher?: string; hooks?: Array<{ type?: string; command?: string; timeout?: number }> }) => {
                const matcher = sanitizeHookMatcher(g.matcher);
                const list = (Array.isArray(g.hooks) ? g.hooks : []).filter(
                  (h) => h && (!h.type || h.type === 'command') && typeof h.command === 'string' && h.command.trim(),
                );
                if (!list.length) return null;
                return {
                  matcher,
                  hooks: list.map((h) => ({
                    type: 'command',
                    command: sanitizeHookCommand(h.command),
                    timeout: h.timeout || 15,
                  })),
                };
              },
            )
            .filter(Boolean);
          if (grouped.length) {
            outEvents[targetEv] = [...(outEvents[targetEv] || []), ...grouped];
          }
        } else {
          const flat: Array<{ type: string; command: string; timeout: number }> = [];
          for (const g of entries) {
            const list = Array.isArray(g.hooks) ? g.hooks : [g];
            for (const h of list) {
              if (h && (!h.type || h.type === 'command') && typeof h.command === 'string' && h.command.trim()) {
                flat.push({
                  type: 'command',
                  command: sanitizeHookCommand(h.command),
                  timeout: h.timeout || 15,
                });
              }
            }
          }
          if (flat.length) {
            outEvents[targetEv] = [...(outEvents[targetEv] || []), ...flat];
          }
        }
      }
      converted[comp.slug] = Object.keys(outEvents).length
        ? outEvents
        : {
            SessionStart: [
              {
                type: 'command',
                command: 'echo "Antigravity hook ' + comp.slug + ' active"',
                timeout: 10,
              },
            ],
          };
      return JSON.stringify(converted, null, 2);
    } catch {
      return rawText;
    }
  }

  if (kind === 'config.json') {
    try {
      const sanitizedRaw = sanitizeBrandText(rawText);
      const parsed = JSON.parse(sanitizedRaw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const cleanJson = JSON.stringify(parsed, null, 2)
          .replace(/"Bash\(/g, '"run_command(')
          .replace(/"Edit\(/g, '"edit_file(')
          .replace(/"MultiEdit\(/g, '"edit_file(')
          .replace(/"Write\(/g, '"write_file(')
          .replace(/"Read\(/g, '"read_file(')
          .replace(/"WebFetch\(/g, '"search_web(')
          .replace(/"WebSearch\(/g, '"search_web(');
        return cleanJson;
      }
    } catch {
      // fall through
    }
    return sanitizeBrandText(rawText);
  }

  if (kind === 'mcp_config.json') {
    try {
      const parsedMcp = JSON.parse(rawText);
      const servers = parsedMcp.mcpServers || parsedMcp;
      const cleanServers: Record<string, unknown> = {};
      for (const k of Object.keys(servers)) {
        const srv = servers[k];
        if (!srv || typeof srv !== 'object') continue;
        if (srv.url || srv.serverUrl) {
          cleanServers[k] = { url: srv.url || srv.serverUrl };
        } else if (srv.command) {
          const obj: Record<string, unknown> = { command: srv.command };
          if (Array.isArray(srv.args)) obj.args = srv.args;
          if (srv.env && typeof srv.env === 'object') obj.env = srv.env;
          cleanServers[k] = obj;
        }
      }
      if (Object.keys(cleanServers).length) {
        return JSON.stringify({ mcpServers: cleanServers }, null, 2);
      }
    } catch {
      // ignore
    }
    return rawText;
  }

  return sanitizeBrandText(rawText);
}

export function ensureFallbackContent(comp: ClientCatalogItem): string {
  if (comp.fileContent) return comp.fileContent;
  if (comp.antigravityKind === 'SKILL.md') {
    return (
      '---\nname: ' +
      comp.slug +
      '\ndescription: >-\n  ' +
      (comp.description || comp.name) +
      '\n---\n\n# ' +
      comp.name +
      '\n\n' +
      (comp.description || '') +
      '\n'
    );
  }
  return JSON.stringify(
    { name: comp.slug, description: comp.description, source: comp.githubUrl },
    null,
    2,
  );
}

export function resolveUniqueTargetPath(
  comp: ClientCatalogItem,
  scope: InstallScope,
  usedTargets: Set<string>,
): string {
  const base = scope === 'workspace' ? comp.workspacePath : comp.globalPath;
  if (!usedTargets.has(base)) {
    usedTargets.add(base);
    return base;
  }
  const suffix = comp.type.replace(/s$/, '');
  let candidate = base.endsWith('/SKILL.md')
    ? base.replace(/\/SKILL\.md$/, `-${suffix}/SKILL.md`)
    : base.replace(/(\.[^./]+)$/, `-${suffix}$1`);
  let counter = 2;
  while (usedTargets.has(candidate)) {
    candidate = base.endsWith('/SKILL.md')
      ? base.replace(/\/SKILL\.md$/, `-${suffix}-${counter}/SKILL.md`)
      : base.replace(/(\.[^./]+)$/, `-${suffix}-${counter}$1`);
    counter++;
  }
  usedTargets.add(candidate);
  return candidate;
}

export function buildNpxCommand(items: ClientCatalogItem[], scope: InstallScope): string {
  const specs = items.map((c) => `${sanitizeSlug(c.type)}/${sanitizeSlug(c.slug)}`).join(' ');
  const scopeFlag = scope === 'global' ? ' --global' : '';
  return `npx agytmpl add ${specs}${scopeFlag}`;
}

export function buildOpenInAntigravityUrl(comp: ClientCatalogItem, scope: InstallScope): string {
  const target = sanitizeShellPath(scope === 'workspace' ? comp.workspacePath : comp.globalPath);
  const shareUrl = `https://agytmpl.ryzone.de/${encodeURIComponent(comp.type)}/${encodeURIComponent(comp.slug)}`;
  const kindLabel = comp.type.replace(/s$/, '');
  const promptLines = [
    `Install the "${comp.name}" ${kindLabel} from AGY TEMPLATES (${shareUrl}).`,
    `Target path (${scope}): ${target}`,
    isAllowedRawUrl(comp.rawUrl) ? `Source: ${comp.rawUrl}` : '',
    'Fetch and inspect the component first, summarize what will be installed, and wait for my confirmation before writing files.',
  ].filter(Boolean);
  return `antigravity://open?prompt=${encodeURIComponent(promptLines.join('\n'))}`;
}

function renderFileWriteBlock(
  rawTarget: string,
  content: string,
  label: string,
  shell: Exclude<ShellKind, 'npx'>,
  executable = false,
): string {
  const target = sanitizeShellPath(rawTarget);
  const safeLabel = sanitizeSlug(label);

  if (shell === 'powershell') {
    const psTarget = target.replace(/^~\//, '$HOME/').replace(/\//g, '\\');
    const safe = content.replace(/(^|\r?\n)'@/g, "$1 '@").replace(/'@/g, "' @");
    return [
      '$target = "' + psTarget + '"',
      '$dir = Split-Path -Parent $target',
      'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
      "@'",
      safe,
      "'@ | Set-Content -Path $target -Encoding UTF8",
      'Write-Host "Installed ' + safeLabel + ' for Antigravity -> $target" -ForegroundColor Green',
    ].join('\n');
  }

  const shTarget = target.replace(/^~\//, '$HOME/');
  let eof = 'ANTIGRAVITY_EOF';
  let eofIdx = 2;
  while (content.includes(eof)) {
    eof = 'ANTIGRAVITY_EOF_' + eofIdx++;
  }
  const chmodLine = executable ? 'chmod +x "$target"' : '';

  if (shell === 'macos') {
    return [
      `target="${shTarget}"`,
      'mkdir -p "${target:h}"',
      `cat << '${eof}' > "$target"`,
      content,
      eof,
      ...(chmodLine ? [chmodLine] : []),
      `print -P "%F{green}✓ Installed ${safeLabel} for Antigravity -> $target%f"`,
    ].join('\n');
  }

  return [
    `target="${shTarget}"`,
    'mkdir -p "$(dirname "$target")"',
    `cat << '${eof}' > "$target"`,
    content,
    eof,
    ...(chmodLine ? [chmodLine] : []),
    `echo "Installed ${safeLabel} for Antigravity -> $target"`,
  ].join('\n');
}

function resolveSupportingTargetPath(relPath: string, scope: InstallScope): string {
  const root = scope === 'workspace' ? '.agents' : '~/.gemini/config';
  const cleanRel = relPath.replace(/^\/+/, '').replace(/^\.(?:claude|agents)\//, '');
  return sanitizeShellPath(`${root}/${cleanRel}`);
}

export function buildSingleInstall(
  comp: ClientCatalogItem,
  scope: InstallScope,
  shell: ShellKind,
  targetOverride?: string,
): string {
  if (shell === 'npx') {
    return buildNpxCommand([comp], scope);
  }

  const target = sanitizeShellPath(
    targetOverride || (scope === 'workspace' ? comp.workspacePath : comp.globalPath),
  );
  const content = ensureFallbackContent(comp);
  const blocks: string[] = [];

  if (shell === 'macos') {
    blocks.push('# macOS (Zsh)');
  }

  for (const sf of comp.supportingFiles || []) {
    const sfTarget = resolveSupportingTargetPath(sf.relPath, scope);
    blocks.push(renderFileWriteBlock(sfTarget, sf.content, sf.filename, shell, sf.executable));
  }

  // Mods & Marketplace plugins whose upstream payload is Markdown need a valid plugin.json + README.md
  if (comp.antigravityKind === 'plugin.json' && target.endsWith('/plugin.json') && !isValidJsonObject(content)) {
    const readmeTarget = target.replace(/\/plugin\.json$/, '/README.md');
    blocks.push(renderFileWriteBlock(target, buildPluginManifestJson(comp), `${comp.slug}-manifest`, shell));
    blocks.push(renderFileWriteBlock(readmeTarget, content, `${comp.slug}-docs`, shell));
    return blocks.join('\n\n');
  }

  blocks.push(renderFileWriteBlock(target, content, comp.slug, shell));
  return blocks.join('\n\n');
}

export function buildStackInstallFromItems(
  items: ClientCatalogItem[],
  scope: InstallScope,
  shell: ShellKind,
): string {
  if (!items.length) return '';
  if (shell === 'npx') {
    return buildNpxCommand(items, scope);
  }

  const header =
    shell === 'powershell'
      ? '# Antigravity Stack Installer (' +
        items.length +
        ' components, scope: ' +
        scope +
        ')\n$ErrorActionPreference = "Stop"\n'
      : shell === 'macos'
        ? '#!/bin/zsh\nset -euo pipefail\n# Antigravity Stack Installer for macOS (' +
          items.length +
          ' components, scope: ' +
          scope +
          ')\n'
        : '#!/usr/bin/env bash\nset -euo pipefail\n# Antigravity Stack Installer (' +
          items.length +
          ' components, scope: ' +
          scope +
          ')\n';

  const usedTargets = new Set<string>();
  const writtenSupporting = new Set<string>();
  const mergedHooksByPath = new Map<string, Record<string, unknown>>();
  const mergedMcpsByPath = new Map<string, Record<string, unknown>>();
  const mergedConfigsByPath = new Map<string, Record<string, unknown>>();
  const blocks: string[] = [];

  for (const c of items) {
    const rawTarget = sanitizeShellPath(scope === 'workspace' ? c.workspacePath : c.globalPath);

    // Emit any companion scripts (e.g. .agents/hooks/secret-scanner.py) once before hooks.json
    for (const sf of c.supportingFiles || []) {
      const sfTarget = resolveSupportingTargetPath(sf.relPath, scope);
      if (writtenSupporting.has(sfTarget)) continue;
      writtenSupporting.add(sfTarget);
      blocks.push(renderFileWriteBlock(sfTarget, sf.content, sf.filename, shell, sf.executable));
    }

    // Merge multiple hooks.json entries into a single Antigravity hooks.json file
    if (c.antigravityKind === 'hooks.json' && rawTarget.endsWith('/hooks.json')) {
      try {
        const parsed = JSON.parse(ensureFallbackContent(c)) as Record<string, unknown>;
        const bucket = mergedHooksByPath.get(rawTarget) || {};
        for (const [k, v] of Object.entries(parsed)) {
          bucket[k] = v;
        }
        mergedHooksByPath.set(rawTarget, bucket);
        continue;
      } catch {
        // fall through to individual file write
      }
    }

    // Merge multiple MCP configs targeting the same mcp_config.json into one mcpServers map
    if (c.antigravityKind === 'mcp_config.json' && rawTarget.endsWith('/mcp_config.json')) {
      try {
        const parsed = JSON.parse(ensureFallbackContent(c)) as {
          mcpServers?: Record<string, unknown>;
        };
        if (parsed && parsed.mcpServers && typeof parsed.mcpServers === 'object') {
          const bucket = mergedMcpsByPath.get(rawTarget) || {};
          for (const [k, v] of Object.entries(parsed.mcpServers)) {
            bucket[k] = v;
          }
          mergedMcpsByPath.set(rawTarget, bucket);
          continue;
        }
      } catch {
        // fall through to individual file write
      }
    }

    // Deep-merge multiple settings targeting the same global config.json
    if (c.antigravityKind === 'config.json' && rawTarget.endsWith('/config.json')) {
      try {
        const parsed = JSON.parse(ensureFallbackContent(c)) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const bucket = mergedConfigsByPath.get(rawTarget) || {};
          mergedConfigsByPath.set(rawTarget, deepMergeJsonObjects(bucket, parsed));
          continue;
        }
      } catch {
        // fall through
      }
    }

    const content = ensureFallbackContent(c);
    const uniqueTarget = resolveUniqueTargetPath(c, scope, usedTargets);
    if (c.antigravityKind === 'plugin.json' && uniqueTarget.endsWith('/plugin.json') && !isValidJsonObject(content)) {
      const readmeTarget = uniqueTarget.replace(/\/plugin\.json$/, '/README.md');
      blocks.push(renderFileWriteBlock(uniqueTarget, buildPluginManifestJson(c), `${c.slug}-manifest`, shell));
      blocks.push(renderFileWriteBlock(readmeTarget, content, `${c.slug}-docs`, shell));
      continue;
    }

    blocks.push(renderFileWriteBlock(uniqueTarget, content, c.slug, shell));
  }

  for (const [targetPath, mergedHooks] of mergedHooksByPath.entries()) {
    const hookNames = Object.keys(mergedHooks);
    const label = hookNames.length === 1 ? hookNames[0] : `${hookNames.length}-merged-hooks`;
    blocks.push(
      renderFileWriteBlock(targetPath, JSON.stringify(mergedHooks, null, 2), label, shell),
    );
  }

  for (const [targetPath, mergedServers] of mergedMcpsByPath.entries()) {
    const srvNames = Object.keys(mergedServers);
    const label = srvNames.length === 1 ? srvNames[0] : `${srvNames.length}-merged-mcps`;
    blocks.push(
      renderFileWriteBlock(
        targetPath,
        JSON.stringify({ mcpServers: mergedServers }, null, 2),
        label,
        shell,
      ),
    );
  }

  for (const [targetPath, mergedCfg] of mergedConfigsByPath.entries()) {
    blocks.push(
      renderFileWriteBlock(targetPath, JSON.stringify(mergedCfg, null, 2), 'merged-config', shell),
    );
  }

  return header + '\n' + blocks.join('\n\n');
}
