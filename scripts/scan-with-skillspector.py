#!/usr/bin/env python3
"""
NVIDIA SkillSpector Security Scanner for AGY TEMPLATES (ryzone.de)

Incremental, hash-cached security scanner integrated into the AGY TEMPLATES
import workflow. Scans every template delivered from the source fork using
NVIDIA SkillSpector (static --no-llm mode) and persists compact scan results
in src/data/skillspector-cache.json for sync-from-github.mjs to enforce the
Strict fail-closed publishing policy.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent.parent
CATALOG_DIR = APP_ROOT / "public" / "catalog"
CACHE_PATH = APP_ROOT / "src" / "data" / "skillspector-cache.json"
CUSTOM_COMPONENTS_PATH = APP_ROOT / "src" / "data" / "custom-components.json"
DEFAULT_SOURCE_REPO = os.environ.get("SOURCE_REPO", "julian-schulte/antigravity-templates")
DEFAULT_SOURCE_BRANCH = os.environ.get("SOURCE_BRANCH", "main")
TYPES = ["skills", "agents", "commands", "settings", "hooks", "mcps", "mods", "plugins"]


def sha256_files(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for p in sorted(paths, key=lambda x: str(x)):
        h.update(p.name.encode("utf-8"))
        h.update(b"\0")
        h.update(p.read_bytes())
        h.update(b"\0")
    return h.hexdigest()[:24]


def resolve_raw_rel(comp_type: str, raw_path: str) -> str:
    clean = str(raw_path or "").lstrip("/")
    if comp_type == "skills":
        return f"cli-tool/components/skills/{clean}" if clean.endswith(".md") else f"cli-tool/components/skills/{clean}/SKILL.md"
    if comp_type == "mods":
        return f"cli-tool/components/mods/{clean}" if clean.endswith((".md", ".json")) else f"cli-tool/components/mods/{clean}/README.md"
    if comp_type == "plugins":
        return f"cli-tool/components/plugins/{clean}" if clean.endswith((".json", ".md")) else f"cli-tool/components/plugins/{clean}/source.json"
    return f"cli-tool/components/{comp_type}/{clean}"


def resolve_cache_rel(comp_type: str, raw_path: str) -> str | None:
    clean = str(raw_path or "").lstrip("/")
    clean = re.sub(r"/(?:SKILL|README)\.md$", "", clean, flags=re.I)
    clean = re.sub(r"/source\.json$", "", clean, flags=re.I)
    clean = re.sub(r"\.(?:md|json)$", "", clean, flags=re.I)
    return f"dashboard/public/component-content/{comp_type}/{clean}.json" if clean else None


def clean_slug(raw_name: str, raw_path: str) -> str:
    base = (raw_name or str(raw_path or "").split("/")[-1] or "component")
    base = re.sub(r"\.[^.]+$", "", base).lower()
    base = base.replace("claude-code", "antigravity").replace("claude", "gemini")
    base = re.sub(r"[^a-z0-9-]+", "-", base).strip("-")
    return base or "component"


def clean_category(raw_cat: str) -> str:
    c = str(raw_cat or "general").lower().strip().replace("claude-code", "antigravity").replace("claude", "gemini")
    return c or "general"


def load_source_items(repo_dir: Path) -> list[dict]:
    comp_json = repo_dir / "docs" / "components.json"
    if not comp_json.is_file():
        raise FileNotFoundError(f"Missing {comp_json}")
    raw = json.loads(comp_json.read_text(encoding="utf-8"))
    items: list[dict] = []

    for comp_type in TYPES:
        source_list = list(raw.get(comp_type) or [])
        if comp_type == "plugins" and isinstance(raw.get("componentsMarketplace"), list):
            seen_names = {x.get("name") for x in source_list}
            for mp in raw["componentsMarketplace"]:
                if mp.get("name") not in seen_names:
                    source_list.append(mp)

        seen_ids: set[str] = set()
        for entry in source_list:
            slug = clean_slug(entry.get("name", ""), entry.get("path", ""))
            category = clean_category(entry.get("category", ""))
            cid = f"{comp_type}/{category}/{slug}"
            if cid in seen_ids:
                suffix = 2
                while f"{cid}-{suffix}" in seen_ids:
                    suffix += 1
                cid = f"{cid}-{suffix}"
            seen_ids.add(cid)

            raw_entry_path = entry.get("path") or f"{category}/{slug}"
            std_rel = resolve_raw_rel(comp_type, raw_entry_path)
            cache_rel = resolve_cache_rel(comp_type, raw_entry_path)
            is_ext = bool(isinstance(entry.get("source"), dict) and (entry["source"].get("repo") or entry["source"].get("url")))

            repo_rel = std_rel
            if not is_ext and (repo_dir / std_rel).is_file():
                repo_rel = std_rel
            elif cache_rel and (repo_dir / cache_rel).is_file():
                repo_rel = cache_rel
            elif (repo_dir / std_rel).is_file():
                repo_rel = std_rel

            antigravity_kind = (
                "SKILL.md" if comp_type in ("skills", "agents", "commands")
                else "hooks.json" if comp_type == "hooks"
                else "mcp_config.json" if comp_type == "mcps"
                else "config.json" if comp_type == "settings"
                else "plugin.json"
            )
            items.append({
                "id": cid,
                "slug": slug,
                "type": comp_type,
                "category": category,
                "repoPath": repo_rel,
                "antigravityKind": antigravity_kind,
            })

    if CUSTOM_COMPONENTS_PATH.is_file():
        try:
            custom_list = json.loads(CUSTOM_COMPONENTS_PATH.read_text(encoding="utf-8"))
            if isinstance(custom_list, list):
                for entry in custom_list:
                    comp_type = str(entry.get("type") or "skills").strip().lower()
                    if comp_type not in TYPES:
                        continue
                    slug = clean_slug(entry.get("slug") or entry.get("name", ""), "")
                    category = clean_category(entry.get("category", "general"))
                    cid = f"{comp_type}/{category}/{slug}"
                    antigravity_kind = (
                        "SKILL.md" if comp_type in ("skills", "agents", "commands")
                        else "hooks.json" if comp_type == "hooks"
                        else "mcp_config.json" if comp_type == "mcps"
                        else "config.json" if comp_type == "settings"
                        else "plugin.json"
                    )
                    items.append({
                        "id": cid,
                        "slug": slug,
                        "type": comp_type,
                        "category": category,
                        "repoPath": "",
                        "rawUrl": str(entry.get("rawUrl") or "").strip(),
                        "supportingFiles": entry.get("supportingFiles") or [],
                        "antigravityKind": antigravity_kind,
                        "isCustom": True,
                    })
        except Exception as exc:
            print(f"[skillspector] Warning: could not load {CUSTOM_COMPONENTS_PATH.name}: {exc}", flush=True)

    return items


def prepare_scan_target(item: dict, repo_dir: Path, work_dir: Path) -> tuple[str | None, str]:
    safe_key = re.sub(r"[^A-Za-z0-9._-]+", "_", item["id"])

    if item.get("isCustom") and item.get("rawUrl"):
        try:
            out_dir = work_dir / safe_key
            out_dir.mkdir(parents=True, exist_ok=True)
            fname = "SKILL.md" if item["antigravityKind"] == "SKILL.md" else "README.md"
            req = urllib.request.Request(item["rawUrl"], headers={"User-Agent": "agy-templates-skillspector"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                main_bytes = resp.read()
            main_file = out_dir / fname
            main_file.write_bytes(main_bytes)
            files = [main_file]
            for sf in item.get("supportingFiles") or []:
                rel = str(sf.get("source") or "").strip().replace("\\", "/")
                sf_url = str(sf.get("rawUrl") or "").strip()
                if not rel or ".." in rel or rel.startswith("/") or not sf_url.startswith("https://"):
                    continue
                sf_req = urllib.request.Request(sf_url, headers={"User-Agent": "agy-templates-skillspector"})
                with urllib.request.urlopen(sf_req, timeout=20) as sf_resp:
                    sf_bytes = sf_resp.read()
                dest = out_dir / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(sf_bytes)
                files.append(dest)
            return (str(out_dir) if len(files) > 1 else str(main_file)), sha256_files(files)
        except Exception as exc:
            print(f"[skillspector] Failed to fetch custom item {item['id']}: {exc}", flush=True)
            return None, ""

    repo_rel = item["repoPath"]
    full_path = repo_dir / Path(repo_rel)
    if not full_path.is_file():
        return None, ""

    if "dashboard/public/component-content/" in repo_rel.replace("\\", "/"):
        try:
            data = json.loads(full_path.read_text(encoding="utf-8", errors="replace"))
            content = data.get("content", "")
            if not isinstance(content, str) or not content.strip():
                return None, ""
            out_dir = work_dir / safe_key
            out_dir.mkdir(parents=True, exist_ok=True)
            fname = "SKILL.md" if item["antigravityKind"] == "SKILL.md" else "README.md"
            out_file = out_dir / fname
            out_file.write_text(content, encoding="utf-8")
            return str(out_file), sha256_files([out_file])
        except Exception:
            return None, ""

    if item["type"] == "hooks" and full_path.suffix == ".json":
        try:
            txt = full_path.read_text(encoding="utf-8", errors="replace")
            needed: set[str] = set()
            try:
                parsed = json.loads(txt)
                for sf in parsed.get("supportingFiles") or []:
                    src = str(sf.get("source") or "").strip()
                    if src and re.fullmatch(r"[A-Za-z0-9._-]+", src):
                        needed.add(src)
            except Exception:
                pass
            for m in re.finditer(r"(?:\.(?:claude|agents)/hooks/|\bhooks/)([A-Za-z0-9._-]+\.(?:py|sh|mjs|js))", txt):
                needed.add(m.group(1))
            if needed:
                out_dir = work_dir / safe_key
                out_dir.mkdir(parents=True, exist_ok=True)
                files = [out_dir / full_path.name]
                shutil.copy2(full_path, files[0])
                for fn in sorted(needed):
                    cand = full_path.parent / fn
                    if cand.is_file():
                        dest = out_dir / fn
                        shutil.copy2(cand, dest)
                        files.append(dest)
                return (str(out_dir) if len(files) > 1 else str(main_file)), sha256_files(files)
        except Exception:
            pass

    return str(full_path), sha256_files([full_path])


def scan_single_worker(task: tuple[dict, str, str]) -> tuple[str, dict]:
    item, target_path, content_hash = task
    from skillspector.cli import FormatChoice, _run_graph_scan

    try:
        res = _run_graph_scan(
            input_path=target_path,
            format=FormatChoice.json,
            no_llm=True,
            source_local_only=True,
            stream_progress=False,
        )
        raw_out = res.get("report_body") or ""
        report = json.loads(raw_out) if isinstance(raw_out, str) and raw_out.strip() else {}
        ra = report.get("risk_assessment") or {}
        issues = report.get("issues") or []
        score = int(ra.get("score", res.get("risk_score", -1)))
        severity = str(ra.get("severity", res.get("risk_severity", "UNKNOWN"))).upper()
        recommendation = str(ra.get("recommendation", res.get("risk_recommendation", "ERROR"))).upper()
        compact_issues = [
            {
                "id": str(iss.get("id") or ""),
                "category": str(iss.get("category") or ""),
                "pattern": str(iss.get("pattern") or ""),
                "severity": str(iss.get("severity") or "").upper(),
                "finding": str(iss.get("finding") or "").replace("\r", " ").replace("\n", " ").strip()[:110],
            }
            for iss in issues[:8]
        ]
        return item["id"], {
            "hash": content_hash,
            "score": score,
            "severity": severity,
            "recommendation": recommendation,
            "issueCount": len(issues),
            **({"issues": compact_issues} if compact_issues else {}),
        }
    except Exception as exc:
        return item["id"], {
            "hash": content_hash,
            "score": -1,
            "severity": "ERROR",
            "recommendation": "ERROR",
            "issueCount": 0,
            "error": f"{type(exc).__name__}: {str(exc)[:140]}",
        }


def clone_source_repo(dest: Path) -> None:
    url = f"https://github.com/{DEFAULT_SOURCE_REPO}.git"
    print(f"[skillspector] Cloning {url} (branch {DEFAULT_SOURCE_BRANCH}) ...", flush=True)
    subprocess.run(
        ["git", "-c", "core.longpaths=true", "clone", "--depth", "1", "--branch", DEFAULT_SOURCE_BRANCH, url, str(dest)],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Scan AGY TEMPLATES with NVIDIA SkillSpector")
    parser.add_argument("--repo-dir", type=Path, default=None, help="Existing local checkout of antigravity-templates")
    parser.add_argument("--seed-from", type=Path, default=None, help="Optional pre-run full report JSON to seed cache")
    parser.add_argument("--force", action="store_true", help="Ignore existing cache and rescan all items")
    parser.add_argument("--workers", type=int, default=min(12, max(4, os.cpu_count() or 8)))
    args = parser.parse_args()

    import skillspector

    sp_version = str(getattr(skillspector, "__version__", "unknown"))
    t0 = time.time()

    prev_items: dict[str, dict] = {}
    if not args.force and CACHE_PATH.is_file():
        try:
            prev_data = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            if prev_data.get("version") == sp_version and isinstance(prev_data.get("items"), dict):
                prev_items = prev_data["items"]
        except Exception:
            pass

    seeded_by_id: dict[str, dict] = {}
    if args.seed_from and args.seed_from.is_file():
        seed_raw = json.loads(args.seed_from.read_text(encoding="utf-8"))
        for r in seed_raw.get("results") or []:
            if r.get("id") and r.get("recommendation") != "ERROR":
                seeded_by_id[r["id"]] = r

    temp_root = Path(tempfile.mkdtemp(prefix="agy-skillspector-"))
    try:
        repo_dir = args.repo_dir
        if repo_dir is None:
            repo_dir = temp_root / "repo"
            clone_source_repo(repo_dir)

        work_dir = temp_root / "targets"
        work_dir.mkdir(parents=True, exist_ok=True)

        source_items = load_source_items(repo_dir)
        next_items: dict[str, dict] = {}
        to_scan: list[tuple[dict, str, str]] = []
        reused = 0
        seeded = 0

        for item in source_items:
            target_path, content_hash = prepare_scan_target(item, repo_dir, work_dir)
            if not target_path or not content_hash:
                next_items[item["id"]] = {
                    "hash": "",
                    "score": -1,
                    "severity": "ERROR",
                    "recommendation": "ERROR",
                    "issueCount": 0,
                    "error": "Source file not found in repository",
                }
                continue

            cached = prev_items.get(item["id"])
            if cached and cached.get("hash") == content_hash and cached.get("recommendation") != "ERROR":
                next_items[item["id"]] = cached
                reused += 1
                continue

            if item["id"] in seeded_by_id:
                sr = seeded_by_id[item["id"]]
                compact_issues = [
                    {
                        "id": str(iss.get("id") or ""),
                        "category": str(iss.get("category") or ""),
                        "pattern": str(iss.get("pattern") or ""),
                        "severity": str(iss.get("severity") or "").upper(),
                        "finding": str(iss.get("finding") or "").replace("\r", " ").replace("\n", " ").strip()[:110],
                    }
                    for iss in (sr.get("issues") or [])[:8]
                ]
                next_items[item["id"]] = {
                    "hash": content_hash,
                    "score": int(sr.get("score", -1)),
                    "severity": str(sr.get("severity", "UNKNOWN")).upper(),
                    "recommendation": str(sr.get("recommendation", "ERROR")).upper(),
                    "issueCount": int(sr.get("issue_count", len(compact_issues))),
                    **({"issues": compact_issues} if compact_issues else {}),
                }
                seeded += 1
                continue

            to_scan.append((item, target_path, content_hash))

        print(
            f"[skillspector] Total={len(source_items)} | cached={reused} | seeded={seeded} | scanning={len(to_scan)} (v{sp_version})",
            flush=True,
        )

        if to_scan:
            done = 0
            with concurrent.futures.ProcessPoolExecutor(max_workers=args.workers) as ex:
                futures = [ex.submit(scan_single_worker, t) for t in to_scan]
                for fut in concurrent.futures.as_completed(futures):
                    cid, entry = fut.result()
                    next_items[cid] = entry
                    done += 1
                    if done % 100 == 0 or done == len(to_scan):
                        print(f"[skillspector] Scanned {done}/{len(to_scan)} ({time.time() - t0:.1f}s)", flush=True)

        ordered_items = {k: next_items[k] for k in sorted(next_items.keys())}
        payload = {
            "scanner": "NVIDIA SkillSpector",
            "version": sp_version,
            "mode": "static (--no-llm)",
            "policy": "strict",
            "sourceRepo": DEFAULT_SOURCE_REPO,
            "scannedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "totalScanned": len(ordered_items),
            "items": ordered_items,
        }
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")

        allowed = sum(
            1 for v in ordered_items.values()
            if v.get("recommendation") != "DO_NOT_INSTALL"
            and v.get("severity") == "LOW"
            and 0 <= int(v.get("score", -1)) <= 25
        )
        clean_zero = sum(
            1 for v in ordered_items.values()
            if v.get("recommendation") != "DO_NOT_INSTALL"
            and v.get("severity") == "LOW"
            and int(v.get("score", -1)) == 0
            and int(v.get("issueCount", 0)) == 0
        )
        blocked = len(ordered_items) - allowed
        print(
            f"[skillspector] Saved {CACHE_PATH.name} in {time.time() - t0:.1f}s -> "
            f"{allowed} passed ({clean_zero} zero-findings, {allowed - clean_zero} low-findings), {blocked} blocked (strict).",
            flush=True,
        )
    finally:
        shutil.rmtree(temp_root, ignore_errors=True)


if __name__ == "__main__":
    main()
