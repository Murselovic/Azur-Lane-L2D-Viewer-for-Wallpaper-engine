"""Prepare a separate offline Dock catalogue from current JP Nagami metadata."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import struct
import tempfile
import urllib.error
import urllib.request
import zlib
import hashlib
from pathlib import Path

import get_dock_assets

ASSETS = Path(__file__).resolve().parent / "assets"
FULL_CATALOG = ASSETS / "dock-catalog-full.json"
PORTRAIT_DIR = ASSETS / "dock-full" / "portraits"
RESOURCE_DIR = ASSETS / "dock-full" / "ui"
RESOURCE_MANIFEST = ASSETS / "dock-full" / "manifest.json"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_PORTRAIT_BYTES = 8 * 1024 * 1024
PORTRAIT_BASE_URL = "https://azlassets.nagami.moe"


def unique_metadata_rows(rows: list[dict]) -> dict[str, dict]:
    result = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("groupId") is None:
            continue
        key = str(row["groupId"])
        if key not in result:
            result[key] = row
    return result


def painting_candidates(row: dict) -> list[str]:
    painting = row.get("painting")
    if not isinstance(painting, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", painting):
        return []
    return [painting]


def valid_png(path: Path) -> tuple[int, int] | None:
    try:
        if not path.is_file() or path.stat().st_size < 33 or path.stat().st_size > MAX_PORTRAIT_BYTES:
            return None
        return png_dimensions(path.read_bytes())
    except OSError:
        return None


def png_dimensions(data: bytes, *, require_transparency=False) -> tuple[int, int] | None:
    try:
        if data[:8] != PNG_SIGNATURE:
            return None
        offset = 8
        width = height = bit_depth = color_type = interlace = None
        compressed = bytearray()
        saw_iend = False
        while offset + 12 <= len(data):
            length = int.from_bytes(data[offset:offset + 4], "big")
            chunk_type = data[offset + 4:offset + 8]
            chunk_end = offset + 12 + length
            if chunk_end > len(data):
                return None
            chunk_data = data[offset + 8:offset + 8 + length]
            expected_crc = int.from_bytes(data[offset + 8 + length:chunk_end], "big")
            if zlib.crc32(chunk_type + chunk_data) & 0xffffffff != expected_crc:
                return None
            if offset == 8:
                if chunk_type != b"IHDR" or length != 13:
                    return None
                width, height, bit_depth, color_type, compression, filtering, interlace = struct.unpack(">IIBBBBB", chunk_data)
                if compression != 0 or filtering != 0 or interlace != 0:
                    return None
            elif chunk_type == b"IDAT":
                compressed.extend(chunk_data)
            elif chunk_type == b"IEND":
                if length != 0 or chunk_end != len(data):
                    return None
                saw_iend = True
                break
            offset = chunk_end
        if not saw_iend or not width or not height:
            return None
        channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color_type)
        if channels is None or bit_depth not in {1, 2, 4, 8, 16}:
            return None
        row_bytes = (width * channels * bit_depth + 7) // 8
        expected_size = (row_bytes + 1) * height
        if expected_size > 256 * 1024 * 1024:
            return None
        decoder = zlib.decompressobj()
        decoded = decoder.decompress(bytes(compressed), expected_size + 1)
        if len(decoded) != expected_size or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            return None
        if require_transparency:
            if color_type != 6 or bit_depth != 8:
                return None
            # Until the first non-opaque pixel, all neighbouring alpha values
            # are 255 (or zero at the boundary). Compare filtered alpha only.
            transparent = False
            for start in range(0, expected_size, row_bytes + 1):
                mode = decoded[start]
                if mode > 4:
                    return None
                above = 255 if start else 0
                first = (255, 255, 255 - above, 255 - above // 2, 255 - above)[mode]
                rest = (255, 0, 255 - above, 255 - (255 + above) // 2, 0)[mode]
                alpha = decoded[start + 4:start + row_bytes + 1:4]
                if alpha[0] != first or alpha[1:] != bytes([rest]) * (width - 1):
                    transparent = True
            if not transparent:
                return None
        return width, height
    except (ValueError, struct.error, zlib.error, OverflowError):
        return None


def fetch_png(url: str, destination: Path, force: bool = False) -> int:
    if not force and valid_png(destination):
        return destination.stat().st_size
    request = urllib.request.Request(url, headers={"User-Agent": "ALR-056 local full JP Dock preparation"})
    with urllib.request.urlopen(request, timeout=25) as response:
        declared = response.headers.get("Content-Length")
        if declared and int(declared) > MAX_PORTRAIT_BYTES:
            raise ValueError("portrait exceeds size limit")
        payload = response.read(MAX_PORTRAIT_BYTES + 1)
    if len(payload) > MAX_PORTRAIT_BYTES or len(payload) < 33 or not payload.startswith(PNG_SIGNATURE):
        raise ValueError("portrait is not a bounded PNG")
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=destination.name + ".", suffix=".part", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
        if valid_png(Path(temporary)) is None:
            raise ValueError("portrait PNG header is invalid")
        os.replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    return len(payload)


def make_catalog(metadata: dict[str, dict], installed: set[str]) -> list[dict]:
    catalog = []
    for ship_id, row in sorted(metadata.items(), key=lambda pair: int(pair[0])):
        catalog.append({
            "shipId": ship_id,
            "skinId": str(row.get("templateId") or ship_id),
            "displayName": str(row.get("name") or ship_id),
            "folder": ship_id,
            "modelAvailable": ship_id in installed,
            "painting": row.get("painting"),
        })
    return catalog


def prepare_decorations(metadata: dict[str, dict], dry_run: bool = False) -> tuple[dict, dict]:
    decorations = {}
    manifest = {"origin": get_dock_assets.BASE_URL, "ships": {}}
    routes = {}
    specs = {}
    for ship_id, row in metadata.items():
        converted = get_dock_assets.metadata_spec(row)
        if converted:
            specs[ship_id] = converted[1]
    for ship_id, spec in specs.items():
        record = {}
        files = {}
        for key in ("shipframe", "shipbg", "class", "faction"):
            route = spec.get(key)
            if not route:
                continue
            candidate_routes = [route]
            if key in {"shipframe", "shipbg"}:
                candidate_routes.append(re.sub(r"_(?:0|1)(?=\.png$)", "", route))
            selected = route
            if not dry_run:
                for candidate in candidate_routes:
                    url = f"{get_dock_assets.BASE_URL}/{candidate}"
                    path = get_dock_assets.shared_path(candidate)
                    if routes.get(candidate, {}).get("status") == "ready":
                        selected = candidate
                        break
                    try:
                        size = get_dock_assets.fetch_png(url, path)
                        selected = candidate
                        routes[candidate] = {"status": "ready", "url": url, "path": "assets/" + str(path.relative_to(ASSETS)).replace("\\", "/"), "bytes": size}
                        break
                    except (OSError, urllib.error.URLError, ValueError) as error:
                        routes.setdefault(candidate, {"status": "missing", "url": url, "error": str(error)})
                else:
                    selected = ""
            else:
                routes.setdefault(route, {"status": "planned", "url": f"{get_dock_assets.BASE_URL}/{route}"})
            if selected and (dry_run or routes.get(selected, {}).get("status") == "ready"):
                asset = routes[selected] if selected in routes else {"status": "planned", "url": f"{get_dock_assets.BASE_URL}/{selected}"}
                files[key] = dict(asset)
                asset_path = asset.get("path", f"dock-ui/shared/{Path(selected).name}")
                record[{"shipframe": "frame", "shipbg": "background", "class": "classIcon", "faction": "factionIcon"}[key]] = asset_path if asset_path.startswith("assets/") else "assets/" + asset_path
        decorations[ship_id] = record
        manifest["ships"][ship_id] = {"shipName": spec["shipName"], "rarity": spec["_rarity"], "files": files}
    return decorations, manifest


def atomic_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8")
    fd, temporary = tempfile.mkstemp(prefix=path.name + ".", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def prepare_portraits(catalog: list[dict], dry_run: bool = False, previous_catalog: list[dict] | None = None) -> dict:
    previous = {str(item.get("shipId")): item for item in previous_catalog or [] if isinstance(item, dict)}
    def prepare_one(item: dict) -> tuple[str, dict]:
        if item["modelAvailable"]:
            return item["shipId"], {"status": "uses-installed-live2d-portrait"}
        found = None
        errors = []
        prior = previous.get(item["shipId"], {})
        expected_source = f"{PORTRAIT_BASE_URL}/JP/shipyardicon/{item.get('painting')}.png"
        same_source = prior.get("painting") == item.get("painting") and prior.get("portraitSource") == expected_source and prior.get("portraitPath")
        if same_source:
            previous_path = Path(prior["portraitPath"])
            if previous_path.is_file() and valid_png(previous_path):
                payload_hash = hashlib.sha256(previous_path.read_bytes()).hexdigest()
                return item["shipId"], {"status": "ready", "url": f"{PORTRAIT_BASE_URL}/JP/shipyardicon/{item['painting']}.png", "path": prior["portraitPath"], "painting": item.get("painting"), "sha256": payload_hash, "width": valid_png(previous_path)[0], "height": valid_png(previous_path)[1], "cached": True}
        painting = item.get("painting")
        for candidate in painting_candidates(item):
            relative = f"JP/shipyardicon/{candidate}.png"
            safe_painting = re.sub(r"[^A-Za-z0-9_-]", "_", painting or "unknown")
            path = PORTRAIT_DIR / f"{item['shipId']}_{safe_painting}.png"
            if dry_run:
                found = {"status": "planned", "url": f"{PORTRAIT_BASE_URL}/{relative}", "path": "assets/" + str(path.relative_to(ASSETS)).replace("\\", "/")}
                break
            try:
                size = fetch_png(f"{PORTRAIT_BASE_URL}/{relative}", path, force=True)
                width, height = valid_png(path)
                found = {"status": "ready", "url": f"{PORTRAIT_BASE_URL}/{relative}", "path": "assets/" + str(path.relative_to(ASSETS)).replace("\\", "/"), "bytes": size, "width": width, "height": height, "painting": painting, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
                break
            except urllib.error.HTTPError as error:
                if error.code != 404:
                    errors.append(f"{relative}: HTTP {error.code}")
                    break
            except (OSError, urllib.error.URLError, ValueError) as error:
                errors.append(f"{relative}: {error}")
        if found is None:
            found = {"status": "missing", "error": "; ".join(errors) or "no JP shipyardicon candidate"}
        return item["shipId"], found

    records = {}
    with ThreadPoolExecutor(max_workers=16) as executor:
        for index, (ship_id, record) in enumerate(executor.map(prepare_one, catalog), 1):
            records[ship_id] = record
            if index % 50 == 0:
                print(f"portrait preparation checked {index} / {len(catalog)} ships", flush=True)
    return records


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--metadata", type=Path, help="Current JP ships.json. Fetches current Nagami metadata if omitted.")
    parser.add_argument("--dry-run", action="store_true", help="Plan portrait URLs without downloading")
    args = parser.parse_args(argv)
    metadata_path = args.metadata or get_dock_assets.fetch_current_metadata()
    data = json.loads(metadata_path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, dict) or data.get("schemaVersion") != 4 or not isinstance(data.get("ships"), list):
        raise ValueError("Expected current Nagami schemaVersion 4 ships list")
    metadata = unique_metadata_rows(data["ships"])
    installed_rows = json.loads((ASSETS / "dock-catalog.json").read_text(encoding="utf-8"))
    installed = {str(row["shipId"]) for row in installed_rows if isinstance(row, dict) and row.get("shipId") is not None}
    catalog = make_catalog(metadata, installed)
    previous_catalog = []
    if FULL_CATALOG.is_file():
        try:
            previous_catalog = json.loads(FULL_CATALOG.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            previous_catalog = []
    portrait_records = prepare_portraits(catalog, dry_run=args.dry_run, previous_catalog=previous_catalog)
    if not args.dry_run:
        for item in catalog:
            item["portraitPath"] = portrait_records[item["shipId"]].get("path")
            item["portraitSource"] = portrait_records[item["shipId"]].get("url")
            item["portraitSha256"] = portrait_records[item["shipId"]].get("sha256")
        atomic_json(FULL_CATALOG, catalog)
        decorations, resource_manifest = prepare_decorations(metadata)
        atomic_json(RESOURCE_MANIFEST, resource_manifest)
        atomic_json(ASSETS / "dock-full-names-ja.json", {ship_id: row.get("name") for ship_id, row in metadata.items() if row.get("name")})
        atomic_json(ASSETS / "dock-full-ship-meta.json", {ship_id: {"rarity": row.get("rarity")} for ship_id, row in metadata.items()})
        atomic_json(ASSETS / "dock-full-decorations.json", decorations)
    found = sum(row["status"] == "ready" for row in portrait_records.values())
    missing = sum(row["status"] == "missing" for row in portrait_records.values())
    installed_portraits = sum(row["status"] == "uses-installed-live2d-portrait" for row in portrait_records.values())
    print(f"groups={len(metadata)} installed_live2d={len(installed)} non_live2d={len(metadata) - len(installed)} confirmed_portraits={found} installed_portraits={installed_portraits} missing_portraits={missing} total_portrait_files={found + installed_portraits}")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
