import type { ComponentType } from './antigravity';
import { withBase } from '../config/site';
import forkSnapshot from './fork-snapshot.json';

export interface TypeMeta {
  type: ComponentType;
  label: string;
  pageTitle: string;
  subtitle: string;
  displayCount: number;
  accentColor: string;
  tintBg: string;
  heroGradient: string;
  href: string;
  antigravityTarget: string;
}

const c = forkSnapshot.manifest.counts;

export const TYPE_META: Record<ComponentType, TypeMeta> = {
  skills: {
    type: 'skills',
    label: 'Skills',
    pageTitle: `${c.skills.toLocaleString('en-US')} Antigravity Skills`,
    subtitle: 'Pre-built SKILL.md templates and configurations for Antigravity & Gemini workflows',
    displayCount: c.skills,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/skills'),
    antigravityTarget: '.agents/skills/<name>/SKILL.md',
  },
  agents: {
    type: 'agents',
    label: 'Agents',
    pageTitle: 'Agents',
    subtitle: 'Specialized Antigravity & Gemini agents for every development task',
    displayCount: c.agents,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/agents'),
    antigravityTarget: '.agents/skills/<name>/SKILL.md',
  },
  commands: {
    type: 'commands',
    label: 'Commands',
    pageTitle: 'Commands',
    subtitle: 'Custom workflow commands to automate your Antigravity & Gemini flow',
    displayCount: c.commands,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/commands'),
    antigravityTarget: '.agents/skills/<name>/SKILL.md',
  },
  settings: {
    type: 'settings',
    label: 'Settings',
    pageTitle: 'Settings',
    subtitle: 'Configuration templates for optimal Antigravity & Gemini setup',
    displayCount: c.settings,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/settings'),
    antigravityTarget: '~/.gemini/config/config.json',
  },
  hooks: {
    type: 'hooks',
    label: 'Hooks',
    pageTitle: 'Hooks',
    subtitle: 'Antigravity lifecycle hooks for hooks.json (PreToolUse, PostToolUse, SessionStart, Stop)',
    displayCount: c.hooks,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/hooks'),
    antigravityTarget: '.agents/hooks.json',
  },
  mcps: {
    type: 'mcps',
    label: 'MCPs',
    pageTitle: 'MCPs',
    subtitle: 'Model Context Protocol servers formatted for Antigravity mcp_config.json',
    displayCount: c.mcps,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/mcps'),
    antigravityTarget: '~/.gemini/config/mcp_config.json',
  },
  mods: {
    type: 'mods',
    label: 'Mods',
    pageTitle: 'Mods',
    subtitle: 'Interactive extensions, hooks, and helper bundles packaged as Antigravity plugins',
    displayCount: c.mods,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/mods'),
    antigravityTarget: '.agents/plugins/<name>/plugin.json',
  },
  plugins: {
    type: 'plugins',
    label: 'Plugins',
    pageTitle: 'Plugins',
    subtitle: 'Shareable Antigravity bundles combining skills, AGENTS.md rules, hooks.json, and MCP servers',
    displayCount: c.plugins,
    accentColor: '#00fe00',
    tintBg: 'rgba(0, 254, 0, 0.1)',
    heroGradient: 'linear-gradient(180deg, rgba(0, 254, 0, 0.08) 0%, rgba(16, 17, 16, 0) 100%)',
    href: withBase('/plugins'),
    antigravityTarget: '.agents/plugins/<name>/plugin.json',
  },
};

export const BROWSE_TYPES: ComponentType[] = [
  'skills',
  'agents',
  'commands',
  'settings',
  'hooks',
  'mcps',
  'mods',
  'plugins',
];

export const HOME_TAB_ORDER: ComponentType[] = [
  'skills',
  'agents',
  'mcps',
  'mods',
  'settings',
  'hooks',
  'commands',
  'plugins',
];
