import base64
import os
import re
import json
import urllib.request
import urllib.parse
import urllib.error
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor, as_completed



BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
BG_DIR = os.path.join(ASSETS_DIR, "bg")
JS_DIR = os.path.join(BASE_DIR, "js")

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
    "touch_body": ["touch", "touch_1", "touch_body"],
    "touch_body_ex": ["touch_1_ex", "touch_body_ex"],
    "touch_special": ["touch2", "touch_2", "touch_special"],
    "touch_special_ex": ["touch_2_ex", "touch_special_ex"],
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
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

def download_file(url, dest_path, overwrite=False):
    if not overwrite and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
        return True
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
            if data and not data.lstrip().startswith(b"<!DOCTYPE"):
                with open(dest_path, "wb") as f:
                    f.write(data)
                return True
                with open(dest_path, "wb") as f:
                    f.write(data)
                return True
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return False
    except Exception:
        pass

    # Fallback via Windows curl.exe (follows redirects like 302/307 and bypasses urllib blocks)

    # Fallback via Windows curl.exe (follows redirects like 302/307 and bypasses urllib blocks)    
    try:
        res = subprocess.run(
            [
                "curl.exe", "-s", "-L", "-f",
                "-A", HEADERS["User-Agent"],
                "-e", HEADERS["Referer"],
                "-o", dest_path,
                url
            ],
            capture_output=True,
            timeout=30
        )
        if res.returncode == 0 and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
            return True
    except Exception:
        pass

    if os.path.exists(dest_path) and os.path.getsize(dest_path) == 0:
        os.remove(dest_path)
    return False

def slugify_folder(ship_name, skin_name):
    raw = f"{ship_name}_{skin_name}".lower()
    return re.sub(r"[^a-z0-9]+", "_", raw).strip("_")

def discover_new_skins():
    """Fetches the latest Live2D catalog (bypassing CDN cache)."""
    mapping = None
    ts = int(time.time())
    for url in [
        f"{DATA_BASE}/live2d/JP/l2d_mapping.json?v={ts}",
        f"{DATA_BASE}/live2d/EN/l2d_mapping.json?v={ts}",
    ]:
        try:
            mapping = fetch_json(url)
            if mapping:
                print(f"[Catalog] l2d_mapping loaded from {url}")
                break
        except Exception as e:
            print(f"  [Debug] {url} -> {e}")

    if not isinstance(mapping, dict):
        print("[Catalog] Could not fetch l2d_mapping.json â€“ continuing with local folders.")
        return {}
    states_map = {}
    for url in [
        f"{DATA_BASE}/live2d/JP/index.json?v={ts}",
        f"{DATA_BASE}/live2d/EN/index.json?v={ts}",
    ]:
        try:
            idx_data = fetch_json(url)
            if isinstance(idx_data, dict):
                for bucket in (idx_data.get("entries"), idx_data.get("skins"), idx_data):
                    if isinstance(bucket, dict) and len(bucket) > 10:
                        states_map = bucket
                        break
                if states_map:
                    print(f"[Catalog] index.json loaded from {url}")
                    break
        except Exception as e:
            print(f"  [Debug] {url} -> {e}")

    states_low = {str(k).lower(): v for k, v in states_map.items()}
    discovered = {}
    for ship_id, ship_info in mapping.items():
        if not isinstance(ship_info, dict):
            continue
        names_obj = ship_info.get("names") or {}
        ship_name = str(names_obj.get("EN") or names_obj.get("JP") or names_obj.get("CN") or ship_id).strip()
        skins_list = ship_info.get("skins") or []

        for skin in skins_list:
            if not isinstance(skin, dict):
                continue
            tags = [str(t).lower() for t in (skin.get("tags") or [])]
            # Only include actual Live2D skins (prevents duplicate default entries)
            if tags and not any("live2d" in t or "l2d" in t for t in tags):
                continue

            skin_code = str(skin.get("prefab") or "").strip()
            skin_names = skin.get("names") or {}
            skin_name = str(skin_names.get("EN") or skin_names.get("JP") or skin_names.get("CN") or "Default").strip()
            if skin_name.lower() == ship_name.lower():
                skin_name = "Default"

            skin_id = str(skin.get("id") or "").strip()
            bg_val = str(skin.get("bg") or "").strip()

            if not skin_code or not ship_name:
                continue

            folder = slugify_folder(ship_name, skin_name)
            display_name = f"{ship_name} - {skin_name}"
            discovered[folder] = {
                "display_name": display_name,
                "skin_code": skin_code,
                "ship_id": str(ship_id),
                "skin_id": skin_id,
                "bg": bg_val
            }

            skin_dir = os.path.join(ASSETS_DIR, folder)
            os.makedirs(skin_dir, exist_ok=True)
            meta_path = os.path.join(skin_dir, "meta.json")
            with open(meta_path, "w", encoding="utf-8") as f:
                json.dump({
                    "displayName": display_name,
                    "skinCode": skin_code,
                    "shipId": str(ship_id),
                    "skinId": skin_id,
                    "bg": bg_val
                }, f, indent=2, ensure_ascii=False)

    return discovered

