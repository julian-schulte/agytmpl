# AGY TEMPLATES — RYZONE Edition (`ryzone.de`)

Statische Astro-Website im **RYZONE-Design** (`#101110` Carbon Glassmorphism + `#00fe00` Neon Green + Teko/Inter Typografie), gespeist aus deinem GitHub-Fork **https://github.com/julian-schulte/antigravity-templates**. Alle 2.167+ Komponenten werden automatisch für **Antigravity & Gemini** konvertiert (ohne Claude-Verweise).

## 1. Täglicher 02:00-Uhr-Cronjob (Update-Check + Auto-Konvertierung)

### Option A: GitHub Actions (empfohlen für `julian-schulte/agytmpl.git`)
Der fertige Workflow `.github/workflows/sync-and-build.yml` läuft automatisch jede Nacht um **02:00 Uhr MEZ** (`0 1 * * *` UTC):
1. Prüft den aktuellen Commit-SHA von `julian-schulte/antigravity-templates`.
2. Falls es neue Commits gibt: zieht `docs/components.json`, konvertiert alle Einträge auf Antigravity & Gemini, aktualisiert den Zeitstempel im Footer (`Zuletzt aktualisiert: ...`) und baut `dist/` neu.
3. Falls keine Updates vorliegen: beendet der Job sofort ohne unnötigen Rebuild.

### Option B: Eigener Server (Linux Cron / Windows Aufgabenplanung)
```bash
# Linux Crontab (täglich 02:00 Uhr):
0 2 * * * /pfad/zu/agytmpl/scripts/cron-sync.sh >> /var/log/agy-templates-sync.log 2>&1
```
Oder unter Windows via Aufgabenplanung täglich 02:00 Uhr: `powershell -File scripts\cron-sync.ps1`.

## 2. Integration in `ryzone.de`

- **Subdomain (z. B. `agy.ryzone.de` oder `templates.ryzone.de`):** `npm run build:ryzone` → `dist/` deployen.
- **Unterpfad (z. B. `ryzone.de/agy`):**
  `PUBLIC_SITE_URL=https://ryzone.de PUBLIC_BASE_PATH=/agy npm run build:ryzone`
- **Statische JSON-API für ryzone.de:** `/catalog/manifest.json` (inkl. `syncedAt`-Timestamp & Commit-Hash), `/catalog/search-index.json`, `/catalog/<typ>.json` und `/openapi.json`.
