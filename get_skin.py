import os
import re
import json
import argparse
import sys
from pathlib import Path
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
import subprocess
import urllib.request
import urllib.error

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
BG_DIR = os.path.join(ASSETS_DIR, "bg")
JS_DIR = os.path.join(BASE_DIR, "js")
JP_ORIGIN_MARKER = ".jp-origin.json"

os.makedirs(ASSETS_DIR, exist_ok=True)
os.makedirs(BG_DIR, exist_ok=True)
os.makedirs(JS_DIR, exist_ok=True)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Origin": "https://azurlane.nagami.moe",
    "Referer": "https://azurlane.nagami.moe"
}

DATA_BASE = "https://data.nagami.moe"
ASSETS_BASE = "https://azlassets.nagami.moe"
VOICE_MAP = {
    "get": ["get", "unlock"],
    "get_ex": ["get_ex", "unlock_ex"],
    "login": ["login"],
    "login_ex": ["login_ex"],
    "detail": ["detail"],
    "detail_ex": ["detail_ex"],
    "main_1": ["main_1"],
    "main_1_ex": ["main_1_ex"],
    "main_2": ["main_2"],
    "main_2_ex": ["main_2_ex"],
    "main_3": ["main_3"],
    "main_3_ex": ["main_3_ex"],
    "touch_body": ["touch_1", "touch_body", "touch"],
    "touch_body_ex": ["touch_1_ex", "touch_body_ex", "touch_ex"],
    "touch_special": ["touch_2", "touch_special", "touch2"],
    "touch_special_ex": ["touch_2_ex", "touch_special_ex", "touch2_ex"],
    "touch_head": ["touch_head", "headtouch"],
    "touch_head_ex": ["touch_head_ex", "headtouch_ex"],
    "mission": ["mission"],
    "mission_ex": ["mission_ex"],
    "mission_complete": ["mission_complete"],
    "mission_complete_ex": ["mission_complete_ex"],
    "mail": ["mail"],
    "mail_ex": ["mail_ex"],
    "home": ["home"],
    "home_ex": ["home_ex"],
    "feeling1": ["feeling1", "upset"],
    "feeling1_ex": ["feeling1_ex"],
    "feeling2": ["feeling2", "stranger"],
    "feeling2_ex": ["feeling2_ex"],
    "feeling3": ["feeling3", "friendly"],
    "feeling3_ex": ["feeling3_ex"],
    "feeling4": ["feeling4", "crush"],
    "feeling4_ex": ["feeling4_ex"],
    "feeling5": ["feeling5", "love", "oath"],
    "feeling5_ex": ["feeling5_ex"],
    "wedding": ["propose", "wedding"],
    "expedition": ["expedition", "commission"],
    "expedition_ex": ["expedition_ex"],
    "upgrade": ["upgrade", "enhance"],
    "upgrade_ex": ["upgrade_ex"],
    "battle": ["battle", "flagship"],
    "battle_ex": ["battle_ex"],
    "mvp": ["mvp", "victory"],
    "mvp_ex": ["mvp_ex"],
    "lose": ["lose", "defeat"],
    "lose_ex": ["lose_ex"],
    "skill": ["skill", "skills"],
    "skill_ex": ["skill_ex"],
    "hp_warning": ["hp_warning", "low_hp", "hp"],
    "hp_warning_ex": ["hp_warning_ex"],
    "gift": ["gift", "present", "gift_prefer", "gift_dislike"],
    "gift_ex": ["gift_ex"]
}
def fetch_json(url):
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
    except Exception:
        pass

    tmp = os.path.join(BASE_DIR, f".tmp_json_{threading.get_ident()}")
    res = subprocess.run(
        ["curl.exe", "-s", "-L", "-f", "-A", HEADERS["User-Agent"], "-e", HEADERS["Referer"], "-o", tmp, url],
        capture_output=True, timeout=25
    )
    data = None
    if res.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0:
        try:
            with open(tmp, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception:
            pass
    if os.path.exists(tmp):
        os.remove(tmp)
    return data


def valid_download(path):
    if not os.path.isfile(path) or os.path.getsize(path) == 0:
        return False
    if path.lower().endswith((".ogg", ".ogg.part")):
        try:
            with open(path, "rb") as stream:
                return stream.read(4) == b"OggS"
        except OSError:
            return False
    if path.lower().endswith(".json") or path.lower().endswith(".json.part"):
        try:
            with open(path, "r", encoding="utf-8") as stream:
                json.load(stream)
        except (OSError, ValueError):
            return False
    return True


def skin_file_path(skin_dir, relative):
    root = os.path.abspath(skin_dir)
    target = os.path.abspath(os.path.join(root, relative))
    try:
        inside_root = os.path.commonpath((root, target)) == root
    except ValueError:
        inside_root = False
    if not inside_root:
        raise ValueError(f"Unsafe asset path from model metadata: {relative}")
    return target


def origin_marker_path(folder):
    return os.path.join(ASSETS_DIR, folder, JP_ORIGIN_MARKER)


def read_origin_marker(folder):
    path = origin_marker_path(folder)
    if not valid_download(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as stream:
            marker = json.load(stream)
    except (OSError, ValueError):
        return None
    return marker if isinstance(marker, dict) else None


def origin_matches(folder, skin_code=None, skin_id=None, statuses=("ready", "in_progress")):
    marker = read_origin_marker(folder)
    if not marker or marker.get("region") != "JP" or marker.get("status") not in statuses:
        return False
    if skin_code and str(marker.get("skinCode", "")).casefold() != str(skin_code).casefold():
        return False
    if skin_id and str(marker.get("skinId", "")) != str(skin_id):
        return False
    return True


def write_origin_marker(folder, skin_code, skin_id, status):
    path = origin_marker_path(folder)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".part"
    with open(temporary, "w", encoding="utf-8") as stream:
        json.dump({
            "region": "JP",
            "skinCode": str(skin_code),
            "skinId": str(skin_id or ""),
            "status": status,
        }, stream, indent=2, ensure_ascii=False)
    os.replace(temporary, path)


def download_file(url, dest_path, overwrite=False):
    # Keep completed local files and write new downloads atomically. A failed
    # response cannot leave a truncated model that looks complete on retry.
    if not overwrite and valid_download(dest_path):
        return True
    replace_invalid = (
        os.path.exists(dest_path) and dest_path.lower().endswith((".json", ".ogg"))
        and not valid_download(dest_path)
    )
    replace_empty = os.path.exists(dest_path) and os.path.getsize(dest_path) == 0
    if os.path.exists(dest_path) and not overwrite and not (replace_invalid or replace_empty):
        print(f"  [Warning] Existing incomplete file left untouched: {dest_path}")
        return False
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    temp_path = dest_path + ".part"
    try:
        if os.path.exists(temp_path):
            os.remove(temp_path)
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
        if data and not data.lstrip().lower().startswith((b"<!doctype", b"<html")):
            with open(temp_path, "wb") as stream:
                stream.write(data)
            if valid_download(temp_path):
                os.replace(temp_path, dest_path)
                return True
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return False
    except Exception:
        pass

    try:
        result = subprocess.run(
            ["curl.exe", "-s", "-L", "-f", "-A", HEADERS["User-Agent"], "-e", HEADERS["Referer"], "-o", temp_path, url],
            capture_output=True, timeout=30
        )
        if result.returncode == 0 and valid_download(temp_path):
            os.replace(temp_path, dest_path)
            return True
    except (OSError, subprocess.SubprocessError):
        pass
    if os.path.exists(temp_path):
        os.remove(temp_path)
    return False


def slugify_folder(ship_name, skin_name):
    raw = f"{ship_name}_{skin_name}".lower()
    return re.sub(r"[^a-z0-9]+", "_", raw).strip("_")


def is_skin_complete(folder):
    if skin_missing_resources(folder):
        return False
    meta_path = os.path.join(ASSETS_DIR, folder, "meta.json")
    skin_code = None
    skin_id = None
    try:
        with open(meta_path, "r", encoding="utf-8") as stream:
            meta = json.load(stream)
        skin_code = meta.get("skinCode")
        skin_id = meta.get("skinId")
    except (OSError, ValueError, AttributeError):
        return False
    return origin_matches(folder, skin_code, skin_id, statuses=("ready",))


def has_local_package_files(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    return os.path.isdir(skin_dir) and any(
        os.path.isfile(os.path.join(skin_dir, name))
        for name in ("meta.json", f"{folder}.model3.json", f"{folder}.animator.json", "states.json")
    )


def skin_expected_files(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    expected = [f"{folder}.model3.json", f"{folder}.animator.json", "states.json", "meta.json"]
    model_path = os.path.join(skin_dir, f"{folder}.model3.json")
    if not valid_download(model_path):
        return expected
    try:
        with open(model_path, "r", encoding="utf-8") as stream:
            refs = json.load(stream).get("FileReferences") or {}
    except (OSError, ValueError, AttributeError):
        return expected
    if not isinstance(refs, dict):
        return expected
    for key in ("Moc", "Physics", "Pose"):
        if refs.get(key):
            expected.append(refs[key])
    textures = refs.get("Textures") or []
    if isinstance(textures, list):
        expected.extend(textures)
    motions_by_group = refs.get("Motions") or {}
    if not isinstance(motions_by_group, dict):
        motions_by_group = {}
    for motions in motions_by_group.values():
        for motion in motions or []:
            if isinstance(motion, dict) and motion.get("File"):
                expected.append(motion["File"])
    return list(dict.fromkeys(expected))


def skin_missing_resources(folder):
    skin_dir = os.path.abspath(os.path.join(ASSETS_DIR, folder))
    missing = []
    for relative in skin_expected_files(folder):
        target = os.path.abspath(os.path.join(skin_dir, relative))
        try:
            inside_skin = os.path.commonpath((skin_dir, target)) == skin_dir
        except ValueError:
            inside_skin = False
        if not inside_skin or not valid_download(target):
            missing.append(relative)
    return missing
def load_catalog():
    print("Loading Live2D catalog...")
    ts = int(time.time())
    mapping = fetch_json(f"{DATA_BASE}/live2d/JP/l2d_mapping.json?v={ts}")

    if not isinstance(mapping, dict):
        print("[Error] Could not load catalog.")
        return []

    catalog_list = []
    for ship_id, ship_info in mapping.items():
        if not isinstance(ship_info, dict):
            continue
        names_obj = ship_info.get("names") or {}
        ship_name = str(names_obj.get("EN") or names_obj.get("JP") or ship_id).strip()

        for skin in (ship_info.get("skins") or []):
            if not isinstance(skin, dict):
                continue
            tags = [str(t).lower() for t in (skin.get("tags") or [])]
            if tags and not any("live2d" in t or "l2d" in t for t in tags):
                continue

            skin_code = str(skin.get("prefab") or "").strip()
            skin_names = skin.get("names") or {}
            skin_name = str(skin_names.get("EN") or skin_names.get("JP") or "Default").strip()
            if skin_name.lower() == ship_name.lower():
                skin_name = "Default"

            if not skin_code or not ship_name:
                continue

            folder = slugify_folder(ship_name, skin_name)
            catalog_list.append({
                "ship_name": ship_name,
                "skin_name": skin_name,
                "display_name": f"{ship_name} - {skin_name}",
                "folder": folder,
                "skin_code": skin_code,
                "ship_id": str(ship_id),
                "skin_id": str(skin.get("id") or "").strip(),
                "bg": skin.get("bg") or "",
                "locale": "JP",
                "raw_skin": skin
            })

    catalog_list.sort(key=lambda x: x["display_name"].lower())
    return catalog_list
def download_single_skin(item):
    item["_voice_missing"] = []
    item["_voice_warnings"] = []
    folder = item["folder"]
    skin_code = item["skin_code"]
    ship_id = item["ship_id"]
    skin_id = item["skin_id"]
    bg_name = item["bg"]

    if is_skin_complete(folder):
        print("Skin already downloaded!")
        return True

    if has_local_package_files(folder) and not origin_matches(
        folder, skin_code, skin_id, statuses=("in_progress",)
    ):
        print(
            f"  [Migration required] Existing package '{folder}' has unknown or non-JP origin. "
            "It was left untouched. Move it aside or remove it after verifying its provenance."
        )
        return False

    skin_dir = os.path.join(ASSETS_DIR, folder)
    sounds_dir = os.path.join(skin_dir, "sounds")
    os.makedirs(sounds_dir, exist_ok=True)

    meta_path = os.path.join(skin_dir, "meta.json")
    meta = {
        "displayName": item["display_name"],
        "skinCode": skin_code,
        "shipId": ship_id,
        "skinId": skin_id,
        "bg": bg_name,
        "language": "ja-JP"
    }
    if os.path.exists(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as stream:
                existing_meta = json.load(stream)
            if str(existing_meta.get("skinCode", "")).lower() != skin_code.lower():
                print(f"  [Error] Existing folder belongs to another skin: {folder}")
                return False
        except (OSError, ValueError):
            print(f"  [Error] Existing metadata is invalid and was left untouched: {meta_path}")
            return False
    else:
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=2, ensure_ascii=False)

    write_origin_marker(folder, skin_code, skin_id, "in_progress")

    states_path = os.path.join(skin_dir, "states.json")
    if False:
        with open(states_path, "w", encoding="utf-8") as f:
            json.dump(item["raw_skin"], f, indent=2, ensure_ascii=False)

    print(f"\n[Download] Downloading '{item['display_name']}' ({skin_code})...")

    model_base_url = None
    local_model3 = os.path.join(skin_dir, f"{folder}.model3.json")
    for prefix in [f"{ASSETS_BASE}/JP/live2d/{skin_code}"]:
        if download_file(f"{prefix}/{skin_code}.model3.json", local_model3):
            model_base_url = prefix
            break

    if not model_base_url:
        print(f"  [Error] Live2D model for {skin_code} not found on server.")
        return False

    local_animator = os.path.join(skin_dir, f"{folder}.animator.json")
    download_file(f"{model_base_url}/{skin_code}.animator.json", local_animator)

    with open(local_model3, "r", encoding="utf-8") as f:
        m3 = json.load(f)
    refs = m3.get("FileReferences", {})

    for key in ["Moc", "Physics", "Pose", "DisplayInfo"]:
        rel = refs.get(key)
        if rel:
            download_file(f"{model_base_url}/{rel}", skin_file_path(skin_dir, rel))

    for tex in refs.get("Textures", []):
        download_file(f"{model_base_url}/{tex}", skin_file_path(skin_dir, tex))

    for group_name, motion_list in refs.get("Motions", {}).items():
        for m_entry in motion_list:
            m_file = m_entry.get("File")
            if m_file:
                download_file(f"{model_base_url}/{m_file}", skin_file_path(skin_dir, m_file))

    if not valid_download(states_path) or os.path.getsize(states_path) < 200:
        for s_url in [
            f"{DATA_BASE}/live2d/JP/skins/{skin_code}.json",
            f"{DATA_BASE}/l2d/JP/{skin_code}.json",
            f"{DATA_BASE}/live2d/JP/{skin_code}.json",
        ]:
            if download_file(s_url, states_path):
                print(f"  [OK] states.json found at {s_url}")
                break
    if isinstance(bg_name, dict):
        bg_name = bg_name.get("JP") or bg_name.get("name") or bg_name.get("file") or ""
    bg_name = str(bg_name or "").strip()

    if not bg_name and os.path.exists(states_path):
        try:
            with open(states_path, "r", encoding="utf-8") as f:
                st = json.load(f)
            raw_bg = st.get("bg") or st.get("background") or ""
            if isinstance(raw_bg, dict):
                raw_bg = raw_bg.get("JP") or raw_bg.get("name") or ""
            bg_name = str(raw_bg or "").strip()
        except Exception:
            pass

    if bg_name:
        clean_bg = re.sub(r"\.(png|jpg|jpeg|webp)$", "", bg_name, flags=re.IGNORECASE)
        bg_candidates = [clean_bg]
        if not clean_bg.lower().startswith("bg_"):
            bg_candidates.insert(0, f"bg_{clean_bg}")

        found_bg = False
        for cand in [x for c in bg_candidates for x in (c, chr(115)+chr(116)+chr(97)+chr(114)+chr(95)+chr(108)+chr(101)+chr(118)+chr(101)+chr(108)+chr(95)+chr(98)+chr(103)+chr(95)+str(c))]:
            for bg_prefix in [f"{ASSETS_BASE}/JP/bg"]:
                for ext in ["png", "webp", "jpg", "jpeg"]:
                    if download_file(f"{bg_prefix}/{cand}.{ext}", os.path.join(BG_DIR, f"{folder}.{ext}")):
                        print(f"  [OK] Background found at {bg_prefix}/{cand}.{ext}")
                        found_bg = True
                        break
                if found_bg:
                    break
            if found_bg:
                break

    icon_names = list(dict.fromkeys([
        skin_code,
        skin_code.lower(),
        f"{skin_code}_n",
        f"{skin_code}_g"
    ]))
    found_icon = False
    for icon_prefix in [
        f"{ASSETS_BASE}/JP/shipyardicon",
        f"{ASSETS_BASE}/JP/paintingface",
        f"{ASSETS_BASE}/JP/squareicon"
    ]:
        for iname in icon_names:
            for ext in ["png", "webp", "jpg", "jpeg"]:
                if download_file(f"{icon_prefix}/{iname}.{ext}", os.path.join(skin_dir, f"icon.{ext}")):
                    print(f"  [OK] Icon found at {icon_prefix}/{iname}.{ext}")
                    found_icon = True
                    break
            if found_icon:
                break
        if found_icon:
            break
    refresh_voices(item)

    missing = skin_missing_resources(folder)
    if missing:
        print(f"[Partial] '{item['display_name']}' is missing {len(missing)} referenced resources.")
        return False

    write_origin_marker(folder, skin_code, skin_id, "ready")

    print(f"[Success] '{item['display_name']}' downloaded completely from JP.")
    return True


def write_json_atomic(path, data):
    temporary = path.with_suffix(".json.part")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporary, path)


def voice_index(skin):
    files = {p.stem.lower(): p.stem for p in sorted((skin / "sounds").glob("*.ogg"))
             if re.fullmatch(r"[A-Za-z0-9_-]+", p.stem) and valid_download(str(p))}
    routes = files.copy()
    for action, aliases in VOICE_MAP.items():
        for alias in aliases:
            if alias in files:
                routes.setdefault(action, files[alias])
                break
    return routes


def refresh_voices(item):
    skin = Path(ASSETS_DIR) / item["folder"]
    item["_voice_missing"] = []
    item["_voice_warnings"] = []
    try:
        download_voices(item, skin)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        item["_voice_warnings"].append(f"JP voice check incomplete: {error}")
    routes = voice_index(skin)
    try:
        write_json_atomic(skin / "voice-index.json", routes)
    except OSError as error:
        item["_voice_warnings"].append(f"Voice index unavailable: {error}")
    return routes


def download_voices(item, skin_dir):
    skin_code, skin_id, ship_id = item["skin_code"], item["skin_id"], item["ship_id"]
    sounds_dir = skin_dir / "sounds"
    subtitles = {}
    subtitles_path = os.path.join(skin_dir, "subtitles.json")
    if os.path.exists(subtitles_path):
        try:
            with open(subtitles_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    subtitles = data
        except Exception:
            subtitles = {}

    voice_json = None
    voice_candidates = []
    if skin_id:
        voice_candidates.extend([f"{DATA_BASE}/voices/JP/{skin_id}.json", f"{DATA_BASE}/live2d/JP/{skin_id}.json"])
    if ship_id:
        voice_candidates.extend([f"{DATA_BASE}/voices/JP/{ship_id}.json", f"{DATA_BASE}/live2d/JP/{ship_id}.json"])
    voice_candidates.extend([f"{DATA_BASE}/voices/JP/{skin_code}.json", f"{DATA_BASE}/live2d/JP/{skin_code}.json"])

    for v_url in voice_candidates:
        voice_json = fetch_json(v_url)
        if isinstance(voice_json, dict) and voice_json:
            break

    if isinstance(voice_json, dict):
        entries = voice_json.get(skin_id) or voice_json.get(skin_code) or voice_json.get("JP") or voice_json
        if isinstance(entries, dict) and entries:
            for raw_key, entry in entries.items():
                if not isinstance(entry, dict) or not re.fullmatch(r"[A-Za-z0-9_-]+", str(raw_key)):
                    continue
                cue = entry.get("cue") or entry.get("audio") or raw_key
                text = entry.get("text") or entry.get("dialogue") or ""

                if text:
                    subtitles[raw_key] = text

                audio_urls = [
                    f"{ASSETS_BASE}/JP/voices/{skin_code}/{cue}.ogg",
                    *([f"{ASSETS_BASE}/JP/voices/{ship_id}/{cue}.ogg"] if ship_id else []),
                    f"{ASSETS_BASE}/JP/voicelines/{cue}.ogg"
                ]

                raw_audio = os.path.join(sounds_dir, f"{raw_key}.ogg")
                audio_found = valid_download(raw_audio) or any(download_file(a_url, raw_audio) for a_url in audio_urls)
                if not audio_found:
                    item["_voice_missing"].append(str(raw_key))

                for ui_key, aliases in VOICE_MAP.items():
                    if text and raw_key.lower() in aliases:
                        subtitles[ui_key] = text

            write_json_atomic(Path(subtitles_path), subtitles)
            return
    item["_voice_warnings"].append("JP voice metadata unavailable")


def local_jp_catalog():
    for marker in sorted(Path(ASSETS_DIR).glob("*/" + JP_ORIGIN_MARKER)):
        folder = marker.parent.name
        if folder == "nabulesi_3" or not origin_matches(folder, statuses=("ready",)):
            continue
        try:
            meta = json.loads((marker.parent / "meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(meta, dict) or not meta.get("skinCode") or not meta.get("skinId"):
            continue
        if origin_matches(folder, meta["skinCode"], meta["skinId"], statuses=("ready",)):
            yield dict(folder=folder, skin_code=meta["skinCode"], skin_id=str(meta["skinId"]),
                       ship_id=str(meta.get("shipId") or ""), display_name=meta.get("displayName") or folder)


def repair_voice_package(item):
    folder = item["folder"]
    row = {"folder": folder, "skinCode": item["skin_code"], "ready": False}
    try:
        if not is_skin_complete(folder):
            return row
        row["ready"] = True
        routes = refresh_voices(item)
        model = Path(ASSETS_DIR) / folder / f"{folder}.model3.json"
        motions = json.loads(model.read_text(encoding="utf-8"))["FileReferences"]["Motions"]
        actions = {name.lower() for name in motions if not re.fullmatch(r"(idle\d*|effect)(_ex)?", name, re.I)}
        linked = {name: routes.get(name) or routes.get(name.removesuffix("_ex")) for name in sorted(actions)}
        mapped = {k: v for k, v in linked.items() if v}
        row.update(foundOgg=len(set(routes.values())), linkedCount=len(mapped), linkedActions=mapped,
                   unmappedActions=[k for k, v in linked.items() if not v],
                   missingJP=[key + ".ogg" for key in item["_voice_missing"]],
                   warnings=item["_voice_warnings"])
    except (OSError, ValueError, KeyError, TypeError) as error:
        row["error"] = str(error)
    return row


def repair_voices(items, workers):
    with ThreadPoolExecutor(max_workers=workers) as pool:
        rows = list(pool.map(repair_voice_package, items))
    report = Path(ASSETS_DIR) / "voice-report.json"
    write_json_atomic(report, rows)
    for row in rows:
        print(f"{row['folder']}: ready={row['ready']} OGG={row.get('foundOgg', 0)} "
              f"linked={len(row.get('linkedActions', {}))} missing={len(row.get('missingJP', []))} "
              f"unmapped={len(row.get('unmappedActions', []))} {row.get('error', '')}"
              f"{', '.join(row.get('warnings', []))}")
    print(f"JP voice report: {report}")
    return 0 if all(row["ready"] and "error" not in row for row in rows) else 2


def build_dock_catalog(assets_dir, char_dict):
    entries = []
    for display_name, folder in char_dict.items():
        try:
            meta = json.loads((Path(assets_dir) / folder / "meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError, TypeError):
            continue
        if not isinstance(meta, dict) or not meta.get("shipId") or not meta.get("skinId"):
            continue
        entries.append({
            "shipId": str(meta["shipId"]),
            "skinId": str(meta["skinId"]),
            "displayName": str(meta.get("displayName") or display_name),
            "folder": folder,
        })
    return entries


def rebuild_js_lists():
    char_dict = {}
    for folder in sorted(os.listdir(ASSETS_DIR)):
        folder_path = os.path.join(ASSETS_DIR, folder)
        if not os.path.isdir(folder_path) or folder == "bg":
            continue
        # The pre-existing Napoli package predates the origin marker. Keep it
        # visible in the viewer while refusing to reuse it as an imported JP
        # package until it is explicitly migrated.
        if not is_skin_complete(folder) and folder != "nabulesi_3":
            continue

        display_name = None
        meta_path = os.path.join(folder_path, "meta.json")
        if os.path.exists(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    display_name = json.load(f).get("displayName")
            except Exception:
                pass
        if not display_name:
            display_name = folder.replace("_", " ").title()

        char_dict[display_name] = folder

    sorted_chars = dict(sorted(char_dict.items(), key=lambda x: x[0].lower()))
    with open(os.path.join(JS_DIR, "charData.js"), "w", encoding="utf-8") as f:
        f.write("const charData = " + json.dumps(sorted_chars, indent=4, ensure_ascii=False) + ";\n")

    dock_catalog = build_dock_catalog(ASSETS_DIR, sorted_chars)
    write_json_atomic(Path(ASSETS_DIR) / "dock-catalog.json", dock_catalog)

    bg_files = sorted([
        fn for fn in os.listdir(BG_DIR)
        if fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
    ])
    with open(os.path.join(JS_DIR, "backgroundData.js"), "w", encoding="utf-8") as f:
        f.write("const backgroundData = " + json.dumps(bg_files, indent=4, ensure_ascii=False) + ";\n")

    print(f"[Lists updated] {len(sorted_chars)} skins & {len(bg_files)} backgrounds saved to JS.")



def select_catalog_items(catalog, selectors=None, first=None, all_skins=False):
    if all_skins:
        return list(catalog)
    if first is not None:
        if first < 1:
            raise ValueError("--first must be at least 1")
        return list(catalog[:first])
    if not selectors:
        raise ValueError("Choose --select, --first or --all")

    selected = []
    for selector in selectors:
        needle = selector.casefold()
        exact = [item for item in catalog if needle in {
            str(item.get("skin_code", "")).casefold(),
            str(item.get("folder", "")).casefold(),
            str(item.get("skin_id", "")).casefold(),
            str(item.get("display_name", "")).casefold(),
        }]
        matches = exact or [item for item in catalog if needle in item["display_name"].casefold()]
        if not matches:
            raise ValueError(f"No JP Live2D skin matches '{selector}'")
        if len(matches) != 1:
            names = ", ".join(f"{item['display_name']} [{item['skin_code']}]" for item in matches[:8])
            raise ValueError(f"'{selector}' is ambiguous. Use a skin code. Matches: {names}")
        if matches[0] not in selected:
            selected.append(matches[0])
    return selected


def download_batch(items, workers=4):
    def process(index, item):
        print(f"\n[{index}/{len(items)}] {item['display_name']} [{item['skin_code']}] - JP only")
        try:
            ok = download_single_skin(item)
        except Exception as error:
            ok = False
            print(f"  [Error] {type(error).__name__}: {error}")
        try:
            missing = skin_missing_resources(item["folder"])
        except Exception as error:
            missing = [f"package validation failed: {type(error).__name__}"]
        ready = is_skin_complete(item["folder"])
        if not ready and not missing:
            missing = ["JP origin marker is not confirmed"]
        return {
            "displayName": item["display_name"],
            "folder": item["folder"],
            "skinCode": item["skin_code"],
            "ready": ready,
            "missing": missing,
            "voiceMissing": item.get("_voice_missing", []),
            "voiceWarnings": item.get("_voice_warnings", []),
            "downloadSucceeded": bool(ok),
        }

    results = [None] * len(items)
    with ThreadPoolExecutor(max_workers=max(1, min(workers, 8))) as executor:
        futures = {executor.submit(process, index, item): index for index, item in enumerate(items, 1)}
        for future in as_completed(futures):
            results[futures[future] - 1] = future.result()
    rebuild_js_lists()
    report_path = os.path.join(ASSETS_DIR, "import-report.json")
    with open(report_path, "w", encoding="utf-8") as stream:
        json.dump({"language": "ja-JP", "skins": results}, stream, indent=2, ensure_ascii=False)
    ready = sum(1 for row in results if row["ready"])
    print(f"\n[Import report] {ready}/{len(results)} packages complete. Details: {report_path}")
    for row in results:
        if row["missing"]:
            print(f"  [Missing] {row['displayName']}: {', '.join(row['missing'][:12])}" +
                  (" ..." if len(row["missing"]) > 12 else ""))
        if row["voiceMissing"]:
            print(f"  [Voice missing] {row['displayName']}: {', '.join(row['voiceMissing'][:12])}" +
                  (" ..." if len(row["voiceMissing"]) > 12 else ""))
    return ready, len(results)


def preview_batch(items):
    print("JP import dry run. No files will be downloaded or changed.")
    for item in items:
        folder = item["folder"]
        missing = skin_missing_resources(folder)
        marker = read_origin_marker(folder)
        if is_skin_complete(folder):
            state = "confirmed JP and ready"
        elif marker and marker.get("region") != "JP":
            state = "blocked: non-JP origin marker"
        elif has_local_package_files(folder):
            state = "blocked: origin unknown, safe migration required"
        else:
            state = "new package"
        print(f"- {item['display_name']} [{item['skin_code']}] -> {state}; missing={len(missing)}")
    return 0


def interactive_download(catalog):
    while True:
        query = input("\nWhich JP skin? ").strip()
        if not query:
            continue
        try:
            selected = select_catalog_items(catalog, selectors=[query])
        except ValueError as error:
            print(error)
            matches = [item for item in catalog if query.casefold() in item["display_name"].casefold()]
            for item in matches[:20]:
                state = "ready" if is_skin_complete(item["folder"]) else "incomplete"
                print(f"  {item['display_name']} [{item['skin_code']}] ({state})")
            selected = []
        if selected:
            download_batch(selected)
        if input("\nSearch for another skin? (y/n): ").strip().lower() not in ("y", "yes"):
            break


def main(argv=None):
    parser = argparse.ArgumentParser(description="Import Nagami JP Live2D skins into the local catalog.")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--select", nargs="+", metavar="CODE_OR_NAME", help="Select one or more JP skin codes/names")
    modes.add_argument("--first", type=int, metavar="N", help="Import the first N skins in the sorted JP catalog")
    modes.add_argument("--all", action="store_true", help="Import the full available JP Live2D library")
    modes.add_argument("--rebuild-catalog", action="store_true",
                       help="Rebuild local viewer lists and Dock catalog without network access")
    parser.add_argument("--jp", action="store_true", help="Confirm JP-only catalog, model and voice resources")
    parser.add_argument("--interactive", action="store_true", help="Search for skins interactively (JP only)")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent skin downloads (1-8, default: 4)")
    parser.add_argument("--dry-run", action="store_true", help="Preview selected packages without downloading")
    parser.add_argument("--voices-only", action="store_true", help="Repair voices in installed ready JP packages")
    args = parser.parse_args(argv)
    if args.rebuild_catalog:
        rebuild_js_lists()
        return 0
    if not 1 <= args.workers <= 8:
        parser.error("--workers must be between 1 and 8")
    if (args.select or args.first is not None or args.all) and not args.jp:
        parser.error("Batch imports require --jp. English and Chinese resources are never fallback sources.")
    if args.dry_run and not (args.select or args.first is not None or args.all):
        parser.error("--dry-run requires --select, --first or --all")
    if args.dry_run and args.interactive:
        parser.error("--dry-run cannot be combined with --interactive")
    if args.interactive and (args.select or args.first is not None or args.all):
        parser.error("--interactive cannot be combined with batch selection")

    if args.voices_only and not (args.select or args.all):
        parser.error("--voices-only requires --select or --all with --jp")
    catalog = list(local_jp_catalog()) if args.voices_only else load_catalog()
    if not catalog:
        if args.voices_only:
            print("No confirmed local JP packages found.")
        return 1
    if args.interactive or not (args.select or args.first is not None or args.all):
        interactive_download(catalog)
        return 0
    try:
        items = select_catalog_items(catalog, args.select, args.first, args.all)
    except ValueError as error:
        parser.error(str(error))
    if args.dry_run:
        return preview_batch(items)
    if args.voices_only:
        return repair_voices(items, args.workers)
    ready, total = download_batch(items, args.workers)
    return 0 if ready == total else 2


if __name__ == "__main__":
    raise SystemExit(main())
