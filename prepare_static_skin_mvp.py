"""Prepare a small offline JP static-skin and voice viewer prototype."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import struct
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

from prepare_full_dock import png_dimensions

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
OUTPUT = ASSETS / "static-skin-catalog.json"
DATA_BASE = "https://data.nagami.moe"
ASSET_BASE = "https://azlassets.nagami.moe"
GITHUB_API = "https://api.github.com/repos/AzurLaneTools/AzurLaneData/commits/main"
RAW_BASE = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/{revision}/JP/ShareCfg/ship_skin_template.json"
HEADERS = {"User-Agent": "ALR-057 local JP skin preparation", "Referer": "https://azurlane.nagami.moe"}
MAX_IMAGE_BYTES = 128 * 1024 * 1024
MAX_DOCK_ICON_BYTES = 8 * 1024 * 1024
MAX_AUDIO_BYTES = 24 * 1024 * 1024
SAMPLE_SHIPS = ("10000", "10102", "10117")


def request_bytes(url: str, limit: int) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as response:
        declared = response.headers.get("Content-Length")
        if declared and int(declared) > limit:
            raise ValueError(f"resource exceeds size limit: {url}")
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"resource exceeds size limit: {url}")
    return data


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        os.replace(temp_name, path)
    finally:
        if os.path.exists(temp_name):
            os.remove(temp_name)


def valid_image(data: bytes) -> bool:
    return len(data) <= MAX_IMAGE_BYTES and png_dimensions(data) is not None


def dock_icon_dimensions(data: bytes) -> tuple[int, int] | None:
    """Accept only complete, transparent original JP shipyard icons."""
    if len(data) > MAX_DOCK_ICON_BYTES or len(data) < 26 or data[25] != 6:
        return None
    dimensions = png_dimensions(data, require_transparency=True)
    return dimensions if dimensions == (216, 288) else None


def valid_ogg(data: bytes) -> bool:
    """Check Vorbis identification and complete Ogg page boundaries through EOS."""
    if len(data) > MAX_AUDIO_BYTES or not data.startswith(b"OggS\x00\x02"):
        return False

    def checksum(page: bytes) -> int:
        crc = 0
        for index, value in enumerate(page):
            if 22 <= index < 26:
                value = 0
            crc ^= value << 24
            for _ in range(8):
                crc = ((crc << 1) ^ (0x04C11DB7 if crc & 0x80000000 else 0)) & 0xffffffff
        return crc

    offset = 0
    serial = None
    sequence = 0
    while offset + 27 <= len(data):
        if data[offset:offset + 5] != b"OggS\x00":
            return False
        body = offset + 27 + data[offset + 26]
        end = body + sum(data[offset + 27:body])
        if end > len(data) or end <= offset:
            return False
        page = data[offset:end]
        if struct.unpack("<I", page[22:26])[0] != checksum(page):
            return False
        page_serial = struct.unpack("<I", page[14:18])[0]
        page_sequence = struct.unpack("<I", page[18:22])[0]
        if serial is None:
            serial = page_serial
            if not (page[5] & 2) or not data.startswith(b"\x01vorbis", body):
                return False
        if page_serial != serial or page_sequence != sequence:
            return False
        sequence += 1
        if page[5] & 4:
            return offset > 0 and end == len(data)
        offset = end
    return False


def local_media(path, url, limit, validate):
    if path.is_file() and path.stat().st_size <= limit:
        data = path.read_bytes()
        if validate(data):
            return data
    data = request_bytes(url, limit)
    if not validate(data):
        raise ValueError(f"Invalid media from {url}")
    atomic_write(path, data)
    return data


def load_source() -> tuple[list[dict], str]:
    info = json.loads(request_bytes(GITHUB_API, 1024 * 1024))
    revision = info.get("sha")
    if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("JP skin source did not provide a commit SHA")
    data = json.loads(request_bytes(RAW_BASE.format(revision=revision), 64 * 1024 * 1024))
    if not isinstance(data, dict):
        raise ValueError("JP ship_skin_template is not an object")
    return list(data.values()), revision


def skin_record(row: dict) -> dict:
    skin_id = str(row["id"])
    painting = row["painting"]
    image_rel = f"assets/static-skins/images/{painting}.png"
    image_url = f"{ASSET_BASE}/JP/painting/{painting}.png"
    portrait_rel = f"assets/static-skins/dock-icons/{painting}.png"
    portrait_url = f"{ASSET_BASE}/JP/shipyardicon/{painting}.png"
    return {
        "skinId": skin_id,
        "name": row.get("name") or f"Skin {skin_id}",
        "painting": painting,
        "imagePath": image_rel,
        "imageSource": image_url,
        "dockPortraitPath": portrait_rel,
        "dockPortraitSource": portrait_url,
        "dockPortraitAvailable": False,
        "kind": "live2d" if bool(row.get("l2d_animations")) else "static",
        "isDefault": row.get("group_index") == 0,
        "voices": [],
    }


def voice_records(metadata):
    for voice_key, value in metadata.items() if isinstance(metadata, dict) else []:
        if not isinstance(value, dict) or not isinstance(value.get("cue"), str):
            continue
        cue = value["cue"]
        if not re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", cue):
            continue
        audio_rel = f"assets/static-skins/audio/{cue}.ogg"
        audio_url = f"{ASSET_BASE}/JP/voicelines/{cue}.ogg"
        voice = {"key": voice_key, "text": value.get("text", ""), "cue": cue, "audioPath": audio_rel, "audioSource": audio_url}
        if isinstance(value.get("own"), bool):
            voice["own"] = value["own"]
        yield voice


def prepare(ship_ids: tuple[str, ...] = SAMPLE_SHIPS, download: bool = True) -> dict:
    rows, revision = load_source()
    selected = set(ship_ids)
    ships: dict[str, dict] = {}
    skin_rows = [row for row in rows if isinstance(row, dict) and str(row.get("ship_group")) in selected]
    for row in sorted(skin_rows, key=lambda x: (str(x["ship_group"]), int(x["id"]))):
        ship_id = str(row["ship_group"])
        skin_id = str(row["id"])
        painting = row.get("painting")
        if not isinstance(painting, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", painting):
            continue
        ship = ships.setdefault(ship_id, {"shipId": ship_id, "name": "", "skins": []})
        if not ship["name"] or row.get("group_index") == 0:
            ship["name"] = row.get("name") or ship["name"]
        skin = skin_record(row)
        image_rel, image_url = skin["imagePath"], skin["imageSource"]
        portrait_rel, portrait_url = skin["dockPortraitPath"], skin["dockPortraitSource"]
        try:
            metadata = json.loads(request_bytes(f"{DATA_BASE}/voices/JP/{skin_id}.json", 2 * 1024 * 1024))
        except (OSError, ValueError, urllib.error.URLError):
            metadata = {}
        for voice in voice_records(metadata):
            audio_rel, audio_url = voice["audioPath"], voice["audioSource"]
            if download:
                try:
                    audio = local_media(ROOT / audio_rel, audio_url, MAX_AUDIO_BYTES, valid_ogg)
                    voice["available"] = True
                    voice["sha256"] = hashlib.sha256(audio).hexdigest()
                except (OSError, ValueError, urllib.error.URLError):
                    continue
            skin["voices"].append(voice)
        if download:
            try:
                portrait_bytes = local_media(ROOT / portrait_rel, portrait_url, MAX_DOCK_ICON_BYTES, dock_icon_dimensions)
                skin["dockPortraitAvailable"] = True
                skin["dockPortraitWidth"], skin["dockPortraitHeight"] = dock_icon_dimensions(portrait_bytes)
                skin["dockPortraitSha256"] = hashlib.sha256(portrait_bytes).hexdigest()
            except (OSError, ValueError, urllib.error.URLError):
                skin["dockPortraitAvailable"] = False
            image_path = ROOT / image_rel
            try:
                image_bytes = local_media(image_path, image_url, MAX_IMAGE_BYTES, valid_image)
                skin["imageBytes"] = len(image_bytes)
                skin["imageSha256"] = hashlib.sha256(image_bytes).hexdigest()
                skin["imageAvailable"] = True
            except (OSError, ValueError, urllib.error.URLError):
                skin["imageAvailable"] = False
                skin.pop("imagePath")
        ship["skins"].append(skin)
    result = {
        "schemaVersion": 1,
        "source": {
            "skinCatalog": f"https://github.com/AzurLaneTools/AzurLaneData/blob/{revision}/JP/ShareCfg/ship_skin_template.json",
            "voiceMetadata": f"{DATA_BASE}/voices/JP/<skinId>.json",
            "painting": f"{ASSET_BASE}/JP/painting/<painting>.png",
            "shipyardIcon": f"{ASSET_BASE}/JP/shipyardicon/<painting>.png",
            "voiceAudio": f"{ASSET_BASE}/JP/voicelines/<cue>.ogg",
            "revision": revision,
        },
        "ships": list(ships.values()),
    }
    if download:
        atomic_write(OUTPUT, json.dumps(result, ensure_ascii=False, indent=2).encode("utf-8"))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ships", nargs="+", default=list(SAMPLE_SHIPS))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    result = prepare(tuple(args.ships), not args.dry_run)
    skins = [skin for ship in result["ships"] for skin in ship["skins"]]
    print(f"ships={len(result['ships'])} skins={len(skins)} live2d_skins={sum(s['kind']=='live2d' for s in skins)} static_skins={sum(s['kind']=='static' for s in skins)} images={sum(bool(s.get('imageAvailable')) for s in skins)} voices={sum(len(s['voices']) for s in skins)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
