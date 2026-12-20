# agytmpl CLI

Zero-dependency CLI installer for [agytmpl.ryzone.de](https://agytmpl.ryzone.de) (Antigravity skills, agents, commands, hooks, MCPs, settings, mods, and plugins).

## Usage

```bash
# Install a skill into your current workspace (.agents/)
npx agytmpl add skills/frontend-design

# Install globally (~/.gemini/config/)
npx agytmpl add skills/senior-security --global

# Install multiple components at once
npx agytmpl add skills/frontend-design agents/ui-ux-designer hooks/security

# Browse available skills
npx agytmpl list skills
```

## Publishing to npm

To make `npx agytmpl` publicly available on npmjs.org:

```bash
cd cli
npm login
npm publish --access public
```
