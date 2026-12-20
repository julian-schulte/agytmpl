import { escapeHtml } from './type-icons';

export interface ParsedFrontmatter {
  meta: Record<string, string>;
  body: string;
}

export function parseFrontmatter(raw: string): ParsedFrontmatter {
  const normalized = String(raw || '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { meta: {}, body: normalized };

  const meta: Record<string, string> = {};
  const lines = match[1].split('\n');
  let activeKey: string | null = null;
  let blockLines: string[] = [];

  const flushBlock = () => {
    if (activeKey && blockLines.length) {
      meta[activeKey] = blockLines.join(' ').trim();
    }
    activeKey = null;
    blockLines = [];
  };

  for (const line of lines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      flushBlock();
      const key = kv[1].trim();
      const val = kv[2].trim();
      if (val === '>' || val === '>-' || val === '|' || val === '|-') {
        activeKey = key;
      } else {
        meta[key] = val.replace(/^['"]|['"]$/g, '');
      }
    } else if (activeKey && /^\s+/.test(line)) {
      blockLines.push(line.trim());
    }
  }
  flushBlock();

  return {
    meta,
    body: normalized.slice(match[0].length),
  };
}

function sanitizeHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.href;
    } catch {
      return null;
    }
  }
  if (/^#[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  return null;
}

function renderInline(text: string): string {
  const codePlaceholders: string[] = [];
  const withCodeTokens = text.replace(/`([^`]+)`/g, (_, code: string) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  let out = escapeHtml(withCodeTokens);

  // Links [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) => {
    const safe = sanitizeHref(url);
    if (!safe) return label;
    const isExternal = /^https?:\/\//i.test(safe);
    return isExternal
      ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`
      : `<a href="${escapeHtml(safe)}">${label}</a>`;
  });

  // Bold + italic / bold / italic / strikethrough
  out = out
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idxStr: string) => codePlaceholders[Number(idxStr)] || '');
  return out;
}

function renderTable(lines: string[]): string {
  const parseCells = (row: string) =>
    row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  const headers = parseCells(lines[0]);
  const rows = lines.slice(2).map(parseCells);

  return (
    '<div class="agy-prose-table-wrap"><table class="agy-prose-table">' +
    '<thead><tr>' +
    headers.map((h) => `<th>${renderInline(h)}</th>`).join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (cols) =>
          '<tr>' +
          headers.map((_, idx) => `<td>${renderInline(cols[idx] || '')}</td>`).join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table></div>'
  );
}

export function renderStyledMarkdown(raw: string): string {
  const { meta, body } = parseFrontmatter(raw);
  const blocks: string[] = [];

  // Render clean YAML frontmatter bar if present
  const metaKeys = Object.keys(meta).filter((k) => meta[k] && k !== 'description');
  if (metaKeys.length > 0) {
    const pills = metaKeys
      .slice(0, 6)
      .map(
        (k) =>
          `<span class="agy-fm-chip"><span class="agy-fm-key">${escapeHtml(k)}:</span> <span class="agy-fm-val">${escapeHtml(meta[k])}</span></span>`,
      )
      .join('');
    blocks.push(`<div class="agy-fm-bar">${pills}</div>`);
  }

  const lines = body.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```([A-Za-z0-9_+-]*)\s*$/);
    if (fence) {
      const lang = fence[1] || 'text';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const codeText = codeLines.join('\n');
      blocks.push(
        `<div class="agy-code-block">` +
          `<div class="agy-code-head">` +
          `<span class="agy-code-lang">${escapeHtml(lang)}</span>` +
          `<button type="button" class="agy-code-copy" data-copy-codeblock="true">Copy</button>` +
          `</div>` +
          `<pre><code>${escapeHtml(codeText)}</code></pre>` +
          `</div>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push('<hr />');
      i++;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (heading) {
      const level = Math.min(4, Math.max(1, heading[1].length));
      blocks.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const tableLines: string[] = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        tableLines.push(lines[i]);
        i++;
      }
      blocks.push(renderTable(tableLines));
      continue;
    }

    // Blockquote / GitHub Callout
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const firstLine = quoteLines[0] || '';
      const calloutMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      if (calloutMatch) {
        const kind = calloutMatch[1].toUpperCase();
        const rest = [calloutMatch[2], ...quoteLines.slice(1)].filter(Boolean).join(' ');
        blocks.push(
          `<div class="agy-callout agy-callout-${kind.toLowerCase()}">` +
            `<div class="agy-callout-title">${escapeHtml(kind)}</div>` +
            `<p>${renderInline(rest)}</p>` +
            `</div>`,
        );
      } else {
        blocks.push(`<blockquote><p>${quoteLines.map(renderInline).join('<br />')}</p></blockquote>`);
      }
      continue;
    }

    // Unordered list (including task checkboxes)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      let isTaskList = false;
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*+]\s+/, '');
        const task = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (task) {
          isTaskList = true;
          const checked = task[1].toLowerCase() === 'x';
          items.push(
            `<li class="agy-task-item${checked ? ' is-checked' : ''}">` +
              `<span class="agy-task-box" aria-hidden="true">${checked ? '✓' : ''}</span>` +
              `<span>${renderInline(task[2])}</span>` +
              `</li>`,
          );
        } else {
          items.push(`<li>${renderInline(rawItem)}</li>`);
        }
        i++;
      }
      blocks.push(`<ul class="${isTaskList ? 'agy-task-list' : ''}">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i++;
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (gather until blank line or block start)
    const paraLines: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|```|\s*[-*+]\s+|\s*\d+\.\s+|\s*>\s?|\s*(?:---+|\*\*\*+|___+)\s*$)/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p>${renderInline(paraLines.join(' '))}</p>`);
  }

  return `<div class="agy-prose">${blocks.join('')}</div>`;
}

export function renderStyledJsonView(raw: string, antigravityKind: string): string {
  try {
    const parsed = JSON.parse(raw);
    const topKeys = Object.keys(parsed || {});
    const pills = topKeys
      .slice(0, 8)
      .map(
        (k) =>
          `<span class="agy-fm-chip"><span class="agy-fm-key">key:</span> <span class="agy-fm-val">${escapeHtml(k)}</span></span>`,
      )
      .join('');
    const pretty = JSON.stringify(parsed, null, 2);
    return (
      `<div class="agy-prose">` +
      (pills ? `<div class="agy-fm-bar">${pills}</div>` : '') +
      `<div class="agy-code-block">` +
      `<div class="agy-code-head">` +
      `<span class="agy-code-lang">${escapeHtml(antigravityKind)} (JSON)</span>` +
      `<button type="button" class="agy-code-copy" data-copy-codeblock="true">Copy</button>` +
      `</div>` +
      `<pre><code>${escapeHtml(pretty)}</code></pre>` +
      `</div>` +
      `</div>`
    );
  } catch {
    return renderStyledMarkdown('```json\n' + raw + '\n```');
  }
}
