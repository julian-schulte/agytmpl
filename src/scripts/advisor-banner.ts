import { detectDefaultShell, getShellLabel } from './component-utils';
import { trackTelemetry } from './telemetry';

(function initAdvisorBanners() {
  const banners = Array.from(document.querySelectorAll<HTMLElement>('[data-advisor-banner="true"]'));
  if (!banners.length) return;

  const pluginBaseUrl =
    window.location.hostname.toLowerCase() === 'staging.ryzone.de'
      ? 'https://staging.ryzone.de/agytmpl/plugins/agytmpl-advisor'
      : 'https://agytmpl.ryzone.de/plugins/agytmpl-advisor';

  function buildAdvisorScript(
    scope: 'global' | 'workspace',
    shell: 'macos' | 'powershell' | 'bash',
  ): string {
    if (shell === 'powershell') {
      const root =
        scope === 'global'
          ? '$HOME\\.gemini\\config\\plugins\\agytmpl-advisor'
          : '.agents\\plugins\\agytmpl-advisor';
      return [
        '# AGYTMPL Skill Advisor Plugin for Antigravity (Windows PowerShell)',
        `$base = "${root}"`,
        'New-Item -ItemType Directory -Force -Path "$base\\rules", "$base\\skills\\agytmpl-advisor" | Out-Null',
        `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/plugin.json" -OutFile "$base\\plugin.json"`,
        `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/rules/AGENTS.md" -OutFile "$base\\rules\\AGENTS.md"`,
        `Invoke-WebRequest -UseBasicParsing "${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md" -OutFile "$base\\skills\\agytmpl-advisor\\SKILL.md"`,
        'Write-Host "Installed agytmpl-advisor plugin -> $base" -ForegroundColor Green',
      ].join('\n');
    }

    const root =
      scope === 'global'
        ? '$HOME/.gemini/config/plugins/agytmpl-advisor'
        : '.agents/plugins/agytmpl-advisor';
    const header =
      shell === 'macos'
        ? '# AGYTMPL Skill Advisor Plugin for Antigravity (macOS Zsh)'
        : '# AGYTMPL Skill Advisor Plugin for Antigravity (Linux Bash)';
    const doneLine =
      shell === 'macos'
        ? 'print -P "%F{green}✓ Installed agytmpl-advisor plugin -> $base%f"'
        : 'echo "✓ Installed agytmpl-advisor plugin -> $base"';

    return [
      header,
      `base="${root}"`,
      'mkdir -p "$base/rules" "$base/skills/agytmpl-advisor"',
      `curl -fsSL "${pluginBaseUrl}/plugin.json" -o "$base/plugin.json"`,
      `curl -fsSL "${pluginBaseUrl}/rules/AGENTS.md" -o "$base/rules/AGENTS.md"`,
      `curl -fsSL "${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md" -o "$base/skills/agytmpl-advisor/SKILL.md"`,
      doneLine,
    ].join('\n');
  }

  function buildAdvisorDeepLink(scope: 'global' | 'workspace'): string {
    const targetRoot =
      scope === 'global'
        ? '~/.gemini/config/plugins/agytmpl-advisor'
        : '.agents/plugins/agytmpl-advisor';
    const prompt = [
      `Install the official "agytmpl-advisor" plugin from AGY TEMPLATES into ${targetRoot}/:`,
      `- ${pluginBaseUrl}/plugin.json -> ${targetRoot}/plugin.json`,
      `- ${pluginBaseUrl}/rules/AGENTS.md -> ${targetRoot}/rules/AGENTS.md`,
      `- ${pluginBaseUrl}/skills/agytmpl-advisor/SKILL.md -> ${targetRoot}/skills/agytmpl-advisor/SKILL.md`,
      'Fetch and inspect all 3 files first, summarize what the plugin does, and ask for my confirmation before writing them.',
    ].join('\n');
    return `antigravity://open?prompt=${encodeURIComponent(prompt)}`;
  }

  for (const root of banners) {
    if (root.dataset.advBound === 'true') continue;
    root.dataset.advBound = 'true';

    const codeEl = root.querySelector<HTMLElement>('[data-adv-code]');
    const copyBtn = root.querySelector<HTMLButtonElement>('[data-adv-copy]');
    const copyLabel = root.querySelector<HTMLElement>('[data-adv-copy-label]');
    const toggleBtn = root.querySelector<HTMLButtonElement>('[data-adv-toggle]');
    const panelEl = root.querySelector<HTMLElement>('[data-adv-panel]');
    const openAgyBtn = root.querySelector<HTMLAnchorElement>('[data-adv-open-agy]');
    if (!codeEl || !copyBtn) continue;

    let advScope: 'global' | 'workspace' = 'global';
    let advShell: 'macos' | 'powershell' | 'bash' = detectDefaultShell();
    let copyResetTimer = 0;

    function syncUi() {
      if (codeEl) codeEl.textContent = buildAdvisorScript(advScope, advShell);
      if (openAgyBtn) openAgyBtn.href = buildAdvisorDeepLink(advScope);

      root.querySelectorAll('.adv-scope-btn').forEach((b) => {
        const on = b.getAttribute('data-adv-scope') === advScope;
        b.className =
          'adv-scope-btn px-2.5 py-1 rounded-md font-medium cursor-pointer ' +
          (on
            ? 'bg-[var(--color-surface-0)] text-[var(--color-text-primary)] shadow-xs'
            : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]');
      });

      root.querySelectorAll('.adv-shell-btn').forEach((b) => {
        const on = b.getAttribute('data-adv-shell') === advShell;
        b.className =
          'adv-shell-btn px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ' +
          (on
            ? 'border-[var(--ry-green-border)] bg-[var(--ry-green-subtle)] text-[var(--ry-green)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface-1)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]');
      });
    }

    root.querySelectorAll('.adv-scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        advScope = (btn.getAttribute('data-adv-scope') as 'global' | 'workspace') || 'global';
        syncUi();
      });
    });

    root.querySelectorAll('.adv-shell-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        advShell = (btn.getAttribute('data-adv-shell') as 'macos' | 'powershell' | 'bash') || 'macos';
        syncUi();
      });
    });

    toggleBtn?.addEventListener('click', () => {
      if (!panelEl) return;
      const nextOpen = panelEl.dataset.open !== 'true';
      panelEl.dataset.open = nextOpen ? 'true' : 'false';
      panelEl.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
      toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    });

    openAgyBtn?.addEventListener('click', () => {
      trackTelemetry({
        event: 'open_agy',
        id: 'plugins/official/agytmpl-advisor',
        type: 'plugins',
      });
    });

    copyBtn.addEventListener('click', () => {
      const script = buildAdvisorScript(advScope, advShell);
      const label = getShellLabel(advShell);
      if (window.__agyTemplates?.copyText) {
        window.__agyTemplates.copyText(script, `Copied agytmpl-advisor install script (${label})`);
      } else {
        navigator.clipboard?.writeText(script).catch(() => {});
      }
      trackTelemetry({
        event: 'copy_script',
        id: 'plugins/official/agytmpl-advisor',
        type: 'plugins',
      });
      if (copyLabel) {
        copyLabel.textContent = 'Copied!';
        window.clearTimeout(copyResetTimer);
        copyResetTimer = window.setTimeout(() => {
          copyLabel.textContent = 'Copy Script';
        }, 1600);
      }
    });

    syncUi();
  }
})();
