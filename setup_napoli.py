from __future__ import annotations

import argparse
import hashlib
import json
import re
import urllib.request
import wave
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent
SKIN = "nabulesi_3"
ASSET_ROOT = ROOT / "assets" / SKIN
MODEL_BASE = f"https://azlassets.nagami.moe/JP/live2d/{SKIN}"
STATES_URL = f"https://data.nagami.moe/live2d/JP/skins/{SKIN}.json"
EXPECTED = {
    f"{SKIN}.model3.json": "2708554c0c1ced67d3b4d13c39a407f8f1d0fb9adeb267a5e718b5ac444c7bcd",
    f"{SKIN}.animator.json": "84eb7f8e395704d57ced10659e69b99ebb1dfcd557a2b2e8fbab2dcf1ad32d1d",
    "states.json": "887099abce0de04f0e5b545b406ab1b5e477a066ef00ba15a1157e990a1912dd",
}
VOICE_BANKS = ("cv-69902", "cv-69902-battle", "cv-69902-gift")
CONFIRMED_BINDINGS = {
    "touch_head": {
        "bank": "cv-69902",
        "cue": "touch_head_2",
        "confidence": "owner-verified",
        "source": "ALR-012",
    }
}


class SetupError(RuntimeError):
    pass


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch(url: str) -> bytes:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "Napoli-Local-Viewer/1.0"},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        return response.read()


