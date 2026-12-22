"""Prepare current JP skins for the existing offline Viewer."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import prepare_static_skin_mvp as nagami
from prepare_full_dock import FULL_CATALOG

OUT = nagami.ASSETS / "jp-library"
MEDIA = {
    "painting": (nagami.MAX_IMAGE_BYTES, nagami.valid_image),
    "shipyardicon": (nagami.MAX_DOCK_ICON_BYTES, nagami.dock_icon_dimensions),
    "voicelines": (nagami.MAX_AUDIO_BYTES, nagami.valid_ogg),
}


def save(path, value):
    nagami.atomic_write(path, json.dumps(value, ensure_ascii=False, indent=2).encode())


def metadata(skin_id):
    path = OUT / "voices" / f"{skin_id}.json"
    try:
        cached = json.loads(path.read_bytes())
        if isinstance(cached, dict):
            return cached
    except (OSError, ValueError):
        pass
    try:
        url = f"{nagami.DATA_BASE}/voices/JP/{skin_id}.json"
        data = json.loads(nagami.request_bytes(url, 2 * 1024 * 1024))
        if isinstance(data, dict):
            save(path, data)
            return data
    except (OSError, ValueError):
        pass
    return None


def fetch(job):
    role, relative, url, candidates = job
    limit, validate = MEDIA[role]
    dest = nagami.ROOT / relative
    for source, path in [("cached", dest), *candidates]:
        try:
            if path.is_file() and path.stat().st_size <= limit:
                data = path.read_bytes()
                if validate(data):
                    if path != dest:
                        nagami.atomic_write(dest, data)
                    return source, hashlib.sha256(data).hexdigest()
        except OSError:
            continue
    try:
        data = nagami.request_bytes(url, limit)
        if validate(data):
            nagami.atomic_write(dest, data)
            return "nagami", hashlib.sha256(data).hexdigest()
    except (OSError, ValueError):
        pass
    return "missing", None


def jobs_for(skin, dock, mumu):
    painting = skin["painting"]
    old = OUT / "media" / painting
    for role, field, legacy in (("painting", "image", "image.png"),
                                ("shipyardicon", "dockPortrait", "portrait.png")):
        url = skin[field + "Source"]
        candidates = [("legacy", old / legacy)]
        if role == "shipyardicon" and dock.get("portraitSource") == url and dock.get("portraitPath"):
            candidates.append(("dock", nagami.ROOT / dock["portraitPath"]))
        if mumu:
            candidates.append(("mumu", mumu / role / f"{painting}.png"))
        yield role, skin[field + "Path"], url, candidates
    for voice in skin["voices"]:
        cue = voice["cue"]
        candidates = []
        if "/" not in cue:
            candidates.append(("legacy", OUT / "media" / "voice" / f"{cue}.ogg"))
        if mumu:
            candidates.append(("mumu", mumu / "voicelines" / f"{cue}.ogg"))
        yield "voicelines", voice["audioPath"], voice["audioSource"], candidates


def publish(skins, previous, dock, revision):
    ships = {str(ship["shipId"]): ship for ship in previous.get("ships", [])
             if str(ship["shipId"]) in dock}
    for skin in skins:
        ship_id = skin["shipId"]
        ship = ships.setdefault(ship_id, {"shipId": ship_id, "name": dock[ship_id]["displayName"], "skins": []})
        entries = ship["skins"]
        record = dict(skin)
        record["voices"] = [v for v in skin["voices"] if v["available"]]
        for index, old in enumerate(entries):
            if str(old["skinId"]) == skin["skinId"]:
                entries[index] = record
                break
        else:
            entries.append(record)
    previous.update(schemaVersion=1, ships=list(ships.values()))
    previous["lastBatchRevision"] = revision
    save(nagami.OUTPUT, previous)


def prepare(mumu=None, workers=8, limit=None, dry_run=False, ships=None):
    dock = {str(item["shipId"]): item for item in json.loads(FULL_CATALOG.read_bytes())}
    if not dock:
        raise ValueError("Prepare dock-catalog-full.json first")
    rows, revision = nagami.load_source()
    current = [row for row in rows if isinstance(row, dict) and str(row.get("ship_group")) in dock
               and str(row.get("id", "")).isdigit() and re.fullmatch(r"[A-Za-z0-9_-]+", row.get("painting") or "")]
    matched = {str(row["ship_group"]) for row in current}
    selected = set(ships or dock)
    if selected - dock.keys():
        raise ValueError(f"Unknown Dock groups: {sorted(selected - dock.keys())}")
    rows = sorted((r for r in current if str(r["ship_group"]) in selected),
                  key=lambda r: (str(r["ship_group"]), int(r["id"])))[:limit]
    skins = [dict(nagami.skin_record(row), shipId=str(row["ship_group"]),
                  animationPrefab=row.get("prefab")) for row in rows]
    summary = {"dockGroups": len(dock), "matchedGroups": len(matched), "currentSkins": len(current),
               "unmatchedGroups": sorted(dock.keys() - matched), "selectedSkins": len(skins)}
    manifest = {"schemaVersion": 1, "revision": revision, "skins": skins, "summary": summary}
    if dry_run or not skins:
        return manifest

    previous = json.loads(nagami.OUTPUT.read_bytes()) if nagami.OUTPUT.exists() else {}
    existing = {(str(ship["shipId"]), str(s["skinId"])): s
                for ship in previous.get("ships", []) for s in ship["skins"]}
    jobs = {}
    counts = {role: Counter() for role in MEDIA}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for skin, data in zip(skins, pool.map(metadata, (s["skinId"] for s in skins))):
            skin["metadataAvailable"] = data is not None
            if data is None:
                old = existing.get((skin["shipId"], skin["skinId"]), {})
                data = {v["key"]: v for v in old.get("voices", [])}
            skin["voices"] = list(nagami.voice_records(data))
            for job in jobs_for(skin, dock[skin["shipId"]], mumu):
                path = job[1]
                if path not in jobs:
                    jobs[path] = (job[0], pool.submit(fetch, job))

    results = {}
    for path, (role, future) in jobs.items():
        source, digest = future.result()
        counts[role][source] += 1
        results[path] = source, digest
    for skin in skins:
        for field in ("image", "dockPortrait"):
            source, digest = results[skin[field + "Path"]]
            skin[field + "Status"] = source
            skin[field + "Available"] = bool(digest)
            if digest:
                skin[field + "Sha256"] = digest
        if skin["dockPortraitAvailable"]:
            skin.update(dockPortraitWidth=216, dockPortraitHeight=288)
        for voice in skin["voices"]:
            source, digest = results[voice["audioPath"]]
            voice.update(available=bool(digest), status=source, sha256=digest)
    summary["missingMetadata"] = [s["skinId"] for s in skins if not s["metadataAvailable"]]
    for role, sources in counts.items():
        summary[role] = {"ready": sum(sources.values()) - sources["missing"],
                         "missing": sources["missing"], "sources": sources}
    publish(skins, previous, dock, revision)
    save(OUT / "manifest.json", manifest)
    save(OUT / "report.json", summary)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mumu-root", type=Path)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--ships", nargs="+")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.workers < 1 or (args.limit is not None and args.limit < 1):
        parser.error("--workers and --limit must be positive")
    result = prepare(args.mumu_root, args.workers, args.limit, args.dry_run, args.ships)
    print(json.dumps(result["summary"]))


if __name__ == "__main__":
    main()
