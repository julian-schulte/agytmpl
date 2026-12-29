#!/usr/bin/env node
/**
 * Daily 02:00 Sync & Antigravity Converter for AGY TEMPLATES (ryzone.de)
 *
 * Fetches components from https://github.com/julian-schulte/antigravity-templates,
 * checks whether a new commit exists (with --if-changed), replaces all Claude/Anthropic
 * mentions with Antigravity/Gemini, converts files to native Antigravity paths, and writes
 * static JSON shards + build snapshot + last-updated timestamp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

const SOURCE_REPO = process.env.SOURCE_REPO || 'julian-schulte/antigravity-templates';
const SOURCE_BRANCH = process.env.SOURCE_BRANCH || 'main';
const RAW_BASE = `https://raw.githubusercontent.com/${SOURCE_REPO}/${SOURCE_BRANCH}`;
const GITHUB_BASE = `https://github.com/${SOURCE_REPO}/blob/${SOURCE_BRANCH}`;
const SITE_ORIGIN = 'https://agytmpl.ryzone.de';
const IF_CHANGED = process.argv.includes('--if-changed');
const STRICT_GATE = process.argv.includes('--strict');

const TYPES = ['skills', 'agents', 'commands', 'settings', 'hooks', 'mcps', 'mods', 'plugins'];

function writeGithubOutput(key, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (outFile) {
    fs.appendFileSync(outFile, `${key}=${value}\n`, 'utf8');
  }
}

function replaceClaudeWithAntigravity(text) {
  if (!text) return '';
  return String(text)
    .replace(/Claude\s+Code\s+Templates/gi, 'AGY TEMPLATES')
    .replace(/claude-code-templates/gi, 'antigravity-templates')
    .replace(/Claude\s+Code/gi, 'Antigravity')
    .replace(/claude-code/gi, 'antigravity')
    .replace(/Claude\s+Console/gi, 'Antigravity Console')
    .replace(/Claude\s+Desktop/gi, 'Antigravity App')
    .replace(/Claude\s+Certified/gi, 'Gemini & Antigravity Certified')
    .replace(/Claude\s+Opus/gi, 'Gemini Ultra')
    .replace(/Claude\s+Sonnet/gi, 'Gemini Pro')
    .replace(/Claude\s+Haiku/gi, 'Gemini Flash')
    .replace(/\bSonnet\s+Opus\s+Advisor\s+Haiku\b/gi, 'Gemini Pro Advisor Flash')
    .replace(/\bOpus\b/g, 'Gemini Ultra')
    .replace(/\bSonnet\b/g, 'Gemini Pro')
    .replace(/\bHaiku\b/g, 'Gemini Flash')
    .replace(/\bCLAUDE\.md\b/g, 'GEMINI.md')
    .replace(/~\/\.claude\//g, '~/.gemini/config/')
    .replace(/\.claude\/skills\//g, '.agents/skills/')
    .replace(/\.claude\/commands\//g, '.agents/skills/')
    .replace(/\.claude\/agents\//g, '.agents/skills/')
    .replace(/\.claude\//g, '.agents/')
    .replace(/\bAnthropic's\b/gi, 'Google Gemini')
    .replace(/\bAnthropic\b/gi, 'Google Gemini')
    .replace(/\bClaude's\b/gi, "Gemini's")
    .replace(/\bClaude\b/gi, 'Gemini')
    .replace(/\bclaude\b/g, 'gemini')
    .replace(/claude-/gi, 'antigravity-')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDisplayName(rawName, slug) {
  const cleaned = replaceClaudeWithAntigravity(
    String(rawName || slug || '')
      .replace(/\.[^.]+$/, '')
      .split(/[-_/]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
  return cleaned || 'Antigravity Component';
}

function cleanSlug(rawName, rawPath) {
  const base = (rawName || String(rawPath || '').split('/').pop() || 'component')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/claude-code/g, 'antigravity')
    .replace(/claude/g, 'gemini')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'component';
}

function cleanCategory(rawCat) {
  const c = String(rawCat || 'general')
    .toLowerCase()
    .trim()
    .replace(/claude-code/g, 'antigravity')
    .replace(/claude/g, 'gemini');
  return c || 'general';
}

function resolveRawRelativePath(type, rawPath) {
  const clean = String(rawPath || '').replace(/^\/+/, '');
  if (type === 'skills') {
    return clean.endsWith('.md')
      ? `cli-tool/components/skills/${clean}`
      : `cli-tool/components/skills/${clean}/SKILL.md`;
  }
  if (type === 'mods') {
    return clean.endsWith('.md') || clean.endsWith('.json')
      ? `cli-tool/components/mods/${clean}`
      : `cli-tool/components/mods/${clean}/README.md`;
  }
  if (type === 'plugins') {
    return clean.endsWith('.json') || clean.endsWith('.md')
      ? `cli-tool/components/plugins/${clean}`
      : `cli-tool/components/plugins/${clean}/source.json`;
  }
  return `cli-tool/components/${type}/${clean}`;
}

function resolveDashboardCachePath(type, rawPath) {
  const clean = String(rawPath || '')
    .replace(/^\/+/, '')
    .replace(/\/(?:SKILL|README)\.md$/i, '')
    .replace(/\/source\.json$/i, '')
    .replace(/\.(?:md|json)$/i, '');
  if (!clean) return null;
  return `dashboard/public/component-content/${type}/${clean}.json`;
}

function resolveGithubUrl(stdPath, entry) {
  const externalCandidate = entry?.source?.url || entry?.repo || '';
  if (typeof externalCandidate === 'string' && /^https:\/\/github\.com\//i.test(externalCandidate.trim())) {
    return externalCandidate.trim();
  }
  if (entry?.source?.repo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(entry.source.repo)) {
    return `https://github.com/${entry.source.repo}`;
  }
  return `${GITHUB_BASE}/${stdPath}`;
}

async function fetchRepoFileTree() {
  const headers = { 'User-Agent': 'agy-templates-ryzone-sync' };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  try {
    const res = await fetch(
      `https://api.github.com/repos/${SOURCE_REPO}/git/trees/${SOURCE_BRANCH}?recursive=1`,
      { headers },
    );
    if (!res.ok) {
      console.warn(`[sync] Could not fetch git tree (HTTP ${res.status}); falling back to metadata-only resolution.`);
      return null;
    }
    const data = await res.json();
    if (!Array.isArray(data.tree)) return null;
    return new Set(data.tree.map((node) => node.path));
  } catch (err) {
    console.warn('[sync] Could not fetch git tree:', err?.message || err);
    return null;
  }
}

function resolveAntigravityTargets(type, slug) {
  switch (type) {
    case 'skills':
    case 'agents':
    case 'commands':
      return {
        antigravityKind: 'SKILL.md',
        workspacePath: `.agents/skills/${slug}/SKILL.md`,
        globalPath: `~/.gemini/config/skills/${slug}/SKILL.md`,
      };
    case 'hooks':
      return {
        antigravityKind: 'hooks.json',
        workspacePath: `.agents/hooks.json`,
        globalPath: `~/.gemini/config/hooks.json`,
      };
    case 'mcps':
      return {
        antigravityKind: 'mcp_config.json',
        workspacePath: `.agents/plugins/${slug}/mcp_config.json`,
        globalPath: `~/.gemini/config/mcp_config.json`,
      };
    case 'settings':
      return {
        antigravityKind: 'config.json',
        workspacePath: `.agents/settings/${slug}.json`,
        globalPath: `~/.gemini/config/config.json`,
      };
    case 'mods':
    case 'plugins':
    default:
      return {
        antigravityKind: 'plugin.json',
        workspacePath: `.agents/plugins/${slug}/plugin.json`,
        globalPath: `~/.gemini/config/plugins/${slug}/plugin.json`,
      };
  }
}

function buildFallbackAntigravityFile(item) {
  if (item.antigravityKind === 'SKILL.md') {
    return [
      '---',
      `name: ${item.slug}`,
      'description: >-',
      `  ${item.description}`,
      '---',
      '',
      `# ${item.name}`,
      '',
      `Antigravity & Gemini skill synchronized from \`${SOURCE_REPO}\` for **AGY TEMPLATES (ryzone.de)**.`,
      '',
      '## Instructions',
      '',
      item.description,
      '',
      '## Antigravity Tooling',
      '',
      '- Use `read_file` to inspect files before making changes.',
      '- Use `edit_file` / `write_file` for clean, minimal updates.',
      '- Use `run_command` to run tests, linters, and production builds.',
      '',
    ].join('\n');
  }
  if (item.antigravityKind === 'hooks.json') {
    return JSON.stringify(
      {
        [item.slug]: {
          PreToolUse: [
            {
              matcher: 'run_command',
              hooks: [
                {
                  type: 'command',
                  command: `node ./.agents/scripts/${item.slug}.mjs`,
                  timeout: 15,
                },
              ],
            },
          ],
        },
      },
      null,
      2
    );
  }
  if (item.antigravityKind === 'mcp_config.json') {
    return JSON.stringify(
      {
        mcpServers: {
          [item.slug]: {
            command: 'npx',
            args: ['-y', `@modelcontextprotocol/server-${item.slug}`],
          },
        },
      },
      null,
      2
    );
  }
  if (item.antigravityKind === 'plugin.json') {
    return JSON.stringify(
      {
        name: item.slug,
        displayName: item.name,
        description: item.description,
        repository: item.githubUrl,
        antigravity: {
          discoveryRoot: `.agents/plugins/${item.slug}`,
        },
      },
      null,
      2
    );
  }
  return JSON.stringify(
    {
      name: item.slug,
      description: item.description,
      source: item.githubUrl,
      antigravity: {
        workspaceRoot: '.agents',
        globalRoot: '~/.gemini/config',
      },
    },
    null,
    2
  );
}

async function fetchRepoMetadata() {
  const headers = { 'User-Agent': 'agy-templates-ryzone-sync' };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  let commit = null;
  let repoStats = { stars: 0, forks: 0, watchers: 0, openIssues: 0, pushedAt: '' };
  try {
    const [cRes, rRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${SOURCE_REPO}/commits/${SOURCE_BRANCH}`, { headers }),
      fetch(`https://api.github.com/repos/${SOURCE_REPO}`, { headers }),
    ]);
    if (cRes.ok) {
      const data = await cRes.json();
      commit = {
        sha: data.sha || '',
        shortSha: (data.sha || '').slice(0, 7),
        date: data.commit?.committer?.date || data.commit?.author?.date || '',
        message: String(data.commit?.message || '').split('\n')[0].slice(0, 120),
      };
    }
    if (rRes.ok) {
      const rd = await rRes.json();
      repoStats = {
        stars: Number(rd.stargazers_count) || 0,
        forks: Number(rd.forks_count) || 0,
        watchers: Number(rd.watchers_count) || 0,
        openIssues: Number(rd.open_issues_count) || 0,
        pushedAt: rd.pushed_at || '',
      };
    }
  } catch {}
  return { commit, repoStats };
}

async function main() {
  const outPublicDir = path.join(APP_ROOT, 'public', 'catalog');
  const manifestPath = path.join(outPublicDir, 'manifest.json');

  let prevManifest = null;
  if (fs.existsSync(manifestPath)) {
    try {
      prevManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {}
  }

  const { commit: latestCommit, repoStats } = await fetchRepoMetadata();
  if (
    IF_CHANGED &&
    latestCommit?.sha &&
    prevManifest?.sourceCommitSha &&
    latestCommit.sha === prevManifest.sourceCommitSha
  ) {
    console.log(
      `[sync] No upstream updates in ${SOURCE_REPO} (commit ${latestCommit.shortSha} unchanged). Skipping rebuild.`
    );
    writeGithubOutput('updated', 'false');
    writeGithubOutput('commit_sha', latestCommit.shortSha);
    return;
  }

  const url = `${RAW_BASE}/docs/components.json`;
  console.log(`[sync] Fetching ${url} ...`);
  const [res, repoFiles] = await Promise.all([
    fetch(url, { headers: { 'User-Agent': 'agy-templates-ryzone-sync' } }),
    fetchRepoFileTree(),
  ]);
  if (!res.ok) {
    throw new Error(`Failed to fetch components.json: HTTP ${res.status}`);
  }
  const raw = await res.json();
  if (repoFiles) {
    console.log(`[sync] Loaded repository tree (${repoFiles.size} paths) for live rawUrl validation.`);
  }

  fs.mkdirSync(outPublicDir, { recursive: true });

  // Load NVIDIA SkillSpector scan cache (Strict Fail-Closed Gate)
  const spCachePath = path.join(APP_ROOT, 'src', 'data', 'skillspector-cache.json');
  let spCache = null;
  if (fs.existsSync(spCachePath)) {
    try {
      spCache = JSON.parse(fs.readFileSync(spCachePath, 'utf8'));
    } catch (err) {
      throw new Error(`Failed to parse skillspector-cache.json: ${err.message}`);
    }
  }
  const spItems = spCache?.items || {};
  const spGateEnabled = Boolean(spCache && Object.keys(spItems).length > 0);
  const spStats = {
    enabled: spGateEnabled,
    scanner: spCache?.scanner || 'NVIDIA SkillSpector',
    version: spCache?.version || 'unknown',
    mode: spCache?.mode || 'static (--no-llm)',
    policy: 'strict',
    scannedAt: spCache?.scannedAt || new Date().toISOString(),
    totalScanned: 0,
    passed: 0,
    cleanZeroFindings: 0,
    passedWithLowFindings: 0,
    blocked: 0,
    blockedByReason: { doNotInstall: 0, mediumRisk: 0, scanError: 0, unscanned: 0 },
    blockedByType: {},
  };

  function evaluateSkillSpector(id) {
    if (!spGateEnabled) {
      return { allowed: true, security: undefined, blockReason: null };
    }
    const entry = spItems[id];
    if (!entry) {
      return { allowed: false, security: undefined, blockReason: 'unscanned' };
    }
    const rec = String(entry.recommendation || 'ERROR').toUpperCase();
    const sev = String(entry.severity || 'UNKNOWN').toUpperCase();
    const score = Number(entry.score);
    const issueCount = Number(entry.issueCount || 0);

    if (rec === 'ERROR' || !Number.isFinite(score) || score < 0) {
      return { allowed: false, security: undefined, blockReason: 'scanError' };
    }
    if (rec === 'DO_NOT_INSTALL') {
      return { allowed: false, security: undefined, blockReason: 'doNotInstall' };
    }
    if (sev !== 'LOW' || score > 25) {
      return { allowed: false, security: undefined, blockReason: 'mediumRisk' };
    }

    const isClean = issueCount === 0 && score === 0;
    const issues = Array.isArray(entry.issues)
      ? entry.issues.slice(0, 6).map((iss) => ({
          id: String(iss.id || ''),
          category: String(iss.category || ''),
          pattern: String(iss.pattern || ''),
          severity: String(iss.severity || 'LOW').toUpperCase(),
          finding: String(iss.finding || '').slice(0, 110),
        }))
      : [];
    return {
      allowed: true,
      blockReason: null,
      security: {
        status: isClean ? 'clean' : 'low',
        score,
        severity: sev,
        recommendation: rec,
        issueCount,
        scannedAt: spStats.scannedAt,
        version: spStats.version,
        ...(issues.length ? { issues } : {}),
      },
    };
  }

  const counts = {};
  const categoriesByType = {};
  const globalCategoryCounts = {};
  const topByType = {};
  const itemsByType = {};
  const searchIndex = [];
  let totalComponents = 0;
  let verifiedRawUrls = 0;
  let externalResolved = 0;
  const unresolvedPaths = [];

  const customComponentsPath = path.join(APP_ROOT, 'src', 'data', 'custom-components.json');
  let customComponents = [];
  if (fs.existsSync(customComponentsPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(customComponentsPath, 'utf8'));
      if (Array.isArray(parsed)) customComponents = parsed;
    } catch (err) {
      console.warn('[sync] Could not parse custom-components.json:', err?.message || err);
    }
  }

  for (const type of TYPES) {
    const sourceList = Array.isArray(raw[type]) ? [...raw[type]] : [];
    if (type === 'plugins' && Array.isArray(raw.componentsMarketplace)) {
      const existingNames = new Set(sourceList.map((x) => x.name));
      for (const mp of raw.componentsMarketplace) {
        if (!existingNames.has(mp.name)) sourceList.push(mp);
      }
    }

    const seenIds = new Set();
    const normalized = [];

    // First-party / curated custom components (e.g. MiraLite skills)
    for (const c of customComponents) {
      if (String(c.type || 'skills').toLowerCase() !== type) continue;
      const slug = cleanSlug(c.slug || c.name, '');
      const category = cleanCategory(c.category || 'general');
      const id = `${type}/${category}/${slug}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      spStats.totalScanned++;
      const gate = evaluateSkillSpector(id);
      if (!gate.allowed) {
        spStats.blocked++;
        spStats.blockedByType[type] = (spStats.blockedByType[type] || 0) + 1;
        if (gate.blockReason && gate.blockReason in spStats.blockedByReason) {
          spStats.blockedByReason[gate.blockReason]++;
        }
        continue;
      }
      spStats.passed++;
      if (gate.security?.status === 'clean') {
        spStats.cleanZeroFindings++;
      } else {
        spStats.passedWithLowFindings++;
      }

      const targets = resolveAntigravityTargets(type, slug);
      const item = {
        id,
        slug,
        name: String(c.name || cleanDisplayName(slug, slug)).trim(),
        type,
        category,
        description: String(c.description || '').trim(),
        downloads: 0,
        author: String(c.author || 'julian-schulte').trim(),
        ...(c.license ? { license: String(c.license).trim() } : {}),
        ...(gate.security ? { security: gate.security } : {}),
        repoPath: `custom/${slug}`,
        rawUrl: String(c.rawUrl || '').trim(),
        githubUrl: String(c.githubUrl || '').trim(),
        ...targets,
      };
      verifiedRawUrls++;
      globalCategoryCounts[category] = (globalCategoryCounts[category] || 0) + 1;
      normalized.push({ ...item, _upstreamRank: 999_999 });
    }

    for (const entry of sourceList) {
      const slug = cleanSlug(entry.name, entry.path);
      const category = cleanCategory(entry.category);
      let id = `${type}/${category}/${slug}`;
      if (seenIds.has(id)) {
        let suffix = 2;
        while (seenIds.has(`${id}-${suffix}`)) suffix++;
        id = `${id}-${suffix}`;
      }
      seenIds.add(id);

      // Enforce Strict NVIDIA SkillSpector fail-closed gate before publishing
      spStats.totalScanned++;
      const gate = evaluateSkillSpector(id);
      if (!gate.allowed) {
        spStats.blocked++;
        spStats.blockedByType[type] = (spStats.blockedByType[type] || 0) + 1;
        if (gate.blockReason && gate.blockReason in spStats.blockedByReason) {
          spStats.blockedByReason[gate.blockReason]++;
        }
        continue;
      }
      spStats.passed++;
      if (gate.security?.status === 'clean') {
        spStats.cleanZeroFindings++;
      } else {
        spStats.passedWithLowFindings++;
      }

      const rawEntryPath = entry.path || `${category}/${slug}`;
      const stdPath = resolveRawRelativePath(type, rawEntryPath);
      const cachePath = resolveDashboardCachePath(type, rawEntryPath);
      const isExternal = Boolean(entry.source && (entry.source.repo || entry.source.url));

      let repoPath = stdPath;
      if (repoFiles) {
        if (!isExternal && repoFiles.has(stdPath)) {
          repoPath = stdPath;
          verifiedRawUrls++;
        } else if (cachePath && repoFiles.has(cachePath)) {
          repoPath = cachePath;
          verifiedRawUrls++;
          externalResolved++;
        } else if (repoFiles.has(stdPath)) {
          repoPath = stdPath;
          verifiedRawUrls++;
        } else {
          unresolvedPaths.push({ type, slug, expected: stdPath, cachePath });
        }
      } else if (isExternal && cachePath) {
        repoPath = cachePath;
        externalResolved++;
      }

      const targets = resolveAntigravityTargets(type, slug);
      const description =
        replaceClaudeWithAntigravity(entry.description) ||
        'Pre-built component adapted for Antigravity and Gemini workspaces.';
      const downloads = Number.isFinite(Number(entry.downloads)) ? Number(entry.downloads) : 0;
      const license = String(entry.license || entry.source?.license || '').trim();

      const item = {
        id,
        slug,
        name: cleanDisplayName(entry.name, slug),
        type,
        category,
        description,
        downloads: 0,
        author: replaceClaudeWithAntigravity(entry.author || ''),
        ...(license ? { license } : {}),
        ...(gate.security ? { security: gate.security } : {}),
        repoPath,
        rawUrl: `${RAW_BASE}/${repoPath}`,
        githubUrl: resolveGithubUrl(stdPath, entry),
        ...targets,
      };
      globalCategoryCounts[category] = (globalCategoryCounts[category] || 0) + 1;
      normalized.push({ ...item, _upstreamRank: downloads });
    }

    normalized.sort((a, b) => b._upstreamRank - a._upstreamRank || a.name.localeCompare(b.name));
    const cleanNormalized = normalized.map(({ _upstreamRank, ...rest }) => rest);

    counts[type] = cleanNormalized.length;
    totalComponents += cleanNormalized.length;
    categoriesByType[type] = Array.from(new Set(cleanNormalized.map((i) => i.category))).sort();
    itemsByType[type] = cleanNormalized;

    fs.writeFileSync(
      path.join(outPublicDir, `${type}.json`),
      JSON.stringify({
        sourceRepo: SOURCE_REPO,
        branch: SOURCE_BRANCH,
        type,
        count: cleanNormalized.length,
        categories: categoriesByType[type],
        items: cleanNormalized,
      })
    );

    topByType[type] = cleanNormalized.slice(0, 24).map((item) => ({
      ...item,
      fileContent: buildFallbackAntigravityFile(item),
    }));

    for (const item of cleanNormalized) {
      searchIndex.push({
        id: item.id,
        slug: item.slug,
        name: item.name,
        type: item.type,
        category: item.category,
        description: item.description.slice(0, 180),
        downloads: 0,
        ...(item.security
          ? {
              security: {
                status: item.security.status,
                score: item.security.score,
                issueCount: item.security.issueCount,
              },
            }
          : {}),
        antigravityKind: item.antigravityKind,
        workspacePath: item.workspacePath,
        globalPath: item.globalPath,
        rawUrl: item.rawUrl,
        githubUrl: item.githubUrl,
      });
    }
  }

  fs.writeFileSync(
    path.join(outPublicDir, 'search-index.json'),
    JSON.stringify({
      sourceRepo: SOURCE_REPO,
      total: searchIndex.length,
      items: searchIndex,
    })
  );

  const topCategories = Object.entries(globalCategoryCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([slug, count]) => ({
      slug,
      name: cleanDisplayName(slug, slug),
      count,
    }));
  const topCategories14 = Object.entries(globalCategoryCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([slug, count]) => ({ slug, count }));
  const totalUniqueCategories = Object.keys(globalCategoryCounts).length;

  const formatCounts = {};
  const licenseCounts = {};
  const allItemsFlat = [];
  for (const t of TYPES) {
    for (const item of itemsByType[t] || []) {
      const k = item.antigravityKind || 'SKILL.md';
      formatCounts[k] = (formatCounts[k] || 0) + 1;
      const lic = (item.license || 'MIT / Upstream').trim() || 'MIT / Upstream';
      licenseCounts[lic] = (licenseCounts[lic] || 0) + 1;
      allItemsFlat.push(item);
    }
  }

  let aiSummariesCount = 0;
  const summariesDir = path.join(outPublicDir, 'summaries');
  if (fs.existsSync(summariesDir)) {
    for (const f of fs.readdirSync(summariesDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const d = JSON.parse(fs.readFileSync(path.join(summariesDir, f), 'utf8'));
        aiSummariesCount += Object.keys(d.items || {}).length;
      } catch {}
    }
  }

  const COLLECTION_ITEM_IDS = new Set([
    'skills/creative-design/frontend-design',
    'skills/creative-design/web-design-guidelines',
    'skills/creative-design/accessibility-auditor',
    'skills/creative-design/ui-design-system',
    'skills/development/senior-frontend',
    'agents/development-team/frontend-developer',
    'skills/development/senior-security',
    'agents/security/security-auditor',
    'hooks/security/security-scanner',
    'hooks/security/file-protection',
    'hooks/security/force-push-blocker',
    'settings/permissions/deny-sensitive-files',
    'skills/development/clean-code',
    'skills/development/code-reviewer',
    'agents/development-tools/test-engineer',
    'commands/testing/generate-tests',
    'commands/utilities/refactor-code',
    'hooks/development-tools/lint-on-save',
    'skills/development/senior-fullstack',
    'skills/development/typescript-pro',
    'skills/web-development/react-best-practices',
    'skills/development/webapp-testing',
    'skills/ai-research/context7-auto-research',
    'mcps/browser_automation/playwright-mcp-server',
    'skills/development/senior-backend',
    'skills/development/senior-architect',
    'agents/database/database-architect',
    'mcps/database/postgresql-integration',
    'commands/documentation/create-architecture-documentation',
    'commands/documentation/generate-api-documentation',
    'skills/development/senior-prompt-engineer',
    'agents/data-ai/ai-engineer',
    'skills/development/skill-creator',
    'mcps/integration/memory-integration',
    'agents/development-tools/context-manager',
    'skills/productivity/humanizer',
    'skills/business-marketing/copywriting',
    'skills/business-marketing/seo-optimizer',
    'skills/business-marketing/content-research-writer',
    'commands/documentation/update-docs',
    'agents/devops-infrastructure/devops-engineer',
    'mcps/integration/github-integration',
    'skills/development/git-commit-helper',
    'hooks/git-workflow/smart-commit',
    'commands/deployment/add-changelog',
    'skills/productivity/debugger',
    'agents/development-tools/error-detective',
    'skills/development/brainstorming',
    'mcps/devtools/chrome-devtools',
  ]);

  const collectionItemsMap = {};
  for (const item of allItemsFlat) {
    if (COLLECTION_ITEM_IDS.has(item.id)) {
      collectionItemsMap[item.id] = {
        id: item.id,
        slug: item.slug,
        name: item.name,
        type: item.type,
        category: item.category,
        description: item.description.slice(0, 180),
        ...(item.security
          ? {
              security: {
                status: item.security.status,
                score: item.security.score,
                issueCount: item.security.issueCount,
              },
            }
          : {}),
        antigravityKind: item.antigravityKind,
        workspacePath: item.workspacePath,
        globalPath: item.globalPath,
        rawUrl: item.rawUrl,
        githubUrl: item.githubUrl,
      };
    }
  }

  fs.writeFileSync(
    path.join(APP_ROOT, 'src', 'data', 'catalog-stats.json'),
    JSON.stringify(
      {
        totalUniqueCategories,
        aiSummariesCount,
        security: spStats,
        topCategories: topCategories14,
        formats: Object.entries(formatCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([kind, count]) => ({ kind, count })),
        licenses: Object.entries(licenseCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([name, count]) => ({ name, count })),
        collectionItems: collectionItemsMap,
      },
      null,
      2,
    ),
  );

  fs.writeFileSync(
    path.join(outPublicDir, 'security-report.json'),
    JSON.stringify(spStats, null, 2),
  );

  const syncedAt = new Date().toISOString();
  const manifest = {
    brand: 'AGY TEMPLATES',
    sourceRepo: SOURCE_REPO,
    sourceBranch: SOURCE_BRANCH,
    sourceRepoUrl: `https://github.com/${SOURCE_REPO}`,
    upstreamSiteUrl: 'https://www.aitmpl.com/',
    upstreamRepoUrl: 'https://github.com/davila7/claude-code-templates',
    deployRepoUrl: 'https://github.com/julian-schulte/agytmpl.git',
    targetSite: 'ryzone.de',
    syncedAt,
    sourceCommitSha: latestCommit?.sha || prevManifest?.sourceCommitSha || '',
    sourceCommitShort: latestCommit?.shortSha || prevManifest?.sourceCommitShort || '',
    sourceCommitDate: latestCommit?.date || prevManifest?.sourceCommitDate || '',
    repoStats,
    cronSchedule: '0 2 * * * (Europe/Berlin)',
    totalComponents,
    totalUniqueCategories,
    counts,
    quality: {
      treeValidated: Boolean(repoFiles),
      verifiedRawUrls,
      externalResolved,
      unresolvedRawUrls: unresolvedPaths.length,
    },
    security: spStats,
    endpoints: {
      manifest: '/catalog/manifest.json',
      searchIndex: '/catalog/search-index.json',
      byType: Object.fromEntries(TYPES.map((t) => [t, `/catalog/${t}.json`])),
    },
  };

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  const snapshotPath = path.join(APP_ROOT, 'src', 'data', 'fork-snapshot.json');
  fs.writeFileSync(
    snapshotPath,
    JSON.stringify(
      {
        manifest,
        categoriesByType,
        topCategories,
        topByType,
      },
      null,
      2
    )
  );

  const openapi = {
    openapi: '3.1.0',
    info: {
      title: 'AGY TEMPLATES Catalog API',
      version: '1.2.0',
      description: `Static JSON catalog synced from https://github.com/${SOURCE_REPO} and converted for Antigravity & Gemini.`,
      license: {
        name: 'MIT',
        url: 'https://github.com/davila7/claude-code-templates/blob/main/LICENSE',
      },
    },
    servers: [{ url: SITE_ORIGIN }],
    paths: {
      '/catalog/manifest.json': {
        get: { summary: 'Get sync timestamp, commit hash and counts by type', responses: { '200': { description: 'Catalog manifest' } } },
      },
      '/catalog/search-index.json': {
        get: { summary: 'Get lightweight search index for all Antigravity components', responses: { '200': { description: 'Search index' } } },
      },
      '/catalog/{type}.json': {
        get: {
          summary: 'Get all Antigravity components of a given type',
          parameters: [{ name: 'type', in: 'path', required: true, schema: { type: 'string', enum: TYPES } }],
          responses: { '200': { description: 'Component list' } },
        },
      },
    },
  };
  fs.writeFileSync(path.join(APP_ROOT, 'public', 'openapi.json'), JSON.stringify(openapi, null, 2));

  // Generate llmstxt.org compliant /llms.txt (curated index) and /llms-full.txt (complete 2,175+ component directory)
  const typeTitles = {
    skills: 'Skills',
    agents: 'Agents',
    commands: 'Commands',
    settings: 'Settings',
    hooks: 'Hooks',
    mcps: 'MCP Servers',
    mods: 'Mods',
    plugins: 'Plugins',
  };
  const escapeXml = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  const shortLine = (s, max = 140) => {
    const clean = String(s || '').replace(/\s+/g, ' ').trim();
    return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean;
  };

  const featuredSkills = (itemsByType.skills || []).slice(0, 60);
  const featuredAgents = (itemsByType.agents || []).slice(0, 20);
  const featuredMcps = (itemsByType.mcps || []).slice(0, 15);

  const llmsLines = [
    '# AGY TEMPLATES',
    '',
    `> Open component registry of ${totalComponents.toLocaleString('en-US')} Antigravity & Gemini-ready skills, agents, workflow commands, hooks, MCP servers, settings, mods, and plugins hosted at ${SITE_ORIGIN}.`,
    '',
    `Last synced: ${syncedAt} (commit \`${manifest.sourceCommitShort || 'main'}\` from https://github.com/${SOURCE_REPO}).`,
    '',
    '## Quick Install',
    '- CLI (macOS, Windows, Linux): `npx agytmpl add <type>/<slug>` (add `--global` for `~/.gemini/config/`)',
    '- Deep Link: `antigravity://open?prompt=...` (available via the "Open in Antigravity" button on every component page)',
    '- Native paths: Workspace `.agents/skills/<slug>/SKILL.md` | Global `~/.gemini/config/skills/<slug>/SKILL.md`',
    '',
    '## Browse Hubs',
    ...TYPES.map(
      (t) => `- [${typeTitles[t]} (${counts[t] || 0})](${SITE_ORIGIN}/${t}): Browse all ${counts[t] || 0} Antigravity ${typeTitles[t].toLowerCase()}.`,
    ),
    `- [Curated Collections](${SITE_ORIGIN}/collections): Harmonious multi-skill workflow stacks installable in one script.`,
    `- [NVIDIA SkillSpector Security Gate](${SITE_ORIGIN}/security): Strict fail-closed scanning policy (${spStats.passed} verified, ${spStats.blocked} blocked).`,
    `- [Registry Statistics](${SITE_ORIGIN}/stats): Live anonymous usage telemetry and complete catalog breakdown.`,
    `- [Complete Component Directory (llms-full.txt)](${SITE_ORIGIN}/llms-full.txt): Full markdown index of all ${totalComponents} components with direct URLs and descriptions.`,
    '',
    '## Popular Antigravity Skills',
    ...featuredSkills.map(
      (s) =>
        `- [${s.name}](${SITE_ORIGIN}/skills/${encodeURIComponent(s.slug)}) (\`${s.category}\`): ${shortLine(s.description, 150)}`,
    ),
    '',
    '## Popular Agents',
    ...featuredAgents.map(
      (a) =>
        `- [${a.name}](${SITE_ORIGIN}/agents/${encodeURIComponent(a.slug)}) (\`${a.category}\`): ${shortLine(a.description, 140)}`,
    ),
    '',
    '## Popular MCP Servers',
    ...featuredMcps.map(
      (m) =>
        `- [${m.name}](${SITE_ORIGIN}/mcps/${encodeURIComponent(m.slug)}) (\`${m.category}\`): ${shortLine(m.description, 140)}`,
    ),
    '',
    '## Browse by Category',
    `- [All ${totalUniqueCategories} Categories](${SITE_ORIGIN}/categories): Topic directory across all component types.`,
    ...Object.entries(globalCategoryCounts)
      .filter(([, count]) => count >= 15)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([slug, count]) => `- [${cleanDisplayName(slug, slug)}](${SITE_ORIGIN}/categories/${encodeURIComponent(slug)}): ${count} verified components`),
    '',
    '## Machine-Readable Catalog API',
    `- [Catalog Manifest](${SITE_ORIGIN}/catalog/manifest.json): Sync timestamp, commit hash, quality stats, and counts by type.`,
    `- [Full Search Index](${SITE_ORIGIN}/catalog/search-index.json): Lightweight JSON array of all ${totalComponents} components.`,
    ...TYPES.map(
      (t) => `- [${typeTitles[t]} JSON Shard](${SITE_ORIGIN}/catalog/${t}.json): Complete metadata for all ${counts[t] || 0} ${typeTitles[t].toLowerCase()}.`,
    ),
    `- [OpenAPI 3.1 Spec](${SITE_ORIGIN}/openapi.json)`,
    `- [Sitemap XML](${SITE_ORIGIN}/sitemap.xml)`,
    '',
    '## Attribution & Licenses',
    `- Website: ${SITE_ORIGIN} (Part of https://ryzone.de)`,
    `- Data Repository: https://github.com/${SOURCE_REPO}`,
    '- Website Repository: https://github.com/julian-schulte/agytmpl',
    '- Upstream Credit: https://github.com/davila7/claude-code-templates (MIT License, Copyright (c) 2025 Daniel (San) Ávila) / https://www.aitmpl.com/',
    `- License Overview: ${SITE_ORIGIN}/licenses and ${SITE_ORIGIN}/LICENSE.txt`,
    '',
  ];
  fs.writeFileSync(path.join(APP_ROOT, 'public', 'llms.txt'), llmsLines.join('\n'), 'utf8');

  const llmsFullLines = [
    '# AGY TEMPLATES — Full Component Directory',
    '',
    `> Complete index of all ${totalComponents.toLocaleString('en-US')} Antigravity & Gemini components at ${SITE_ORIGIN} (synced ${syncedAt}).`,
    '',
    'Install any component via `npx agytmpl add <type>/<slug>` or open its direct page URL below.',
    '',
  ];
  for (const t of TYPES) {
    const list = itemsByType[t] || [];
    llmsFullLines.push(`## ${typeTitles[t]} (${list.length})`, '');
    for (const item of list) {
      llmsFullLines.push(
        `- [${item.name}](${SITE_ORIGIN}/${t}/${encodeURIComponent(item.slug)}) | \`${item.category}\` | \`${item.antigravityKind}\` — ${shortLine(item.description, 160)}`,
      );
    }
    llmsFullLines.push('');
  }
  fs.writeFileSync(path.join(APP_ROOT, 'public', 'llms-full.txt'), llmsFullLines.join('\n'), 'utf8');

  // Generate sitemap.xml covering Home, all 8 category hubs, /licenses, and every shareable component URL
  const lastmodDate = syncedAt.slice(0, 10);
  const sitemapEntries = [
    { loc: `${SITE_ORIGIN}/`, priority: '1.0', changefreq: 'daily' },
    ...TYPES.map((t) => ({ loc: `${SITE_ORIGIN}/${t}`, priority: '0.9', changefreq: 'daily' })),
    { loc: `${SITE_ORIGIN}/categories`, priority: '0.9', changefreq: 'daily' },
    ...Object.entries(globalCategoryCounts)
      .filter(([, count]) => count >= 15)
      .sort((a, b) => b[1] - a[1])
      .map(([slug]) => ({
        loc: `${SITE_ORIGIN}/categories/${encodeURIComponent(slug)}`,
        priority: '0.85',
        changefreq: 'weekly',
      })),
    { loc: `${SITE_ORIGIN}/collections`, priority: '0.9', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/security`, priority: '0.8', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/stats`, priority: '0.7', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/licenses`, priority: '0.4', changefreq: 'monthly' },
  ];
  const seenSitemapLocs = new Set(sitemapEntries.map((e) => e.loc));
  for (const t of TYPES) {
    for (const item of itemsByType[t] || []) {
      const loc = `${SITE_ORIGIN}/${t}/${encodeURIComponent(item.slug)}`;
      if (seenSitemapLocs.has(loc)) continue;
      seenSitemapLocs.add(loc);
      sitemapEntries.push({
        loc,
        priority: t === 'skills' ? '0.8' : '0.7',
        changefreq: 'weekly',
      });
    }
  }
  const sitemapXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    sitemapEntries
      .map(
        (e) =>
          `  <url><loc>${escapeXml(e.loc)}</loc><lastmod>${lastmodDate}</lastmod><changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`,
      )
      .join('\n') +
    '\n</urlset>\n';
  fs.writeFileSync(path.join(APP_ROOT, 'public', 'sitemap.xml'), sitemapXml, 'utf8');

  writeGithubOutput('updated', 'true');
  writeGithubOutput('commit_sha', manifest.sourceCommitShort || 'synced');
  writeGithubOutput('synced_at', syncedAt);

  console.log(
    `[sync] Synced ${totalComponents} verified Antigravity/Gemini components from ${SOURCE_REPO} (${manifest.sourceCommitShort || 'head'}) at ${syncedAt}`
  );
  if (spGateEnabled) {
    console.log(
      `[sync] NVIDIA SkillSpector Strict Gate (v${spStats.version}): ${spStats.passed}/${spStats.totalScanned} passed (${spStats.cleanZeroFindings} zero-findings, ${spStats.passedWithLowFindings} low-findings), ${spStats.blocked} blocked.`
    );
  }
  if (repoFiles) {
    console.log(
      `[sync] Quality gate: ${verifiedRawUrls}/${totalComponents} rawUrls verified (${externalResolved} external skills resolved via content cache, ${unresolvedPaths.length} unresolved).`
    );
    if (unresolvedPaths.length > 0) {
      console.warn(
        `[sync] WARNING: ${unresolvedPaths.length} component(s) have unresolved rawUrls:`,
        unresolvedPaths.slice(0, 15).map((u) => `${u.type}/${u.slug} -> ${u.expected}`)
      );
      const failureRatio = unresolvedPaths.length / Math.max(totalComponents, 1);
      if (STRICT_GATE || failureRatio > 0.05) {
        throw new Error(
          `Quality gate failed: ${unresolvedPaths.length}/${totalComponents} component rawUrls could not be verified against ${SOURCE_REPO}.`
        );
      }
    }
  }
}

main().catch((err) => {
  console.error('[sync] ERROR:', err);
  process.exit(1);
});
