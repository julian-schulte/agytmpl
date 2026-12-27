#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CATALOG_BASE = 'https://agytmpl.ryzone.de/catalog';
const ALLOWED_RAW_PREFIXES = [
  'https://raw.githubusercontent.com/julian-schulte/antigravity-templates/',
  'https://raw.githubusercontent.com/julian-schulte/MiraLite-Plugins/',
];
function isAllowedRawUrl(url) {
  return Boolean(url) && ALLOWED_RAW_PREFIXES.some((p) => String(url).startsWith(p));
}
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
  npx agytmpl add skills/senior-security hooks/security-scanner --global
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

function mapTools(tools) {
  return String(tools || '')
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

function sanitizeHookMatcher(rawMatcher) {
  const mapped = mapTools(rawMatcher || '*');
  if (!mapped.includes('|')) return mapped;
  return Array.from(new Set(mapped.split('|').map((s) => s.trim()).filter(Boolean))).join('|');
}

function sanitizeHookCommand(rawCmd) {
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

function deepMergeJsonObjects(target, source) {
  const out = { ...target };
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
      out[key] = deepMergeJsonObjects(existing, val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function isValidJsonObject(text) {
  const t = String(text || '').trim();
  if (!t.startsWith('{')) return false;
  try {
    const p = JSON.parse(t);
    return Boolean(p && typeof p === 'object' && !Array.isArray(p));
  } catch {
    return false;
  }
}

function convertToAntigravity(comp, rawText) {
  if (!rawText || !rawText.trim()) return comp.fileContent || '';
  const kind = comp.antigravityKind;

  if (kind === 'SKILL.md') {
    const body = sanitizeBrandText(rawText)
      .replace(/^(?:allowed-tools|tools):\s*([^\n]+)/gim, (_, tools) => 'antigravity-tools: ' + mapTools(tools))
      .replace(/\bTodoWrite\b/g, 'update_steps')
      .replace(/\bMultiEdit\b/g, 'edit_file')
      .replace(/\bWebSearch\b/g, 'search_web')
      .replace(/\bAskUserQuestion\b/g, 'ask_question')
      .replace(/\bNotebookEdit\b/g, 'edit_file');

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
        PostToolUseFailure: 'PostToolUse',
        PreSkillShellCommand: 'PreToolUse',
        SessionStart: 'SessionStart',
        UserPromptSubmit: 'PreInvocation',
        Notification: 'PostInvocation',
        Stop: 'Stop',
        SubagentStop: 'Stop',
        SessionEnd: 'Stop',
      };
      const outEvents = {};
      for (const evKey of Object.keys(rawHooks)) {
        const targetEv = eventMap[evKey];
        if (!targetEv) continue;
        const entries = Array.isArray(rawHooks[evKey]) ? rawHooks[evKey] : [];
        if (targetEv === 'PreToolUse' || targetEv === 'PostToolUse') {
          const grouped = entries
            .map((g) => {
              const list = (Array.isArray(g.hooks) ? g.hooks : []).filter(
                (h) => h && (!h.type || h.type === 'command') && typeof h.command === 'string' && h.command.trim(),
              );
              if (!list.length) return null;
              return {
                matcher: sanitizeHookMatcher(g.matcher),
                hooks: list.map((h) => ({
                  type: 'command',
                  command: sanitizeHookCommand(h.command),
                  timeout: h.timeout || 15,
                })),
              };
            })
            .filter(Boolean);
          if (grouped.length) {
            outEvents[targetEv] = [...(outEvents[targetEv] || []), ...grouped];
          }
        } else {
          const flat = [];
          for (const g of entries) {
            for (const h of Array.isArray(g.hooks) ? g.hooks : [g]) {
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

  if (kind === 'config.json') {
    try {
      const sanitizedRaw = sanitizeBrandText(rawText);
      const parsed = JSON.parse(sanitizedRaw);
      if (parsed && typeof parsed === 'object') {
        return JSON.stringify(parsed, null, 2)
          .replace(/"Bash\(/g, '"run_command(')
          .replace(/"Edit\(/g, '"edit_file(')
          .replace(/"MultiEdit\(/g, '"edit_file(')
          .replace(/"Write\(/g, '"write_file(')
          .replace(/"Read\(/g, '"read_file(')
          .replace(/"WebFetch\(/g, '"search_web(')
          .replace(/"WebSearch\(/g, '"search_web(');
      }
    } catch {
      // fall through
    }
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
  if (!isAllowedRawUrl(rawUrl)) return null;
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

async function fetchHookSupportingFiles(comp, rawText, baseRawUrl) {
  if (comp.antigravityKind !== 'hooks.json' || !isAllowedRawUrl(baseRawUrl)) {
    return [];
  }
  const baseDir = String(baseRawUrl).replace(/\/[^/]+$/, '');
  const specs = new Map();
  try {
    const parsed = JSON.parse(rawText);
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
  } catch {}
  for (const m of rawText.matchAll(/(?:\.(?:claude|agents)\/hooks\/|\bhooks\/)([A-Za-z0-9._-]+\.(?:py|sh|mjs|js))/g)) {
    const src = m[1];
    if (src && !specs.has(src)) {
      specs.set(src, { source: src, relPath: `hooks/${src}`, executable: src.endsWith('.sh') || src.endsWith('.py') });
    }
  }
  const fetched = [];
  for (const spec of specs.values()) {
    const url = `${baseDir}/${spec.source}`;
    if (!isAllowedRawUrl(url)) continue;
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const text = await r.text();
      if (!text.trim()) continue;
      fetched.push({
        filename: spec.source,
        relPath: spec.relPath,
        executable: spec.executable,
        content: sanitizeHookCommand(text),
      });
    } catch {}
  }
  return fetched;
}

async function fetchLiveFile(comp) {
  const candidates = [];
  if (isAllowedRawUrl(comp.rawUrl)) {
    candidates.push(comp.rawUrl);
  }
  const fallback = deriveFallbackRawUrl(comp.rawUrl);
  if (fallback && !candidates.includes(fallback)) candidates.push(fallback);

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const text = extractRawPayload(url, await res.text());
        if (text && text.trim()) {
          const supportingFiles = await fetchHookSupportingFiles(comp, text, comp.rawUrl || url);
          return { content: convertToAntigravity(comp, text), supportingFiles };
        }
      }
    } catch {
      // try next candidate
    }
  }
  if (comp.antigravityKind === 'SKILL.md') {
    return {
      content: `---\nname: ${comp.slug}\ndescription: >-\n  ${comp.description || comp.name}\n---\n\n# ${comp.name}\n\n${comp.description || ''}\n`,
      supportingFiles: [],
    };
  }
  return {
    content: JSON.stringify({ name: comp.slug, description: comp.description, source: comp.githubUrl }, null, 2),
    supportingFiles: [],
  };
}

function writeMergedJsonFile(absTarget, incomingObj, mode) {
  let existing = {};
  if (fs.existsSync(absTarget)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(absTarget, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed;
    } catch {}
  }
  let merged;
  if (mode === 'mcp') {
    merged = {
      ...existing,
      mcpServers: {
        ...(existing.mcpServers && typeof existing.mcpServers === 'object' ? existing.mcpServers : {}),
        ...(incomingObj.mcpServers && typeof incomingObj.mcpServers === 'object' ? incomingObj.mcpServers : {}),
      },
    };
  } else if (mode === 'config') {
    merged = deepMergeJsonObjects(existing, incomingObj);
  } else {
    merged = { ...existing, ...incomingObj };
  }
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  fs.writeFileSync(absTarget, JSON.stringify(merged, null, 2) + '\n', 'utf8');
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

    const { content, supportingFiles } = await fetchLiveFile(comp);
    const rawTarget = isGlobal ? comp.globalPath : comp.workspacePath;
    const absTarget = resolveSafeTarget(rawTarget, isGlobal, workspaceDir);
    const rootRel = isGlobal ? '~/.gemini/config' : '.agents';

    for (const sf of supportingFiles) {
      const sfTarget = resolveSafeTarget(`${rootRel}/${sf.relPath}`, isGlobal, workspaceDir);
      if (dryRun) {
        console.log(`[dry-run] supporting ${sf.filename} -> ${sfTarget} (${sf.content.length} bytes)`);
      } else {
        fs.mkdirSync(path.dirname(sfTarget), { recursive: true });
        fs.writeFileSync(sfTarget, sf.content, 'utf8');
        if (sf.executable && process.platform !== 'win32') {
          try { fs.chmodSync(sfTarget, 0o755); } catch {}
        }
        console.log(`✓ Installed helper ${sf.filename} -> ${sfTarget}`);
      }
    }

    if (dryRun) {
      console.log(`[dry-run] ${comp.id} -> ${absTarget} (${content.length} bytes)`);
    } else if (comp.antigravityKind === 'hooks.json' && rawTarget.endsWith('/hooks.json') && isValidJsonObject(content)) {
      writeMergedJsonFile(absTarget, JSON.parse(content), 'hooks');
      console.log(`✓ Merged hook ${comp.id} -> ${absTarget}`);
    } else if (comp.antigravityKind === 'mcp_config.json' && rawTarget.endsWith('/mcp_config.json') && isValidJsonObject(content)) {
      writeMergedJsonFile(absTarget, JSON.parse(content), 'mcp');
      console.log(`✓ Merged MCP ${comp.id} -> ${absTarget}`);
    } else if (comp.antigravityKind === 'config.json' && rawTarget.endsWith('/config.json') && isValidJsonObject(content)) {
      writeMergedJsonFile(absTarget, JSON.parse(content), 'config');
      console.log(`✓ Merged settings ${comp.id} -> ${absTarget}`);
    } else if (comp.antigravityKind === 'plugin.json' && rawTarget.endsWith('/plugin.json') && !isValidJsonObject(content)) {
      const manifest = JSON.stringify(
        {
          name: comp.slug,
          version: '1.0.0',
          description: sanitizeBrandText(comp.description || comp.name),
          repository: comp.githubUrl || 'https://github.com/julian-schulte/antigravity-templates',
        },
        null,
        2,
      );
      const readmeTarget = absTarget.replace(/plugin\.json$/, 'README.md');
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, manifest + '\n', 'utf8');
      fs.writeFileSync(readmeTarget, content, 'utf8');
      console.log(`✓ Installed plugin manifest + README ${comp.id} -> ${path.dirname(absTarget)}`);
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
