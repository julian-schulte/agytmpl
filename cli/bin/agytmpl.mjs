#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CATALOG_BASE = 'https://agytmpl.ryzone.de/catalog';
const ALLOWED_RAW_PREFIX = 'https://raw.githubusercontent.com/julian-schulte/antigravity-templates/';
const ALLOWED_TYPES = new Set([
  'skills',
  'agents',
  'commands',
  'settings',
  'hooks',
  'mcps',
  'mods',
  'plugins',
]);

const SINGULAR_TO_PLURAL = {
  skill: 'skills',
  agent: 'agents',
  command: 'commands',
  setting: 'settings',
  hook: 'hooks',
  mcp: 'mcps',
  mod: 'mods',
  plugin: 'plugins',
};

function printHelp() {
  console.log(`
agytmpl — Antigravity Component Installer (https://agytmpl.ryzone.de)

Usage:
  npx agytmpl add <type/slug> [type/slug ...] [options]
  npx agytmpl list [type]

Examples:
  npx agytmpl add skills/frontend-design
  npx agytmpl add skills/senior-security hooks/security --global
  npx agytmpl list skills

Options:
  -g, --global       Install globally into ~/.gemini/config/ (default: workspace .agents/)
  -d, --dir <path>   Custom workspace directory (default: current working directory)
      --dry-run      Preview target paths without writing files
  -h, --help         Show this help message
`);
}