def write_once(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if sha256(path.read_bytes()) == sha256(data):
            return
        raise SetupError(f"Existing local file differs. Review before replacing: {path}")
    path.write_bytes(data)


def json_bytes(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")


def copy_local(source_root: Path, name: str, relative: str, hashes: dict[str, str]) -> None:
    source = source_root / name
    if not source.is_file():
        raise SetupError(f"Required local asset is missing: {source}")
    data = source.read_bytes()
    if not data:
        raise SetupError(f"Required local asset is empty: {source}")
    target = ASSET_ROOT / PurePosixPath(relative)
    write_once(target, data)
    hashes[relative] = sha256(data)


def safe_motion_path(value: str) -> PurePosixPath:
    if not isinstance(value, str) or "\\" in value or not re.fullmatch(r"[A-Za-z0-9._/-]+", value):
        raise SetupError(f"Unsafe motion path in model3.json: {value}")
    path = PurePosixPath(value)
    if path.is_absolute() or not path.parts or any(part in ("", ".", "..") for part in path.parts):
        raise SetupError(f"Unsafe motion path in model3.json: {value}")
    return path


def collect_voices(voice_root: Path) -> tuple[list[dict], dict[str, str]]:
    cues = []
    hashes = {}
    for bank in VOICE_BANKS:
        folder = voice_root / bank
        if not folder.is_dir():
            raise SetupError(f"Japanese voice bank is missing: {folder}")
        for source in sorted(folder.glob("*.wav")):
            if not re.fullmatch(r"[a-z0-9_-]+\.wav", source.name, re.IGNORECASE):
                continue
            try:
                with wave.open(str(source), "rb") as wav:
                    if (
                        wav.getnframes() <= 0
                        or wav.getnchannels() <= 0
                        or wav.getframerate() <= 0
                        or wav.getcomptype() != "NONE"
                    ):
                        raise SetupError(f"Invalid or empty PCM WAV: {source.name}")
            except (wave.Error, EOFError) as error:
                raise SetupError(f"Unreadable WAV {source.name}: {error}") from error
            cue = source.stem
            relative = f"sounds/{bank}/{source.name}"
            data = source.read_bytes()
            write_once(ASSET_ROOT / relative, data)
            hashes[relative] = sha256(data)
            cues.append({"bank": bank, "cue": cue, "file": relative})

    if not cues:
        raise SetupError("No usable local Japanese WAV files were found.")
    return cues, hashes


def confirmed_voice_bindings(cues: list[dict]) -> dict[str, dict]:
    available = {(entry.get("bank"), entry.get("cue")) for entry in cues}
    return {
        action: binding
        for action, binding in CONFIRMED_BINDINGS.items()
        if (binding["bank"], binding["cue"]) in available
    }


def setup(local_root: Path, voice_root: Path) -> dict:
    local_root = local_root.expanduser().resolve(strict=True)
    voice_root = voice_root.expanduser().resolve(strict=True)
    if not local_root.is_dir() or not voice_root.is_dir():
        raise SetupError("Both local asset and Japanese voice paths must be directories.")

    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    sources = {}
    for name, expected_hash in EXPECTED.items():
        url = STATES_URL if name == "states.json" else f"{MODEL_BASE}/{name}"
        data = fetch(url)
        actual = sha256(data)
        if actual != expected_hash:
            raise SetupError(f"JP metadata hash mismatch for {name}: {actual}")
        parsed = json.loads(data)
        write_once(ASSET_ROOT / name, data)
        sources[name] = {"url": url, "sha256": actual}

    model = json.loads((ASSET_ROOT / f"{SKIN}.model3.json").read_bytes())
    references = model.get("FileReferences", {})
    motions = references.get("Motions", {})
    groups = {}
    for group, rows in motions.items():
        if not isinstance(rows, list) or not rows:
            continue
        groups[group] = []
        for row in rows:
            relative = safe_motion_path(row["File"])
            url = f"{MODEL_BASE}/{relative.as_posix()}"
            data = fetch(url)
            parsed_motion = json.loads(data)
            duration = parsed_motion.get("Meta", {}).get("Duration")
            if not isinstance(duration, (int, float)) or duration <= 0:
                raise SetupError(f"Invalid motion metadata: {relative}")
            write_once(ASSET_ROOT / relative, data)
            groups[group].append(relative.as_posix())
            sources[relative.as_posix()] = {"url": url, "sha256": sha256(data)}

    motion_files = sorted({path for paths in groups.values() for path in paths})
    if len(groups) != 102 or len(motion_files) != 102:
        raise SetupError(f"Expected 102 JP motion groups/files, got {len(groups)}/{len(motion_files)}.")

    local_hashes = {}
    for name in ("nabulesi_3.moc3", "nabulesi_3.physics3.json"):
        copy_local(local_root, name, name, local_hashes)
    for name in ("texture_00.png", "texture_01.png", "texture_02.png"):
        copy_local(local_root, name, f"textures/{name}", local_hashes)

    cues, voice_hashes = collect_voices(voice_root)
    bindings = confirmed_voice_bindings(cues)
    meta = {
        "displayName": "Napoli",
        "skinCode": SKIN,
        "shipId": 69902,
        "skinId": 699022,
    }
    write_once(ASSET_ROOT / "meta.json", json_bytes(meta))
    write_once(ASSET_ROOT / "subtitles.json", b"{}\n")
    write_once(
        ASSET_ROOT / "voices.json",
        json_bytes({"language": "ja-JP", "cues": cues, "bindings": bindings}),
    )

    write_once(ASSET_ROOT / "local-manifest.json", json_bytes({
        "skin": SKIN,
        "metadataSources": sources,
        "motionGroups": len(groups),
        "motions": groups,
        "motionFiles": len(motion_files),
        "voiceCues": len(cues),
        "automaticBindings": bindings,
        "localFiles": {**local_hashes, **voice_hashes},
    }))

    write_once(ROOT / "js" / "charData.js", b'const charData = {"Napoli":"nabulesi_3"};\n')
    write_once(ROOT / "js" / "backgroundData.js", b"const backgroundData = [];\n")
    return {
        "groups": len(groups),
        "motion_files": len(motion_files),
        "voice_cues": len(cues),
        "automatic_bindings": len(bindings),
        "bindings": bindings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare one offline JP Napoli skin for Nagami.")
    parser.add_argument("--local-assets", required=True, help="ALR extracted/nabulesi_3 directory")
    parser.add_argument("--voice-root", required=True, help="JP/Napoli/cue_extracted directory")
    args = parser.parse_args()
    try:
        result = setup(Path(args.local_assets), Path(args.voice_root))
    except (OSError, ValueError, SetupError, urllib.error.URLError) as error:
        print(f"Napoli setup failed: {error}")
        return 1
    print("Napoli JP package ready.")
    print(f"Motion groups/files: {result['groups']}/{result['motion_files']}")
    print(f"Locally playable Japanese WAV cues: {result['voice_cues']}")
    print(f"Confirmed automatic voice bindings: {result['automatic_bindings']}")
    for action, binding in result["bindings"].items():
        print(f"  {action} -> {binding['bank']}/{binding['cue']} ({binding['source']})")
    print(f"Package: {ASSET_ROOT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
