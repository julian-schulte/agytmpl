#!/usr/bin/env node
/**
 * Incremental Gemini AI Summary Generator for AGY TEMPLATES (ryzone.de)
 *
 * Pre-generates high-quality structured summaries for components in public/catalog/<type>.json
 * and saves them statically into public/catalog/summaries/<type>.json (100% static hosting).
 *
 * Features:
 * - Hash-based incremental caching: only new or changed components call the Gemini API.
 * - Native Gemini JSON schema output: guarantees clean { outcome, useCases, requirements, workflow }.
 * - Automatic 429/5xx exponential backoff retry & periodic disk checkpoints every 15 items.
 * - Zero external dependencies (Node 18+ built-in fetch & crypto).
 *
 * Usage:
 *   GEMINI_API_KEY=... node scripts/generate-ai-summaries.mjs
 *   node scripts/generate-ai-summaries.mjs --type skills --limit 50
 *   node scripts/generate-ai-summaries.mjs --force
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const CATALOG_DIR = path.join(APP_ROOT, 'public', 'catalog');
const SUMMARIES_DIR = path.join(CATALOG_DIR, 'summaries');

const ALL_TYPES = ['skills', 'agents', 'commands', 'settings', 'hooks', 'mcps', 'mods', 'plugins'];

function loadLocalEnv() {
  for (const envPath of [path.join(APP_ROOT, '.env'), path.resolve(APP_ROOT, '..', '.env')]) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, key, val] = m;
      if (!process.env[key]) {
        process.env[key] = val.replace(/^['"]|['"]$/g, '').trim();
      }
    }
  }
}

function parseArgs(argv) {
  const opts = {
    types: [...ALL_TYPES],
    limit: Infinity,
    concurrency: 4,
    force: false,
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--type' && argv[i + 1]) {
      const list = argv[++i]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => ALL_TYPES.includes(s));
      if (list.length) opts.types = list;
    } else if (a === '--limit' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) opts.limit = Math.floor(n);
    } else if (a === '--concurrency' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1 && n <= 12) opts.concurrency = Math.floor(n);
    } else if (a === '--model' && argv[i + 1]) {
      opts.model = argv[++i].trim();
    } else if (a === '--force') {
      opts.force = true;
    }
  }
  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeContentHash(comp, snippet) {
  return crypto
    .createHash('sha256')
    .update(`${comp.name}|${comp.description}|${comp.rawUrl || ''}|${snippet}`)
    .digest('hex')
    .slice(0, 12);
}

async function fetchComponentSnippet(comp) {
  if (!comp.rawUrl || !comp.rawUrl.startsWith('https://raw.githubusercontent.com/julian-schulte/antigravity-templates/')) {
    return comp.description || '';
  }
  try {
    const res = await fetch(comp.rawUrl, { headers: { 'User-Agent': 'agy-templates-summary-gen' } });
    if (!res.ok) return comp.description || '';
    const raw = await res.text();
    if (comp.rawUrl.includes('/dashboard/public/component-content/')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.content === 'string') return parsed.content.slice(0, 5000);
      } catch {
        // fall through
      }
    }
    return raw.slice(0, 5000);
  } catch {
    return comp.description || '';
  }
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    outcome: {
      type: 'STRING',
      description: '1 to 2 clear, concrete sentences explaining what this component produces or solves for the developer. Never start with "Use when".',
    },
    useCases: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: '2 to 4 concrete, complete-sentence developer scenarios where this component saves time. No single-word fragments.',
    },
    requirements: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: '1 to 4 concrete prerequisites (API keys, env vars, runtimes like Python/Node/Docker, CLI tools). If none are needed, return ["No external dependencies — works out of the box in Antigravity."].',
    },
    workflow: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: '2 to 4 concise action steps explaining how the component operates under the hood.',
    },
  },
  required: ['outcome', 'useCases', 'requirements', 'workflow'],
};

async function callGemini(apiKey, model, comp, snippet) {
  const prompt = [
    'You summarize developer components for AGY TEMPLATES (an Antigravity & Gemini component registry).',
    'Write crisp, practical, developer-friendly English.',
    'Rules:',
    '- NEVER copy-paste the raw description verbatim.',
    '- NEVER mention Claude or Anthropic (always say Antigravity or Gemini if referring to the agent).',
    '- NEVER list file install paths (those are shown separately below).',
    '- Every bullet in useCases, requirements, and workflow must be a clear, self-contained phrase or sentence (no 1-word fragments or raw markdown headings like "Steps" or "When to use").',
    '',
    `Component Name: ${comp.name}`,
    `Type: ${comp.type} (${comp.antigravityKind})`,
    `Category: ${comp.category}`,
    `Catalog Description: ${comp.description}`,
    '',
    'Component Source Excerpt:',
    snippet,
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 520,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    });

    if (res.status === 429 || res.status >= 500) {
      const waitMs = Math.min(30000, 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 500));
      console.warn(`[ai-summary] HTTP ${res.status} for ${comp.id}, retrying in ${waitMs}ms...`);
      await sleep(waitMs);
      continue;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) throw new Error('Empty Gemini response');

    const parsed = JSON.parse(rawJson);
    const cleanArr = (arr, max) =>
      Array.isArray(arr)
        ? arr
            .map((x) => String(x || '').replace(/\s+/g, ' ').trim())
            .filter((x) => x.length >= 6)
            .slice(0, max)
        : [];

    return {
      outcome: String(parsed.outcome || '').replace(/\s+/g, ' ').trim(),
      useCases: cleanArr(parsed.useCases, 4),
      requirements: cleanArr(parsed.requirements, 4),
      workflow: cleanArr(parsed.workflow, 4),
    };
  }
  throw new Error('Exhausted Gemini retries');
}

function readExistingSummaryShard(type) {
  const filePath = path.join(SUMMARIES_DIR, `${type}.json`);
  if (!fs.existsSync(filePath)) return { model: '', generatedAt: '', items: {} };
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (data && typeof data.items === 'object') return data;
  } catch {
    // start fresh
  }
  return { model: '', generatedAt: '', items: {} };
}

function writeSummaryShard(type, model, items) {
  fs.mkdirSync(SUMMARIES_DIR, { recursive: true });
  const filePath = path.join(SUMMARIES_DIR, `${type}.json`);
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      model,
      generatedAt: new Date().toISOString(),
      count: Object.keys(items).length,
      items,
    }),
  );
}

async function main() {
  loadLocalEnv();
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';

  if (!apiKey) {
    console.log(
      '[ai-summary] GEMINI_API_KEY not set — skipping Gemini pre-generation (local smart fallback remains active).',
    );
    return;
  }

  let totalGenerated = 0;
  let totalSkipped = 0;
  let totalErrors = 0;

  for (const type of opts.types) {
    if (totalGenerated >= opts.limit) break;

    const shardPath = path.join(CATALOG_DIR, `${type}.json`);
    if (!fs.existsSync(shardPath)) continue;

    const shard = JSON.parse(fs.readFileSync(shardPath, 'utf8'));
    const catalogItems = Array.isArray(shard.items) ? shard.items : [];
    const existing = readExistingSummaryShard(type);
    const outItems = { ...(existing.items || {}) };

    // Remove stale IDs no longer in catalog
    const activeIds = new Set(catalogItems.map((c) => c.id));
    for (const oldId of Object.keys(outItems)) {
      if (!activeIds.has(oldId)) delete outItems[oldId];
    }

    const queue = [];
    for (const comp of catalogItems) {
      if (queue.length + totalGenerated >= opts.limit) break;
      const prev = outItems[comp.id];
      if (!opts.force && prev && prev.outcome && Array.isArray(prev.useCases) && prev.useCases.length) {
        totalSkipped++;
        continue;
      }
      queue.push(comp);
    }

    if (!queue.length) {
      console.log(`[ai-summary] ${type}: all ${catalogItems.length} entries already cached.`);
      continue;
    }

    console.log(`[ai-summary] ${type}: generating ${queue.length} summaries with ${opts.model} ...`);

    let cursor = 0;
    let sinceSave = 0;

    async function worker() {
      while (cursor < queue.length) {
        const idx = cursor++;
        const comp = queue[idx];
        try {
          const snippet = await fetchComponentSnippet(comp);
          const hash = computeContentHash(comp, snippet);
          const prev = outItems[comp.id];
          if (!opts.force && prev && prev.hash === hash) {
            totalSkipped++;
            continue;
          }
          const summary = await callGemini(apiKey, opts.model, comp, snippet);
          outItems[comp.id] = { hash, ...summary };
          totalGenerated++;
          sinceSave++;

          if (sinceSave >= 15) {
            sinceSave = 0;
            writeSummaryShard(type, opts.model, outItems);
            console.log(`[ai-summary] ${type}: checkpoint saved (${totalGenerated} generated so far)`);
          }
        } catch (err) {
          totalErrors++;
          console.warn(`[ai-summary] Failed ${comp.id}: ${err?.message || err}`);
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(opts.concurrency, queue.length) }, () => worker()));
    writeSummaryShard(type, opts.model, outItems);
    console.log(`[ai-summary] ${type}: saved ${Object.keys(outItems).length} summaries.`);
  }

  console.log(
    `[ai-summary] Done: ${totalGenerated} generated, ${totalSkipped} cached/skipped, ${totalErrors} errors.`,
  );
}

main().catch((err) => {
  console.error('[ai-summary] Fatal error:', err);
  process.exit(1);
});
