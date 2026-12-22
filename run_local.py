from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent
SKIN_DIR = ROOT / "assets" / "nabulesi_3"
REQUIRED = (
    SKIN_DIR / "nabulesi_3.model3.json",
    SKIN_DIR / "nabulesi_3.animator.json",
    SKIN_DIR / "states.json",
    SKIN_DIR / "meta.json",
    SKIN_DIR / "subtitles.json",
    SKIN_DIR / "nabulesi_3.moc3",
    SKIN_DIR / "nabulesi_3.physics3.json",
    SKIN_DIR / "textures" / "texture_00.png",
    SKIN_DIR / "textures" / "texture_01.png",
    SKIN_DIR / "textures" / "texture_02.png",
    SKIN_DIR / "local-manifest.json",
    SKIN_DIR / "voices.json",
    ROOT / "index.html",
    ROOT / "js" / "charData.js",
    ROOT / "js" / "backgroundData.js",
    ROOT / "js" / "local-bridge.js",
    ROOT / "js" / "main.js",
    ROOT / "lib" / "pixi.min.js",
    ROOT / "lib" / "live2dcubismcore.min.js",
    ROOT / "lib" / "cubism4.min.js",
    ROOT / "lib" / "nagami-engine" / "nagami-bundle.js",
)


def safe_package_file(relative: object) -> Path | None:
    if not isinstance(relative, str) or "\\" in relative:
        return None
    path = PurePosixPath(relative)
    if path.is_absolute() or not path.parts or any(part in ("", ".", "..") for part in path.parts):
        return None
    resolved = (SKIN_DIR / Path(*path.parts)).resolve()
    try:
        resolved.relative_to(SKIN_DIR.resolve())
    except ValueError:
        return None
    return resolved


def verify_package() -> tuple[int, int]:
    missing = [str(path.relative_to(ROOT)) for path in REQUIRED if not path.is_file()]
    if missing:
        raise RuntimeError("Run setup-napoli.bat first. Missing: " + ", ".join(missing))

    manifest = json.loads((SKIN_DIR / "local-manifest.json").read_text(encoding="utf-8"))
    voice_manifest = json.loads((SKIN_DIR / "voices.json").read_text(encoding="utf-8"))
    if manifest.get("skin") != "nabulesi_3" or voice_manifest.get("language") != "ja-JP":
        raise RuntimeError("The package skin or voice language does not match Napoli JP.")

    groups = manifest.get("motions")
    if not isinstance(groups, dict) or not groups or any(
        not isinstance(paths, list) or not paths for paths in groups.values()
    ):
        raise RuntimeError("The package has no motion groups. Run setup-napoli.bat again.")
    motion_paths = [relative for paths in groups.values() for relative in paths]
    if len(set(motion_paths)) != len(motion_paths) or len(motion_paths) != manifest.get("motionFiles"):
        raise RuntimeError("The motion manifest count is inconsistent. Run setup-napoli.bat again.")
    unavailable = sorted(
        str(relative) for relative in motion_paths
        if (path := safe_package_file(relative)) is None or not path.is_file()
    )
    if unavailable:
        raise RuntimeError(f"{len(unavailable)} referenced motion files are missing. Run setup-napoli.bat again.")

    cues = voice_manifest.get("cues")
    if not isinstance(cues, list) or not cues:
        raise RuntimeError("The package has no locally playable Japanese WAV cues.")
    cue_paths = set()
    for cue in cues:
        if not isinstance(cue, dict):
            raise RuntimeError("The voice manifest contains an invalid cue entry.")
        bank = cue.get("bank")
        name = cue.get("cue")
        relative = cue.get("file")
        if not isinstance(bank, str) or not re.fullmatch(r"[a-z0-9_-]+", bank, re.IGNORECASE):
            raise RuntimeError("The voice manifest contains an invalid bank name.")
        if not isinstance(name, str) or not re.fullmatch(r"[a-z0-9_-]+", name, re.IGNORECASE):
            raise RuntimeError("The voice manifest contains an invalid cue name.")
        expected_relative = f"sounds/{bank}/{name}.wav"
        path = safe_package_file(relative)
        if relative != expected_relative or path is None or not path.is_file():
            raise RuntimeError(f"A Japanese WAV cue is missing or unsafe: {relative}")
        if relative in cue_paths:
            raise RuntimeError(f"The voice manifest repeats a cue file: {relative}")
        cue_paths.add(relative)

    if manifest.get("voiceCues") != len(cues):
        raise RuntimeError("The voice manifest count is inconsistent. Run setup-napoli.bat again.")
    bindings = voice_manifest.get("bindings")
    if not isinstance(bindings, dict):
        raise RuntimeError("The voice manifest has invalid automatic bindings.")
    for action, binding in bindings.items():
        if not isinstance(binding, dict) or not any(
            cue["bank"] == binding.get("bank") and cue["cue"] == binding.get("cue")
            for cue in cues
        ):
            raise RuntimeError(f"The automatic voice binding for {action} has no local WAV.")
    return len(motion_paths), len(cues)


def open_edge(url: str) -> None:
    candidates = []
    for variable in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(variable)
        if base:
            candidates.append(Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
    edge = next((path for path in candidates if path.is_file()), None)
    if edge:
        subprocess.Popen([str(edge), url], close_fds=True)
    else:
        webbrowser.open(url)


class QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        # Older JP packages predate voice-index.json. Inspect only the selected folder.
        match = re.fullmatch(r"/assets/([a-zA-Z0-9_-]+)/voice-index\.json", self.path)
        if not match:
            return super().do_GET()
        from get_skin import voice_index
        data = json.dumps(voice_index(ROOT / "assets" / match[1])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        return


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the local Napoli JP Nagami viewer.")
    parser.add_argument("--no-open", action="store_true", help="Do not open a browser window.")
    args = parser.parse_args()
    if sys.version_info < (3, 10):
        print("Python 3.10 or newer is required.")
        return 1
    try:
        motion_files, voice_cues = verify_package()
        server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    except (OSError, RuntimeError, ValueError, KeyError) as error:
        print(f"Napoli viewer is not ready: {error}")
        return 1

    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"Napoli JP viewer ready at {url}")
    print(f"Loaded package: {motion_files} motion files, {voice_cues} local Japanese WAV cues")
    print("The server listens only on 127.0.0.1. Press Ctrl+C to stop.")
    if not args.no_open:
        open_edge(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Napoli viewer.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
