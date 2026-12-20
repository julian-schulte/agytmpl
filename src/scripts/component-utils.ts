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
  antigravityKind: string;
  workspacePath: string;
  globalPath: string;
  rawUrl?: string;
  githubUrl?: string;
  fileContent?: string;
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

export function isAllowedRawUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'raw.githubusercontent.com' &&
      parsed.pathname.startsWith('/julian-schulte/antigravity-templates/')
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
    .replace(/~\/\.claude\//g, '~/.gemini/config/')
    .replace(/\.claude\/skills\//g, '.agents/skills/')
    .replace(/\.claude\/commands\//g, '.agents/skills/')
    .replace(/\.claude\/agents\//g, '.agents/skills/')
    .replace(/\.claude\//g, '.agents/')
    .replace(/\bAnthropic\b/gi, 'Google Gemini')
    .replace(/\bClaude\b/gi, 'Gemini')
    .replace(/\bclaude\b/gi, 'gemini');
}

export function convertToAntigravity(comp: ClientCatalogItem, rawText: string): string {
  if (!rawText || !rawText.trim()) return comp.fileContent || '';
  const kind = comp.antigravityKind;

  if (kind === 'SKILL.md') {
    const body = sanitizeBrandText(rawText).replace(
      /\ballowed-tools:\s*([^\n]+)/gi,
      (_, tools: string) => {
        const mapped = tools
          .replace(/\bRead\b/g, 'read_file')
          .replace(/\bWrite\b/g, 'write_file')
          .replace(/\bEdit\b/g, 'edit_file')
          .replace(/\bBash\b/g, 'run_command')
          .replace(/\bWebFetch\b/g, 'search_web');
        return 'antigravity-tools: ' + mapped;
      },
    );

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
        SessionStart: 'SessionStart',
        UserPromptSubmit: 'PreInvocation',
        Stop: 'Stop',
      };
      const outEvents: Record<string, unknown> = {};
      for (const evKey of Object.keys(rawHooks)) {
        const targetEv = eventMap[evKey];
        if (!targetEv) continue;
        const entries = Array.isArray(rawHooks[evKey]) ? rawHooks[evKey] : [];
        if (targetEv === 'PreToolUse' || targetEv === 'PostToolUse') {
          outEvents[targetEv] = entries.map(
            (g: { matcher?: string; hooks?: Array<{ command?: string; timeout?: number }> }) => {
              const matcher = String(g.matcher || '*')
                .replace(/\bBash\b/g, 'run_command')
                .replace(/\bEdit\b/g, 'edit_file')
                .replace(/\bWrite\b/g, 'write_file')
                .replace(/\bRead\b/g, 'read_file');
              const list = Array.isArray(g.hooks) ? g.hooks : [];
              return {
                matcher,
                hooks: list.map((h) => ({
                  type: 'command',
                  command: String(h.command || '').replace(/\.claude\//g, '.agents/'),
                  timeout: h.timeout || 15,
                })),
              };
            },
          );
        } else {
          const flat: Array<{ type: string; command: string; timeout: number }> = [];
          for (const g of entries) {
            const list = Array.isArray(g.hooks) ? g.hooks : [g];
            for (const h of list) {
              if (h && h.command) {
                flat.push({
                  type: 'command',
                  command: String(h.command).replace(/\.claude\//g, '.agents/'),
                  timeout: h.timeout || 15,
                });
              }
            }
          }
          if (flat.length) outEvents[targetEv] = flat;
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
  const safeSlug = sanitizeSlug(comp.slug);
  const content = ensureFallbackContent(comp);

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
      'Write-Host "Installed ' + safeSlug + ' for Antigravity -> $target" -ForegroundColor Green',
    ].join('\n');
  }

  const shTarget = target.replace(/^~\//, '$HOME/');
  let eof = 'ANTIGRAVITY_EOF';
  let eofIdx = 2;
  while (content.includes(eof)) {
    eof = 'ANTIGRAVITY_EOF_' + eofIdx++;
  }

  if (shell === 'macos') {
    return [
      '# macOS (Zsh)',
      `target="${shTarget}"`,
      'mkdir -p "${target:h}"',
      `cat << '${eof}' > "$target"`,
      content,
      eof,
      `print -P "%F{green}✓ Installed ${safeSlug} for Antigravity -> $target%f"`,
    ].join('\n');
  }

  return [
    'mkdir -p "$(dirname "' + shTarget + '")"',
    `cat << '${eof}' > "${shTarget}"`,
    content,
    eof,
    'echo "Installed ' + safeSlug + ' for Antigravity -> ' + shTarget + '"',
  ].join('\n');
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

  const usedTargets = new Set<string>();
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

  return (
    header +
    '\n' +
    items
      .map((c) => {
        const target = resolveUniqueTargetPath(c, scope, usedTargets);
        return buildSingleInstall(c, scope, shell, target);
      })
      .join('\n\n')
  );
}
