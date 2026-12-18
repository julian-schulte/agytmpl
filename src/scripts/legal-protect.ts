function decodeProtected(encoded: string): string {
  try {
    const b64 = encoded.split('').reverse().join('');
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function drawAddressCanvas(canvas: HTMLCanvasElement) {
  const payload = canvas.dataset.protectedAddress;
  if (!payload) return;

  let lines: string[] = [];
  try {
    const parsed = JSON.parse(decodeProtected(payload));
    if (Array.isArray(parsed)) lines = parsed.filter((l): l is string => typeof l === 'string' && l.length > 0);
  } catch {
    return;
  }
  if (!lines.length) return;

  const styles = window.getComputedStyle(document.documentElement);
  const primaryInk = styles.getPropertyValue('--color-text-primary').trim() || '#ffffff';
  const secondaryInk = styles.getPropertyValue('--color-text-secondary').trim() || '#c4cac4';
  const isInline = canvas.dataset.layout === 'inline';

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontSize = 13;
  const lineHeight = 22;
  const fontFamily = '"Inter", system-ui, -apple-system, sans-serif';
  const boldFont = `600 ${fontSize}px ${fontFamily}`;
  const normalFont = `400 ${fontSize}px ${fontFamily}`;

  const renderLines = isInline ? [lines.join(', ')] : lines;

  let maxWidth = 220;
  renderLines.forEach((line, idx) => {
    ctx.font = !isInline && idx === 0 ? boldFont : normalFont;
    const measured = Math.ceil(ctx.measureText(line).width) + 4;
    if (measured > maxWidth) maxWidth = measured;
  });

  const cssWidth = Math.min(maxWidth, 680);
  const cssHeight = renderLines.length * lineHeight + 2;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);

  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  canvas.width = Math.ceil(cssWidth * dpr);
  canvas.height = Math.ceil(cssHeight * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.textBaseline = 'middle';

  renderLines.forEach((line, idx) => {
    ctx.font = !isInline && idx === 0 ? boldFont : normalFont;
    ctx.fillStyle = !isInline && idx === 0 ? primaryInk : secondaryInk;
    ctx.fillText(line, 0, idx * lineHeight + lineHeight / 2);
  });
}

function redrawAllCanvases() {
  document
    .querySelectorAll<HTMLCanvasElement>('canvas[data-protected-address]')
    .forEach(drawAddressCanvas);
}

(function initLegalProtection() {
  redrawAllCanvases();

  if ('fonts' in document) {
    document.fonts.ready.then(redrawAllCanvases).catch(() => {});
  }

  const themeObserver = new MutationObserver(() => {
    redrawAllCanvases();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest<HTMLButtonElement>('[data-protected-email]');
    if (!btn) return;
    const encoded = btn.dataset.protectedEmail;
    if (!encoded) return;
    const email = decodeProtected(encoded);
    if (!email) return;

    const link = document.createElement('a');
    link.href = `mailto:${email}`;
    link.textContent = email;
    link.className = 'font-ui-mono text-[12.5px] underline text-[var(--ry-green)] hover:opacity-80';
    btn.replaceWith(link);
  });
})();