function sanitizeBrandText(text) {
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

function convertToAntigravity(comp, rawText) {
  if (!rawText || !rawText.trim()) return comp.fileContent || '';
  const kind = comp.antigravityKind;

  if (kind === 'SKILL.md') {
    const body = sanitizeBrandText(rawText).replace(
      /\ballowed-tools:\s*([^\n]+)/gi,
      (_, tools) => {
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
        if (!/^name\s*:/m.test(fm)) fm = `name: ${comp.slug}\n${fm}`;
        if (!/^description\s*:/m.test(fm)) {
          fm = `${fm}\ndescription: "${String(comp.description || comp.name).replace(/"/g, '\\"')}"`;
        }
        return `---\n${fm}\n---${body.slice(fmMatch[0].length)}`;
      }
    }
    return `---\nname: ${comp.slug}\ndescription: >-\n  ${comp.description || comp.name}\n---\n\n${body}`;
  }

  if (kind === 'hooks.json') {
    try {
      const parsed = JSON.parse(rawText);
      const rawHooks = parsed.hooks || parsed;
      const eventMap = {
        PreToolUse: 'PreToolUse',
        PostToolUse: 'PostToolUse',
        SessionStart: 'SessionStart',
        UserPromptSubmit: 'PreInvocation',
        Stop: 'Stop',
      };
      const outEvents = {};
      for (const evKey of Object.keys(rawHooks)) {
        const targetEv = eventMap[evKey];
        if (!targetEv) continue;
        const entries = Array.isArray(rawHooks[evKey]) ? rawHooks[evKey] : [];
        if (targetEv === 'PreToolUse' || targetEv === 'PostToolUse') {
          outEvents[targetEv] = entries.map((g) => ({
            matcher: String(g.matcher || '*')
              .replace(/\bBash\b/g, 'run_command')
              .replace(/\bEdit\b/g, 'edit_file')
              .replace(/\bWrite\b/g, 'write_file')
              .replace(/\bRead\b/g, 'read_file'),
            hooks: (Array.isArray(g.hooks) ? g.hooks : []).map((h) => ({
              type: 'command',
              command: String(h.command || '').replace(/\.claude\//g, '.agents/'),
              timeout: h.timeout || 15,
            })),
          }));
        } else {
          const flat = [];
          for (const g of entries) {
            for (const h of Array.isArray(g.hooks) ? g.hooks : [g]) {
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
      return JSON.stringify(
        {
          [comp.slug]: Object.keys(outEvents).length
            ? outEvents
            : {
                SessionStart: [
                  {
                    type: 'command',
                    command: `echo "Antigravity hook ${comp.slug} active"`,
                    timeout: 10,
                  },
                ],
              },
        },
        null,
        2,
      );
    } catch {
      return rawText;
    }
  }

  if (kind === 'mcp_config.json') {
    try {
      const parsed = JSON.parse(rawText);
      const servers = parsed.mcpServers || parsed;
      const clean = {};
      for (const k of Object.keys(servers)) {
        const srv = servers[k];
        if (!srv || typeof srv !== 'object') continue;
        if (srv.url || srv.serverUrl) {
          clean[k] = { url: srv.url || srv.serverUrl };
        } else if (srv.command) {
          clean[k] = {
            command: srv.command,
            ...(Array.isArray(srv.args) ? { args: srv.args } : {}),
            ...(srv.env && typeof srv.env === 'object' ? { env: srv.env } : {}),
          };
        }
      }
      if (Object.keys(clean).length) return JSON.stringify({ mcpServers: clean }, null, 2);
    } catch {
      // fall through
    }
    return rawText;
  }

  return sanitizeBrandText(rawText);
}

function normalizeSpec(rawSpec) {
  const cleaned = String(rawSpec || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleaned.includes('/')) return null;
  const [rawType, ...rest] = cleaned.split('/');
  const normalizedType = SINGULAR_TO_PLURAL[rawType.toLowerCase()] || rawType.toLowerCase();
  const slug = rest.join('/');
  if (!ALLOWED_TYPES.has(normalizedType) || !slug) return null;
  return { type: normalizedType, slug, id: `${normalizedType}/${slug}` };
}

function resolveSafeTarget(relTarget, isGlobal, workspaceDir) {
  const cleanRel = String(relTarget || '')
    .replace(/[^A-Za-z0-9._/~-]/g, '-')
    .replace(/\/{2,}/g, '/');

  if (isGlobal || cleanRel.startsWith('~/')) {
    const sub = cleanRel.replace(/^~\//, '');
    const baseDir = os.homedir();
    const resolved = path.resolve(baseDir, sub);
    if (!resolved.startsWith(path.resolve(baseDir) + path.sep)) {
      throw new Error(`Unsafe target path rejected: ${relTarget}`);
    }
    return resolved;
  }

  const baseDir = path.resolve(workspaceDir);
  const resolved = path.resolve(baseDir, cleanRel);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error(`Unsafe target path rejected: ${relTarget}`);
  }
  return resolved;
}

const shardCache = new Map();
async function loadShard(type) {
  if (shardCache.has(type)) return shardCache.get(type);
  const res = await fetch(`${CATALOG_BASE}/${type}.json`);
  if (!res.ok) throw new Error(`Failed to fetch catalog shard "${type}" (HTTP ${res.status})`);
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  shardCache.set(type, items);
  return items;
}

function deriveFallbackRawUrl(rawUrl) {
  if (!rawUrl || !String(rawUrl).startsWith(ALLOWED_RAW_PREFIX)) return null;
  const m = String(rawUrl).match(
    /^(https:\/\/raw\.githubusercontent\.com\/julian-schulte\/antigravity-templates\/[^/]+)\/cli-tool\/components\/([^/]+)\/(.+)$/,
  );
  if (!m) return null;
  const [, prefix, type, rest] = m;
  const cleanRest = rest
    .replace(/\/(?:SKILL|README)\.md$/i, '')
    .replace(/\/source\.json$/i, '')
    .replace(/\.(?:md|json)$/i, '');
  return cleanRest ? `${prefix}/dashboard/public/component-content/${type}/${cleanRest}.json` : null;
}

function extractRawPayload(url, rawText) {
  if (url.includes('/dashboard/public/component-content/')) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed.content === 'string' && parsed.content.trim()) {
        return parsed.content;
      }
    } catch {
      // fall back to raw text
    }
  }
  return rawText;
}

async function fetchLiveFile(comp) {
  const candidates = [];
  if (comp.rawUrl && String(comp.rawUrl).startsWith(ALLOWED_RAW_PREFIX)) {
    candidates.push(comp.rawUrl);
  }
  const fallback = deriveFallbackRawUrl(comp.rawUrl);
  if (fallback && !candidates.includes(fallback)) candidates.push(fallback);

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const text = extractRawPayload(url, await res.text());
        if (text && text.trim()) return convertToAntigravity(comp, text);
      }
    } catch {
      // try next candidate
    }
  }
  if (comp.antigravityKind === 'SKILL.md') {
    return `---\nname: ${comp.slug}\ndescription: >-\n  ${comp.description || comp.name}\n---\n\n# ${comp.name}\n\n${comp.description || ''}\n`;
  }
  return JSON.stringify({ name: comp.slug, description: comp.description, source: comp.githubUrl }, null, 2);
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('-h') || args.includes('--help')) {
    printHelp();
    process.exit(0);
  }

  const command = args[0].toLowerCase();
  if (command === 'list') {
    const typeArg = args[1] ? SINGULAR_TO_PLURAL[args[1].toLowerCase()] || args[1].toLowerCase() : 'skills';
    if (!ALLOWED_TYPES.has(typeArg)) {
      console.error(`Unknown type "${args[1]}". Available: ${Array.from(ALLOWED_TYPES).join(', ')}`);
      process.exit(1);
    }
    const items = await loadShard(typeArg);
    console.log(`\n${items.length} ${typeArg} available at https://agytmpl.ryzone.de/${typeArg}\n`);
    for (const item of items.slice(0, 30)) {
      console.log(`  ${item.type}/${item.slug.padEnd(32)} ${item.category}`);
    }
    if (items.length > 30) {
      console.log(`  ... and ${items.length - 30} more. Browse all at https://agytmpl.ryzone.de/${typeArg}\n`);
    }
    return;
  }

  let isGlobal = false;
  let dryRun = false;
  let workspaceDir = process.cwd();
  const specs = [];

  const startIdx = command === 'add' || command === 'install' ? 1 : 0;
  for (let i = startIdx; i < args.length; i++) {
    const a = args[i];
    if (a === '-g' || a === '--global') {
      isGlobal = true;
    } else if (a === '--dry-run') {
      dryRun = true;
    } else if ((a === '-d' || a === '--dir') && args[i + 1]) {
      workspaceDir = args[++i];
    } else if (a.startsWith('--')) {
      const flagKey = a.slice(2).toLowerCase();
      if (SINGULAR_TO_PLURAL[flagKey] && args[i + 1]) {
        specs.push(`${SINGULAR_TO_PLURAL[flagKey]}/${args[++i]}`);
      }
    } else {
      specs.push(a);
    }
  }

  if (!specs.length) {
    console.error('No components specified. Example: npx agytmpl add skills/frontend-design');
    process.exit(1);
  }

  const parsedSpecs = specs.map((s) => ({ raw: s, spec: normalizeSpec(s) }));
  const invalid = parsedSpecs.filter((x) => !x.spec);
  if (invalid.length) {
    console.error(
      `Invalid component identifier(s): ${invalid.map((x) => x.raw).join(', ')}.\nUse <type>/<slug>, e.g. skills/frontend-design`,
    );
    process.exit(1);
  }

  let installed = 0;
  for (const { spec } of parsedSpecs) {
    const items = await loadShard(spec.type);
    const comp = items.find((item) => item.slug === spec.slug || item.id === spec.id);
    if (!comp) {
      console.error(`Component not found: ${spec.id}`);
      process.exitCode = 1;
      continue;
    }

    const content = await fetchLiveFile(comp);
    const rawTarget = isGlobal ? comp.globalPath : comp.workspacePath;
    const absTarget = resolveSafeTarget(rawTarget, isGlobal, workspaceDir);

    if (dryRun) {
      console.log(`[dry-run] ${comp.id} -> ${absTarget} (${content.length} bytes)`);
    } else {
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, content, 'utf8');
      console.log(`✓ Installed ${comp.id} -> ${absTarget}`);
    }
    installed++;
  }

  if (installed > 0) {
    console.log(`\nDone (${installed} component${installed === 1 ? '' : 's'}, scope: ${isGlobal ? 'global' : 'workspace'}).`);
  }
}

main().catch((err) => {
  console.error('agytmpl error:', err.message);
  process.exit(1);
});