def has_local_bg(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    if os.path.exists(os.path.join(skin_dir, ".no_bg")):
        return True
    return any(
        os.path.exists(os.path.join(BG_DIR, f"{folder}.{ext}"))
        and os.path.getsize(os.path.join(BG_DIR, f"{folder}.{ext}")) > 0
        for ext in ("png", "jpg", "jpeg", "webp")
    )

def has_local_icon(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    return any(
        os.path.exists(os.path.join(skin_dir, f"icon.{ext}"))
        and os.path.getsize(os.path.join(skin_dir, f"icon.{ext}")) > 0
        for ext in ("png", "webp", "jpg", "jpeg")
    )

def is_skin_already_synced(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    has_model = os.path.exists(os.path.join(skin_dir, f"{folder}.model3.json"))
    has_animator = os.path.exists(os.path.join(skin_dir, f"{folder}.animator.json"))
    has_states = os.path.exists(os.path.join(skin_dir, "states.json"))
    has_marker = os.path.exists(os.path.join(skin_dir, ".oath_synced_v2"))
    return has_model and has_animator and has_states and has_marker and has_local_bg(folder)


def sync_skin_assets(folder, meta_info):
    
    if is_skin_already_synced(folder):
        return

    skin_dir = os.path.join(ASSETS_DIR, folder)
    sounds_dir = os.path.join(skin_dir, "sounds")
    os.makedirs(sounds_dir, exist_ok=True)

    skin_code = meta_info.get("skinCode") or meta_info.get("skin_code") or folder
    skin_id = meta_info.get("skinId") or ""
    ship_id = meta_info.get("shipId") or ""

    # Search model3.json, moc3, textures & motions via EN -> JP -> CN (important for brand new skins!)
    model_base_url = None
    local_model3 = os.path.join(skin_dir, f"{folder}.model3.json")
    prefixes = [
        f"{ASSETS_BASE}/JP/live2d/{skin_code}",
        f"{ASSETS_BASE}/EN/live2d/{skin_code}",
        f"{ASSETS_BASE}/live2d/{skin_code}"
    ]
    model_candidates = [skin_code, skin_code.lower()]
    states_path = os.path.join(skin_dir, "states.json")
    if os.path.exists(states_path):
        try:
            with open(states_path, "r", encoding="utf-8") as f:
                st = json.load(f)
            if isinstance(st, dict):
                for k in ("prefab", "model", "l2d", "name", "key"):
                    val = st.get(k)
                    if isinstance(val, str) and val.strip():
                        model_candidates.append(val.strip())
        except Exception:
            pass
    model_candidates = list(dict.fromkeys([c for c in model_candidates if c]))

    model_base_url = None
    found_code = skin_code
    local_model3 = os.path.join(skin_dir, f"{folder}.model3.json")
    for cand in model_candidates:
        for prefix in (
            f"{ASSETS_BASE}/JP/live2d/{cand}",
            f"{ASSETS_BASE}/EN/live2d/{cand}",
            f"{ASSETS_BASE}/live2d/{cand}",
        ):
            if download_file(f"{prefix}/{cand}.model3.json", local_model3):
                model_base_url = prefix
                found_code = cand
                print(f"  [OK] [{folder}] Model found at {prefix}")
                break
        if model_base_url:
            break

    if not model_base_url:
        print(f"  [404] [{folder}] tried={model_candidates}")
        return

    local_animator = os.path.join(skin_dir, f"{folder}.animator.json")
    download_file(f"{model_base_url}/{found_code}.animator.json", local_animator)

    if model_base_url and os.path.exists(local_model3):
        try:
            with open(local_model3, "r", encoding="utf-8") as f:
                m3 = json.load(f)
            refs = m3.get("FileReferences", {})

            for key in ["Moc", "Physics", "Pose", "DisplayInfo"]:
                rel = refs.get(key)
                if rel:
                    download_file(f"{model_base_url}/{rel}", os.path.join(skin_dir, rel))

            for tex in refs.get("Textures", []):
                download_file(f"{model_base_url}/{tex}", os.path.join(skin_dir, tex))

            motions = refs.get("Motions", {})
            for group_name, motion_list in motions.items():
                for m_entry in motion_list:
                    m_file = m_entry.get("File")
                    if m_file:
                        download_file(f"{model_base_url}/{m_file}", os.path.join(skin_dir, m_file))
        except Exception as e:
            print(f"  [Warning] Error parsing {folder}.model3.json: {e}")

    # Load states.json from data.nagami.moe
    states_path = os.path.join(skin_dir, "states.json")
    if not os.path.exists(states_path) or os.path.getsize(states_path) < 200:
        state_urls = [
            f"{DATA_BASE}/live2d/JP/skins/{skin_code}.json",
            f"{DATA_BASE}/live2d/EN/skins/{skin_code}.json",
            f"{DATA_BASE}/live2d/skins/{skin_code}.json",
            f"{DATA_BASE}/live2d/JP/{skin_code}.json",
            f"{DATA_BASE}/l2d/JP/{skin_code}.json",
            f"{DATA_BASE}/live2d/EN/{skin_code}.json",
            f"{DATA_BASE}/l2d/EN/{skin_code}.json",
            f"{DATA_BASE}/live2d/{skin_code}.json",
            f"{DATA_BASE}/l2d/{skin_code}.json",
            f"{DATA_BASE}/{skin_code}.json",
        ]
        found_states = False
        for s_url in state_urls:
            if download_file(s_url, states_path):
                print(f"  [OK] states.json found at {s_url}")
                found_states = True
                break
        if not found_states:
            print(f"  [404] states.json not found for {skin_code}")

    # Download background image via EN -> JP -> CN
    bg_name = meta_info.get("bg")
    if isinstance(bg_name, dict):
        bg_name = bg_name.get("EN") or bg_name.get("name") or bg_name.get("file") or ""
    bg_name = str(bg_name or "").strip()
    
    # Download skin preview icon for the character selector cards
    icon_names = list(dict.fromkeys([
        skin_code,
        skin_code.lower(),
        f"{skin_code}_n",
        f"{skin_code}_g"
    ]))
    found_icon = False
    for icon_prefix in [
        f"{ASSETS_BASE}/JP/shipyardicon",
        f"{ASSETS_BASE}/EN/shipyardicon",
        f"{ASSETS_BASE}/shipyardicon",
        f"{ASSETS_BASE}/EN/paintingface",
        f"{ASSETS_BASE}/EN/squareicon",
        f"{ASSETS_BASE}/paintingface",
        f"{ASSETS_BASE}/squareicon"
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

    if not bg_name and os.path.exists(states_path):
        try:
            with open(states_path, "r", encoding="utf-8") as f:
                st = json.load(f)
            raw_bg = st.get("bg") or st.get("background") or ""
            if isinstance(raw_bg, dict):
                raw_bg = raw_bg.get("EN") or raw_bg.get("name") or ""
            bg_name = str(raw_bg or "").strip()
        except Exception:
            pass

    no_bg_marker = os.path.join(skin_dir, ".no_bg")
    if not has_local_bg(folder) and bg_name:
        clean_bg = re.sub(r"\.(png|jpg|jpeg|webp)$", "", bg_name, flags=re.IGNORECASE)
        bg_candidates = [clean_bg]
        if not clean_bg.lower().startswith("bg_"):
            bg_candidates.insert(0, f"bg_{clean_bg}")

        found_bg = False
        for cand in [x for c in bg_candidates for x in (c, chr(115)+chr(116)+chr(97)+chr(114)+chr(95)+chr(108)+chr(101)+chr(118)+chr(101)+chr(108)+chr(95)+chr(98)+chr(103)+chr(95)+str(c))]:
            for bg_prefix in [
                f"{ASSETS_BASE}/JP/bg",
                f"{ASSETS_BASE}/EN/bg",
                f"{ASSETS_BASE}/bg",
                f"{ASSETS_BASE}/EN/background",
                f"{ASSETS_BASE}/background"
            ]:
                for ext in ["png", "webp", "jpg", "jpeg"]:
                    if download_file(f"{bg_prefix}/{cand}.{ext}", os.path.join(BG_DIR, f"{folder}.{ext}"), overwrite=False):
                        print(f"  [OK] Background found at {bg_prefix}/{cand}.{ext}")
                        found_bg = True
                        break
                if found_bg:
                    break
            if found_bg:
                break

        if found_bg and os.path.exists(no_bg_marker):
            os.remove(no_bg_marker)
        elif not found_bg:
            with open(no_bg_marker, "w", encoding="utf-8") as f:
                f.write(bg_name)
    elif not bg_name and not has_local_bg(folder):
        with open(no_bg_marker, "w", encoding="utf-8") as f:
            f.write("none")

    # Download all standard & oath/promise voicelines (_ex, wedding, feeling5) + subtitles
    subtitles_path = os.path.join(skin_dir, "subtitles.json")
    subtitles = {}
    if os.path.exists(subtitles_path):
        try:
            with open(subtitles_path, "r", encoding="utf-8") as f:
                subtitles = json.load(f)
        except Exception:
            subtitles = {}

    voice_json = None
    voice_candidates = []
    if skin_id:
        voice_candidates.extend([f"{DATA_BASE}/voices/EN/{skin_id}.json", f"{DATA_BASE}/live2d/EN/{skin_id}.json", f"{DATA_BASE}/voices/JP/{skin_id}.json", f"{DATA_BASE}/live2d/JP/{skin_id}.json"])
    if ship_id:
        voice_candidates.extend([f"{DATA_BASE}/voices/EN/{ship_id}.json", f"{DATA_BASE}/live2d/EN/{ship_id}.json", f"{DATA_BASE}/voices/JP/{ship_id}.json", f"{DATA_BASE}/live2d/JP/{ship_id}.json"])
    voice_candidates.extend([f"{DATA_BASE}/voices/EN/{skin_code}.json"])

    for v_url in voice_candidates:
        try:
            voice_json = fetch_json(v_url)
            if voice_json:
                break
        except Exception:
            continue

    if isinstance(voice_json, dict):
        entries = voice_json.get(skin_id) or voice_json.get(skin_code) or voice_json.get("EN") or voice_json
        if isinstance(entries, dict):
            for raw_key, entry in entries.items():
                if not isinstance(entry, dict):
                    continue
                cue = entry.get("cue") or entry.get("audio") or raw_key
                text = entry.get("text") or entry.get("dialogue") or ""

                if text:
                    subtitles[raw_key] = text

                audio_urls = [
                    f"{ASSETS_BASE}/JP/voicelines/{cue}.ogg",
                    f"{ASSETS_BASE}/EN/voicelines/{cue}.ogg",
                    f"{ASSETS_BASE}/voicelines/{cue}.ogg",
                    f"{ASSETS_BASE}/EN/voices/{skin_code}/{cue}.ogg",
                    f"{ASSETS_BASE}/EN/voices/{ship_id}/{cue}.ogg",
                    f"{ASSETS_BASE}/voices/{skin_code}/{cue}.ogg",
                    f"{ASSETS_BASE}/voices/{ship_id}/{cue}.ogg"
                ]

                for a_url in audio_urls:
                    if download_file(a_url, os.path.join(sounds_dir, f"{raw_key}.ogg")):
                        break

                for ui_key, aliases in VOICE_MAP.items():
                    if raw_key.lower() in aliases:
                        if text:
                            subtitles[ui_key] = text
                        for a_url in audio_urls:
                            if download_file(a_url, os.path.join(sounds_dir, f"{ui_key}.ogg")):
                                break

            with open(subtitles_path, "w", encoding="utf-8") as f:
                json.dump(subtitles, f, indent=2, ensure_ascii=False)

    if os.path.exists(local_model3):
        with open(os.path.join(skin_dir, ".oath_synced_v2"), "w", encoding="utf-8") as f:
            f.write("ok")

def rebuild_js_lists(discovered_map):
    char_dict = {}
    for folder in sorted(os.listdir(ASSETS_DIR)):
        folder_path = os.path.join(ASSETS_DIR, folder)
        if not os.path.isdir(folder_path) or folder == "bg":
            continue
        model_file = os.path.join(folder_path, f"{folder}.model3.json")
        if not os.path.exists(model_file):
            continue

        display_name = None
        meta_path = os.path.join(folder_path, "meta.json")
        if os.path.exists(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    display_name = json.load(f).get("displayName")
            except Exception:
                pass
        if not display_name and folder in discovered_map:
            display_name = discovered_map[folder]["display_name"]
        if not display_name:
            display_name = folder.replace("_", " ").title()

        char_dict[display_name] = folder

    sorted_chars = dict(sorted(char_dict.items(), key=lambda x: x[0].lower()))
    with open(os.path.join(JS_DIR, "charData.js"), "w", encoding="utf-8") as f:
        f.write("const charData = " + json.dumps(sorted_chars, indent=4, ensure_ascii=False) + ";\n")

    bg_files = sorted([
        fn for fn in os.listdir(BG_DIR)
        if fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
    ])
    with open(os.path.join(JS_DIR, "backgroundData.js"), "w", encoding="utf-8") as f:
        f.write("const backgroundData = " + json.dumps(bg_files, indent=4, ensure_ascii=False) + ";\n")

    print(f"[Done] Updated {len(sorted_chars)} skins and {len(bg_files)} backgrounds in JS lists.")



def apply_changelog_updates():
    state_file = os.path.join(ASSETS_DIR, ".last_changelog_run")
    idx = fetch_json(f"{DATA_BASE}/changelog/index.json?v={int(time.time())}")
    if not isinstance(idx, dict):
        return
    runs = [r for r in (idx.get("runs") or []) if isinstance(r, dict) and str(r.get("run", "")).isdigit()]
    if not runs:
        return
    runs.sort(key=lambda r: int(r["run"]))
    latest_run = int(runs[-1]["run"])
    if not os.path.exists(state_file):
        with open(state_file, "w", encoding="utf-8") as f:
            f.write(str(latest_run))
        print(f"[Changelog] Initialized at run {latest_run}")
        return
    try:
        with open(state_file, "r", encoding="utf-8") as f:
            last_run = int(f.read().strip())
    except Exception:
        last_run = 0
    new_runs = [r for r in runs if int(r["run"]) > last_run]
    if not new_runs:
        return
    code_to_folder = {}
    for folder in os.listdir(ASSETS_DIR):
        mp = os.path.join(ASSETS_DIR, folder, "meta.json")
        if os.path.exists(mp):
            try:
                with open(mp, "r", encoding="utf-8") as f:
                    sc = str(json.load(f).get("skinCode") or "").strip().lower()
                if sc:
                    code_to_folder[sc] = folder
            except Exception:
                pass
    touched = set()
    for r in new_runs:
        l2d_counts = (r.get("counts") or {}).get("live2d") or {}
        if not (l2d_counts.get("updated") or l2d_counts.get("new")):
            continue
        run_id = r["run"]
        detail = fetch_json(f"{DATA_BASE}/changelog/{run_id}.json")
        if not isinstance(detail, dict):
            continue
        l2d_ds = (detail.get("datasets") or {}).get("live2d") or {}
        for bucket in ("updated", "new"):
            for entry in (l2d_ds.get(bucket) or []):
                if not isinstance(entry, dict):
                    continue
                k = str(entry.get("key") or "").strip().lower()
                if k in code_to_folder:
                    touched.add(code_to_folder[k])
    for folder in sorted(touched):
        sdir = os.path.join(ASSETS_DIR, folder)
        for fn in (".oath_synced_v2", ".no_bg", "states.json", f"{folder}.model3.json", f"{folder}.animator.json"):
            fp = os.path.join(sdir, fn)
            if os.path.exists(fp):
                os.remove(fp)
        print(f"[Changelog] Reset for update: {folder}")
    with open(state_file, "w", encoding="utf-8") as f:
        f.write(str(latest_run))

def reset_folder_for_resync(folder):
    sdir = os.path.join(ASSETS_DIR, folder)
    if not os.path.isdir(sdir):
        return False
    for fn in (".oath_synced_v2", ".no_bg", "states.json", f"{folder}.model3.json", f"{folder}.animator.json"):
        fp = os.path.join(sdir, fn)
        if os.path.exists(fp):
            try:
                os.remove(fp)
            except OSError:
                pass
    return True


def apply_catalog_diff_updates():
    try:
        import get_skin as gs
        catalog = gs.load_catalog() or []
    except Exception:
        return

    current_skins = {}
    for entry in catalog:
        if not isinstance(entry, dict):
            continue
        code = str(entry.get("skin_code") or "").strip().lower()
        if not code:
            continue
        current_skins[code] = {
            "name": str(entry.get("display_name") or code),
            "sig": json.dumps(entry, sort_keys=True, ensure_ascii=False),
            "folder": str(entry.get("folder") or "")
        }

    cache_path = os.path.join(BASE_DIR, "lib", "nagami-engine", "live2d_index_cache.json")
    old_skins = {}
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                raw_old = json.load(f)
            old_skins = {str(k).strip().lower(): v for k, v in raw_old.items()}
        except Exception:
            old_skins = {}

    if old_skins and current_skins:
        code_to_folder = {}
        for folder in os.listdir(ASSETS_DIR):
            mp = os.path.join(ASSETS_DIR, folder, "meta.json")
            if os.path.exists(mp):
                try:
                    with open(mp, "r", encoding="utf-8") as f:
                        sc = str(json.load(f).get("skinCode") or "").strip().lower()
                    if sc:
                        code_to_folder[sc] = folder
                except Exception:
                    pass

        for code, info in current_skins.items():
            if code in old_skins and old_skins[code].get("sig") != info["sig"]:
                target_folder = code_to_folder.get(code) or info.get("folder")
                if target_folder and os.path.isdir(os.path.join(ASSETS_DIR, target_folder)):
                    if reset_folder_for_resync(target_folder):
                        print(f"[Catalog Diff] Reset patched skin for update: {info['name']} ({target_folder})")

    if current_skins:
        try:
            os.makedirs(os.path.dirname(cache_path), exist_ok=True)
            with open(cache_path, "w", encoding="utf-8") as f:
                json.dump(current_skins, f, indent=2, ensure_ascii=False)
        except Exception:
            pass



def slugify_extra(ship_name, skin_name, fallback_id):
    raw = f"{ship_name}_{skin_name}".strip().lower()
    return re.sub(r"[^a-z0-9]+", "_", raw).strip("_") or f"skin_{fallback_id}"

def detect_skin_quotes(skin_id, ship_id, asset=""):
    sid = str(skin_id or "").strip()
    gid = str(ship_id or "").strip()
    base_sid = f"{gid}0" if gid else ""
    if not sid or sid == gid or sid == base_sid:
        return []
    sv = fetch_json(f"{DATA_BASE}/voices/JP/{sid}.json")
    bv = fetch_json(f"{DATA_BASE}/voices/JP/{base_sid}.json") if base_sid else {}
    if not isinstance(sv, dict):
        return []
    s_entries = sv.get(sid) or sv.get(asset) or sv
    b_entries = (bv.get(base_sid) or bv) if isinstance(bv, dict) else {}
    if not isinstance(s_entries, dict):
        return []
    out = []
    for k, v in s_entries.items():
        if not isinstance(v, dict): continue
        sc = v.get("cue") or v.get("audio") or ""
        b_ent = b_entries.get(k) if isinstance(b_entries, dict) else None
        bc = b_ent.get("cue") or b_ent.get("audio") or "" if isinstance(b_ent, dict) else ""
        if sc and sc != bc:
            out.append(k)
    return sorted(out)

def download_voices_and_subtitles(skin_dir, skin_id="", ship_id="", asset="", force=False):
    sub_path = os.path.join(skin_dir, "subtitles.json")
    sounds_dir = os.path.join(skin_dir, "sounds")
    if os.path.exists(sub_path) and os.path.isdir(sounds_dir) and len(os.listdir(sounds_dir)) > 0 and not force:
        return True
    candidates = []
    for sid in [str(skin_id or "").strip(), str(ship_id or "").strip()]:
        if sid:
            candidates += [f"{DATA_BASE}/voices/EN/{sid}.json", f"{DATA_BASE}/live2d/EN/{sid}.json", f"{DATA_BASE}/voices/JP/{sid}.json", f"{DATA_BASE}/live2d/JP/{sid}.json"]
    if asset:
        candidates.append(f"{DATA_BASE}/voices/EN/{urllib.parse.quote(asset)}.json")
    merged = {}
    for v_url in candidates:
        vj = fetch_json(v_url)
        if isinstance(vj, dict):
            entries = vj.get(str(skin_id)) or vj.get(str(ship_id)) or vj.get(asset) or vj.get("EN") or vj
            if isinstance(entries, dict):
                for k, v in entries.items():
                    if isinstance(v, dict) and k not in merged:
                        merged[k] = v
            if merged and "/EN/" in v_url:
                break
    if not merged:
        return False
    subtitles = json.load(open(sub_path, encoding="utf-8")) if os.path.exists(sub_path) else {}
    for raw_key, entry in merged.items():
        cue = entry.get("cue") or entry.get("audio") or raw_key
        text = entry.get("text") or entry.get("dialogue") or ""
        if text:
            subtitles[raw_key] = text
        dest_ogg = os.path.join(sounds_dir, f"{raw_key}.ogg")
        if os.path.exists(dest_ogg) and not force:
            continue
        for a_url in [f"{ASSETS_BASE}/JP/voicelines/{cue}.ogg", f"{ASSETS_BASE}/EN/voicelines/{cue}.ogg", f"{ASSETS_BASE}/voicelines/{cue}.ogg", f"{ASSETS_BASE}/EN/voices/{asset}/{cue}.ogg", f"{ASSETS_BASE}/voices/{asset}/{cue}.ogg"]:
            if download_file(a_url, dest_ogg, overwrite=force):
                break
    if subtitles:
        os.makedirs(skin_dir, exist_ok=True)
        open(sub_path, "w", encoding="utf-8").write(json.dumps(subtitles, ensure_ascii=False, indent=2))
    return bool(subtitles)

def download_bg(bg_id):
    bg_id = str(bg_id or "").strip()
    if not bg_id: return ""
    os.makedirs(os.path.join(ASSETS_DIR, "bg"), exist_ok=True)
    for cand in (f"{bg_id}.png", f"bg_{bg_id}.png", f"star_level_bg_{bg_id}.png"):
        bd = os.path.join(ASSETS_DIR, "bg", cand)
        if os.path.exists(bd) or download_file(f"{ASSETS_BASE}/JP/bg/{urllib.parse.quote(cand)}", bd, overwrite=False):
            return cand
    return ""

def download_icon(asset, sdir, force=False):
    i_dest = os.path.join(sdir, "icon.png")
    if os.path.exists(i_dest) and not force: return True
    for sub in ("shipyardicon", "paintingface", "squareicon"):
        if download_file(f"{ASSETS_BASE}/JP/{sub}/{urllib.parse.quote(asset)}.png", i_dest, overwrite=force):
            return True
    return False
def build_offline_spine_bundle(skin_dir, model_meta):
    layers_payload = []
    for layer in model_meta.get("layers", []):
        atlas_fn, skel_fn = layer.get("atlas"), layer.get("skel")
        tex_fns = layer.get("textures") or []
        if not atlas_fn or not skel_fn: continue
        ap, sp = os.path.join(skin_dir, atlas_fn), os.path.join(skin_dir, skel_fn)
        if not (os.path.exists(ap) and os.path.exists(sp)): return False
        textures_b64 = {}
        for tfn in tex_fns:
            tp = os.path.join(skin_dir, tfn)
            if not os.path.exists(tp): return False
            textures_b64[tfn] = "data:image/png;base64," + base64.b64encode(open(tp, "rb").read()).decode("ascii")
        layers_payload.append({
            "name": layer.get("name", ""), "atlas": open(ap, "r", encoding="utf-8", errors="ignore").read(),
            "skelBase64": base64.b64encode(open(sp, "rb").read()).decode("ascii"), "textures": textures_b64,
            "startingAnimation": layer.get("startingAnimation", "normal"), "loop": bool(layer.get("loop", True)),
            "initialSkin": layer.get("initialSkin", "default"), "timeScale": float(layer.get("timeScale", 1.0)),
            "defaultMix": float(layer.get("defaultMix", 0.2)), "position": layer.get("position", [0.0, 0.0]),
            "scale": layer.get("scale", [1.0, 1.0]), "order": int(layer.get("order", 0)), "sortingOrder": int(layer.get("sortingOrder", 0)),
        })
    if not layers_payload: return False
    bundle = {"asset": model_meta.get("asset", ""), "hitAreas": model_meta.get("hitAreas", []), "layers": layers_payload}
    open(os.path.join(skin_dir, "spine_bundle.js"), "w", encoding="utf-8").write("window.__ACTIVE_SPINE_BUNDLE__ = " + json.dumps(bundle, ensure_ascii=False) + ";\n")
    return True

RARITY_BG_MAP = {}

def resolve_and_download_bg(bg_code, force=False):
    raw = str(bg_code or "").strip()
    if not raw:
        return ""
    clean = re.sub(r"\.(png|jpg|jpeg|webp)$", "", raw, flags=re.IGNORECASE)
    cands = [f"star_level_bg_{clean}", clean] if clean.isdigit() else [clean, f"bg_{clean}"]
    for cand in cands:
        for ext in ("png", "webp", "jpg"):
            dest = os.path.join(BG_DIR, f"{cand}.{ext}")
            if os.path.exists(dest) and os.path.getsize(dest) > 0:
                return f"{cand}.{ext}"
        for prefix in (f"{ASSETS_BASE}/JP/background", f"{ASSETS_BASE}/JP/bg", f"{ASSETS_BASE}/EN/background", f"{ASSETS_BASE}/background"):
            dest = os.path.join(BG_DIR, f"{cand}.png")
            if download_file(f"{prefix}/{urllib.parse.quote(cand)}.png", dest, overwrite=force):
                return f"{cand}.png"
    return ""

def sync_dynamic_skin(entry, force=False):
    sid, asset = str(entry.get("id") or "").strip(), str(entry.get("asset") or "").strip()
    if not sid or not asset: return None
    ship_id = sid[:-1] if len(sid) >= 5 else ""
    ship_en = (entry.get("shipName") or {}).get("EN") or (entry.get("displayName") or {}).get("EN") or asset
    skin_en = (entry.get("skinName") or {}).get("EN") or "Default"
    folder = f"dyn_{slugify_extra(ship_en, skin_en, sid)}"
    sdir = os.path.join(ASSETS_DIR, folder)
    os.makedirs(sdir, exist_ok=True)
    if os.path.exists(os.path.join(sdir, "spine_bundle.js")) and not force:
        download_voices_and_subtitles(sdir, sid, ship_id, asset, force=False)
        return folder
    m_meta = fetch_json(f"{DATA_BASE}/spine/JP/models/{urllib.parse.quote(asset)}.json")
    if not isinstance(m_meta, dict) or not m_meta.get("layers"): return None
    s_meta = fetch_json(f"{DATA_BASE}/spine/JP/skins/{urllib.parse.quote(sid)}.json") or {}
    open(os.path.join(sdir, "spine_model.json"), "w", encoding="utf-8").write(json.dumps(m_meta, indent=2, ensure_ascii=False))
    if s_meta: open(os.path.join(sdir, "spine_skin.json"), "w", encoding="utf-8").write(json.dumps(s_meta, indent=2, ensure_ascii=False))
    files = set(m_meta.get("files") or [])
    for lyr in m_meta.get("layers", []):
        files.update([x for x in [lyr.get("skel"), lyr.get("atlas")] + (lyr.get("textures") or []) if x])
    for fn in sorted(files):
        dest = os.path.join(sdir, fn)
        if not os.path.exists(dest) or force:
            if not download_file(f"{ASSETS_BASE}/JP/spinepainting/{urllib.parse.quote(asset)}/{urllib.parse.quote(fn)}", dest, overwrite=force): return None
    p_dest = os.path.join(sdir, "painting.png")
    has_p = (os.path.exists(p_dest) and not force) or bool(download_file(f"{ASSETS_BASE}/JP/painting/{urllib.parse.quote(asset)}.png", p_dest, overwrite=force))
    download_icon(asset, sdir, force=force)
    bg_file = resolve_and_download_bg(s_meta.get("background") or entry.get("background") or "", force=force)
    if not build_offline_spine_bundle(sdir, m_meta): return None
    download_voices_and_subtitles(sdir, sid, ship_id, asset, force=force)
    download_painting_face(asset, sdir, force=force)
    meta = {"skinId": sid, "shipId": ship_id, "asset": asset, "shipName": ship_en, "skinName": skin_en, "displayName": f"{ship_en} - {skin_en}", "mode": "dual" if has_p else "spine", "hasPainting": has_p, "bg": bg_file}
    open(os.path.join(sdir, "meta.json"), "w", encoding="utf-8").write(json.dumps(meta, indent=2, ensure_ascii=False))
    return folder
def download_painting_face(asset, sdir, force=False):
    pf_dest = os.path.join(sdir, "painting_face.json")
    if os.path.exists(pf_dest) and not force:
        return True
    pf_data = None
    pf_data = fetch_json(f"{DATA_BASE}/paintingface/JP/skins/{urllib.parse.quote(asset)}.json")
    if not isinstance(pf_data, dict) or not pf_data.get("layers") or not pf_data.get("faces"):
        return False
    rel_files = set()
    for lyr in pf_data.get("layers", []):
        if lyr.get("file"): rel_files.add(lyr["file"])
    for fc in pf_data.get("faces", []):
        if fc.get("file"): rel_files.add(fc["file"])
        if fc.get("subFile"): rel_files.add(fc["subFile"])
    for rf in sorted(rel_files):
        clean_rf = rf.lstrip("/")
        local_p = os.path.join(sdir, "pf", *clean_rf.split("/"))
        os.makedirs(os.path.dirname(local_p), exist_ok=True)
        if not os.path.exists(local_p) or force:
            if not download_file(f"{ASSETS_BASE}/JP/paintingface/{urllib.parse.quote(asset)}/{clean_rf}", local_p, overwrite=force):
                download_file(f"{ASSETS_BASE}/JP/paintingface/{urllib.parse.quote(asset)}/{clean_rf}", local_p, overwrite=force)
    open(pf_dest, "w", encoding="utf-8").write(json.dumps(pf_data, ensure_ascii=False))
    return True

def sync_static_ship(ship, force=False):
    asset = str(ship.get("painting") or "").strip()
    gid = str(ship.get("groupId") or "").strip()
    sid = str(ship.get("skinId") or ship.get("templateId") or "").strip()
    if not asset:
        return None
    ship_names = ship.get("shipName") or ship.get("names") or {}
    skin_names = ship.get("skinName") or {}
    ship_en = (ship_names.get("EN") or ship_names.get("JP") or asset).strip()
    raw_skin_en = (skin_names.get("EN") or skin_names.get("JP") or "").strip()
    is_default = (not raw_skin_en) or (raw_skin_en.lower() == ship_en.lower()) or (gid and sid == f"{gid}0")
    skin_en = "Default" if is_default else raw_skin_en
    display_name = f"{ship_en} - {skin_en}"
    folder = f"static_{slugify_extra(ship_en, skin_en, sid or asset)}"
    sdir = os.path.join(ASSETS_DIR, folder)
    p_dest = os.path.join(sdir, "painting.png")
    if os.path.exists(p_dest) and not force:
        download_voices_and_subtitles(sdir, sid, gid, asset, force=False)
        download_painting_face(asset, sdir, force=False)
        return folder
    os.makedirs(sdir, exist_ok=True)
    if not download_file(f"{ASSETS_BASE}/JP/painting/{urllib.parse.quote(asset)}.png", p_dest, overwrite=force):
        if not download_file(f"{ASSETS_BASE}/EN/painting/{urllib.parse.quote(asset)}.png", p_dest, overwrite=force):
            try:
                if not os.listdir(sdir):
                    os.rmdir(sdir)
            except Exception:
                pass
            return None
    download_icon(asset, sdir, force=force)
    download_voices_and_subtitles(sdir, sid, gid, asset, force=force)
    download_painting_face(asset, sdir, force=force)
    sq = [] if is_default else detect_skin_quotes(sid, gid, asset)
    raw_bg = ""
    tags = ship.get("tags") or []
    if asset:
        sk_detail = fetch_json(f"{DATA_BASE}/paintingface/JP/skins/{urllib.parse.quote(asset)}.json") or {}
        if isinstance(sk_detail, dict):
            raw_bg = sk_detail.get("background") or ""
            if not raw_bg:
                for v in (sk_detail.get("variants") or []):
                    if isinstance(v, dict) and v.get("background"):
                        raw_bg = v.get("background")
                        break
    if not raw_bg:
        r_val = int(ship.get("_rarity") or 4)
        if "retrofit" in skin_en.lower() and r_val < 6:
            r_val += 1
        raw_bg = ""
    bg_file = resolve_and_download_bg(raw_bg, force=force)
    meta = {
        "skinId": sid,
        "shipId": gid,
        "asset": asset,
        "shipName": ship_en,
        "skinName": skin_en,
        "displayName": display_name,
        "mode": "static",
        "hasPainting": True,
        "bg": bg_file,
        "skinQuotes": sq
    }
    open(os.path.join(sdir, "meta.json"), "w", encoding="utf-8").write(json.dumps(meta, indent=2, ensure_ascii=False))
    return folder

def existing_assets():
    seen = set()
    for folder in os.listdir(ASSETS_DIR):
        sdir = os.path.join(ASSETS_DIR, folder)
        if not os.path.isdir(sdir) or folder == "bg": continue
        seen.add(folder.lower())
        mp = os.path.join(sdir, "meta.json")
        if os.path.exists(mp):
            try:
                m = json.load(open(mp, encoding="utf-8"))
                if m.get("asset"): seen.add(str(m["asset"]).lower())
            except Exception: pass
    return seen

def rebuild_extra_skins_js():
    entries = {}
    for folder in sorted(os.listdir(ASSETS_DIR)):
        sdir = os.path.join(ASSETS_DIR, folder)
        if not os.path.isdir(sdir) or folder == "bg": continue
        mp = os.path.join(sdir, "meta.json")
        meta = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else {}
        hl, hs, hp = os.path.exists(os.path.join(sdir, f"{folder}.model3.json")), os.path.exists(os.path.join(sdir, "spine_bundle.js")), os.path.exists(os.path.join(sdir, "painting.png"))
        if not (hl or hs or hp): continue
        mode = "dual" if (hl and hs) else ("live2d" if hl else ("dynamic" if hs else "static"))
        entries[folder] = {"folder": folder, "displayName": meta.get("displayName") or folder, "mode": mode, "hasLive2D": hl, "hasSpine": hs, "hasStatic": hp, "bg": meta.get("bg") or ""}
    open(os.path.join(BASE_DIR, "js", "extraSkinsData.js"), "w", encoding="utf-8").write("const extraSkinsData = " + json.dumps(entries, indent=2, ensure_ascii=False) + ";\n")
    print(f"[Extra Skins] Updated js/extraSkinsData.js ({len(entries)} entries)")
    cd_path = os.path.join(BASE_DIR, "js", "charData.js")
    cd = {}
    if os.path.exists(cd_path):
        raw_cd = open(cd_path, encoding="utf-8").read()
        m_cd = re.search(r"const\s+charData\s*=\s*(\{.*\});", raw_cd, re.S)
        if m_cd:
            try:
                cd = json.loads(m_cd.group(1))
            except Exception:
                cd = {}
    valid_folders = set(entries.keys())
    cd = {k: v for k, v in cd.items() if v in valid_folders}
    for fld, info in entries.items():
        dn = info.get("displayName") or fld
        if dn not in cd:
            cd[dn] = fld
    cd = dict(sorted(cd.items(), key=lambda kv: kv[0].lower()))
    open(cd_path, "w", encoding="utf-8").write("const charData = " + json.dumps(cd, indent=2, ensure_ascii=False) + ";\n")
    print(f"[charData] Synced js/charData.js ({len(cd)} entries)")


def ask_skin_types(args):
    flag_map = {"--l2d": "l2d", "--live2d": "l2d", "--dynamic": "dynamic", "--spine": "dynamic", "--dualform": "dualform", "--dual": "dualform", "--static": "static"}
    chosen = {flag_map[a.lower()] for a in args if a.lower() in flag_map}
    if "--all" in [a.lower() for a in args]:
        return {"l2d", "dynamic", "dualform", "static"}
    if chosen:
        return chosen
    print("\nWhich skin types should be downloaded?")
    print("  [1] Live2D (l2d)")
    print("  [2] Dynamic / Spine (dynamic)")
    print("  [3] Dual-Form (dualform)")
    print("  [4] Static (static)")
    print("  [all] All 4 types")
    raw = input("Selection (e.g. 1,2,3 or l2d,dynamic,dualform): ").strip().lower()
    if not raw or raw == "all":
        return {"l2d", "dynamic", "dualform", "static"}
    aliases = {"1": "l2d", "l2d": "l2d", "live2d": "l2d", "2": "dynamic", "dynamic": "dynamic", "dyn": "dynamic", "spine": "dynamic", "3": "dualform", "dualform": "dualform", "dual": "dualform", "4": "static", "static": "static"}
    for tok in re.split(r"[\s,;+]+", raw):
        if tok in aliases:
            chosen.add(aliases[tok])
    return chosen or {"l2d", "dynamic", "dualform", "static"}

if __name__ == "__main__":
    import sys
    raw_args = sys.argv[1:]
    force_mode = "--force" in raw_args
    no_engine = "--no-engine" in raw_args
    filter_terms = [a.lower() for a in raw_args if not a.startswith("--")]
    selected_types = ask_skin_types(raw_args)
    print(f"=== Syncing Types: {', '.join(sorted(selected_types))} ===")

    if not no_engine:
        try:
            import update_engine
            update_engine.sync_engine()
        except Exception as e:
            print(f"[Engine] Warning: {e}")

    apply_changelog_updates()
    apply_catalog_diff_updates()
    discovered = discover_new_skins()

    sp_idx = fetch_json(f"{DATA_BASE}/spine/index.json") or {}
    sp_raw = sp_idx.get("skins") or {}
    dyn_items = [v for v in (sp_raw.values() if isinstance(sp_raw, dict) else sp_raw) if isinstance(v, dict) and v.get("available", True) and "JP" in (v.get("servers") or [])]

    def _nk(s): return re.sub(r"[^a-z0-9]+", "", str(s or "").lower())
    l2d_norms = {_nk(v["display_name"]) for v in discovered.values()}
    dyn_norms = set()
    for v in dyn_items:
        sh = (v.get("shipName") or {}).get("EN") or (v.get("displayName") or {}).get("EN") or ""
        sk = (v.get("skinName") or {}).get("EN") or "Default"
        dyn_norms.add(_nk(f"{sh} - {sk}"))
    dual_norms = l2d_norms & dyn_norms

    # 1. Live2D & Dual-Form Live2D part
    if "l2d" in selected_types or "dualform" in selected_types:
        l2d_folders = []
        for fld, info in sorted(discovered.items()):
            is_dual = _nk(info["display_name"]) in dual_norms
            if (is_dual and "dualform" in selected_types) or (not is_dual and "l2d" in selected_types):
                if not filter_terms or any(t in fld.lower() or t in info["display_name"].lower() for t in filter_terms):
                    l2d_folders.append(fld)
        if force_mode:
            for fld in l2d_folders: reset_folder_for_resync(fld)
        print(f"[Live2D/Dual] Syncing {len(l2d_folders)} Live2D skin(s)...")
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = {ex.submit(sync_skin_assets, fld, {"skinCode": discovered[fld]["skin_code"], "skinId": discovered[fld]["skin_id"], "shipId": discovered[fld]["ship_id"], "bg": discovered[fld]["bg"]}): fld for fld in l2d_folders}
            for i, fut in enumerate(as_completed(futs), 1):
                print(f"  [L2D {i}/{len(l2d_folders)}] Synced {fut.result()}")
        rebuild_js_lists(discovered)

    # 2. Dynamic & Dual-Form Dynamic part
    if "dynamic" in selected_types or "dualform" in selected_types:
        target_dyn = []
        for v in dyn_items:
            sh = (v.get("shipName") or {}).get("EN") or (v.get("displayName") or {}).get("EN") or v.get("asset") or ""
            sk = (v.get("skinName") or {}).get("EN") or "Default"
            disp = f"{sh} - {sk}"
            is_dual = _nk(disp) in dual_norms
            if (is_dual and "dualform" in selected_types) or (not is_dual and "dynamic" in selected_types):
                if not filter_terms or any(t in disp.lower() or t in str(v.get("asset") or "").lower() for t in filter_terms):
                    target_dyn.append(v)
        print(f"[Dynamic/Dual] Syncing {len(target_dyn)} Dynamic skin(s)...")
        with ThreadPoolExecutor(max_workers=6) as ex:
            futs = {ex.submit(sync_dynamic_skin, it, force_mode): it for it in target_dyn}
            for i, fut in enumerate(as_completed(futs), 1):
                it, res = futs[fut], fut.result()
                print(f"  [Dyn {i}/{len(target_dyn)}] {'Ready' if res else 'Skipped'}: {(it.get('displayName') or {}).get('EN') or it.get('asset')} -> {res or '-'}")
                if i % 15 == 0: rebuild_extra_skins_js()

    # 3. Static (all skins, defaults, and retrofits via paintingface/index.json)
    if "static" in selected_types:
        s_idx = fetch_json(f"{DATA_BASE}/ships/index.json") or {}
        rarity_by_gid = {str(sh.get("groupId")): int(sh.get("rarity") or 4) for sh in (s_idx.get("ships") or []) if isinstance(sh, dict) and sh.get("groupId")}
        p_idx = fetch_json(f"{DATA_BASE}/paintingface/index.json") or {}
        ships = [s for s in (p_idx.get("entries") or []) if isinstance(s, dict) and "JP" in (s.get("servers") or [])]
        for s in ships:
            s["_rarity"] = rarity_by_gid.get(str(s.get("groupId") or ""), 4)
        seen = existing_assets()
        if not force_mode:
            ships = [s for s in ships if str(s.get("painting") or "").lower() not in seen]
        if filter_terms:
            ships = [
                s for s in ships
                if any(
                    t in f"{s.get('painting','')} {(s.get('shipName') or {}).get('EN','')} {(s.get('skinName') or {}).get('EN','')}".lower()
                    for t in filter_terms
                )
            ]
        print(f"[Static] Syncing {len(ships)} Static skin/ship artwork(s)...")
        with ThreadPoolExecutor(max_workers=6) as ex:
            futs = {ex.submit(sync_static_ship, sh, force_mode): sh for sh in ships}
            for i, fut in enumerate(as_completed(futs), 1):
                sh, res = futs[fut], fut.result()
                lbl = f"{(sh.get('shipName') or {}).get('EN') or sh.get('painting')} - {(sh.get('skinName') or {}).get('EN') or 'Default'}"
                print(f"  [Static {i}/{len(ships)}] {'Ready' if res else 'Skipped'}: {lbl} -> {res or '-'}")
                if i % 25 == 0: rebuild_extra_skins_js()

    rebuild_extra_skins_js()





