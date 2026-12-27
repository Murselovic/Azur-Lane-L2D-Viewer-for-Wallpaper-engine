import os
import re
import json
import time
import subprocess
import urllib.request
import urllib.error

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
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
    except Exception:
        pass

    tmp = os.path.join(BASE_DIR, ".tmp_json")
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
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return False
    except Exception:
        pass

    res = subprocess.run(
        ["curl.exe", "-s", "-L", "-f", "-A", HEADERS["User-Agent"], "-e", HEADERS["Referer"], "-o", dest_path, url],
        capture_output=True, timeout=30
    )
    if res.returncode == 0 and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
        return True

    if os.path.exists(dest_path) and os.path.getsize(dest_path) == 0:
        os.remove(dest_path)
    return False


def slugify_folder(ship_name, skin_name):
    raw = f"{ship_name}_{skin_name}".lower()
    return re.sub(r"[^a-z0-9]+", "_", raw).strip("_")


def is_skin_complete(folder):
    skin_dir = os.path.join(ASSETS_DIR, folder)
    return all(
        os.path.exists(os.path.join(skin_dir, fn)) and os.path.getsize(os.path.join(skin_dir, fn)) >= (200 if fn == chr(115)+chr(116)+chr(97)+chr(116)+chr(101)+chr(115)+chr(46)+chr(106)+chr(115)+chr(111)+chr(110) else 1)
        for fn in (f"{folder}.model3.json", f"{folder}.animator.json", "states.json")
    )
def load_catalog():
    print("Loading Live2D catalog...")
    ts = int(time.time())
    mapping = None
    for url in [
        f"{DATA_BASE}/live2d/JP/l2d_mapping.json?v={ts}",
        f"{DATA_BASE}/live2d/EN/l2d_mapping.json?v={ts}",
    ]:
        mapping = fetch_json(url)
        if isinstance(mapping, dict):
            break

    if not isinstance(mapping, dict):
        print("[Error] Could not load catalog.")
        return []

    catalog_list = []
    for ship_id, ship_info in mapping.items():
        if not isinstance(ship_info, dict):
            continue
        names_obj = ship_info.get("names") or {}
        ship_name = str(names_obj.get("EN") or names_obj.get("JP") or names_obj.get("CN") or ship_id).strip()

        for skin in (ship_info.get("skins") or []):
            if not isinstance(skin, dict):
                continue
            tags = [str(t).lower() for t in (skin.get("tags") or [])]
            if tags and not any("live2d" in t or "l2d" in t for t in tags):
                continue

            skin_code = str(skin.get("prefab") or "").strip()
            skin_names = skin.get("names") or {}
            skin_name = str(skin_names.get("EN") or skin_names.get("JP") or skin_names.get("CN") or "Default").strip()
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
                "bg": str(skin.get("bg") or "").strip(),
                "raw_skin": skin
            })

    catalog_list.sort(key=lambda x: x["display_name"].lower())
    return catalog_list
def download_single_skin(item, force=False):
    folder = item["folder"]
    skin_code = item["skin_code"]
    ship_id = item["ship_id"]
    skin_id = item["skin_id"]
    bg_name = item["bg"]

    if not force and is_skin_complete(folder):
        print("Skin already downloaded!")
        return False

    skin_dir = os.path.join(ASSETS_DIR, folder)
    sounds_dir = os.path.join(skin_dir, "sounds")
    os.makedirs(sounds_dir, exist_ok=True)

    with open(os.path.join(skin_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump({
            "displayName": item["display_name"],
            "skinCode": skin_code,
            "shipId": ship_id,
            "skinId": skin_id,
            "bg": bg_name
        }, f, indent=2, ensure_ascii=False)

    states_path = os.path.join(skin_dir, "states.json")
    if False:
        with open(states_path, "w", encoding="utf-8") as f:
            json.dump(item["raw_skin"], f, indent=2, ensure_ascii=False)

    print(f"\n[Download] Downloading '{item['display_name']}' ({skin_code})...")

    model_base_url = None
    local_model3 = os.path.join(skin_dir, f"{folder}.model3.json")
    for prefix in [
        f"{ASSETS_BASE}/JP/live2d/{skin_code}",
        f"{ASSETS_BASE}/EN/live2d/{skin_code}",
        f"{ASSETS_BASE}/live2d/{skin_code}"
    ]:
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
            download_file(f"{model_base_url}/{rel}", os.path.join(skin_dir, rel))

    for tex in refs.get("Textures", []):
        download_file(f"{model_base_url}/{tex}", os.path.join(skin_dir, tex))

    for group_name, motion_list in refs.get("Motions", {}).items():
        for m_entry in motion_list:
            m_file = m_entry.get("File")
            if m_file:
                download_file(f"{model_base_url}/{m_file}", os.path.join(skin_dir, m_file))

    if not os.path.exists(states_path) or os.path.getsize(states_path) < 200:
        for s_url in [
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
        ]:
            if download_file(s_url, states_path):
                print(f"  [OK] states.json found at {s_url}")
                break
    if isinstance(bg_name, dict):
        bg_name = bg_name.get("EN") or bg_name.get("name") or bg_name.get("file") or ""
    bg_name = str(bg_name or "").strip()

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

    if bg_name:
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
                    if download_file(f"{bg_prefix}/{cand}.{ext}", os.path.join(BG_DIR, f"{folder}.{ext}"), overwrite=True):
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
    subtitles = {}
    subtitles_path = os.path.join(skin_dir, "subtitles.json")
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
    voice_candidates.extend([f"{DATA_BASE}/voices/EN/{skin_code}.json", f"{DATA_BASE}/voices/JP/{skin_code}.json"])

    for v_url in voice_candidates:
        voice_json = fetch_json(v_url)
        if isinstance(voice_json, dict):
            break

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

    with open(os.path.join(skin_dir, ".oath_synced_v2"), "w", encoding="utf-8") as f:
        f.write("ok")

    print(f"[Success] '{item['display_name']}' downloaded completely!")
    return True
def rebuild_js_lists():
    char_dict = {}
    for folder in sorted(os.listdir(ASSETS_DIR)):
        folder_path = os.path.join(ASSETS_DIR, folder)
        if not os.path.isdir(folder_path) or folder == "bg":
            continue
        if not os.path.exists(os.path.join(folder_path, f"{folder}.model3.json")):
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

    bg_files = sorted([
        fn for fn in os.listdir(BG_DIR)
        if fn.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
    ])
    with open(os.path.join(JS_DIR, "backgroundData.js"), "w", encoding="utf-8") as f:
        f.write("const backgroundData = " + json.dumps(bg_files, indent=4, ensure_ascii=False) + ";\n")

    print(f"[Lists updated] {len(sorted_chars)} skins & {len(bg_files)} backgrounds saved to JS.")


def main():
    import sys
    args = [a for a in sys.argv[1:] if a != "--force"]
    force_mode = "--force" in sys.argv[1:]
    cli_query = " ".join(args).strip() if args else None

    if force_mode:
        print("[Force Mode] Existing skins will be re-downloaded when selected.")

    catalog = load_catalog()
    if not catalog:
        return

    while True:
        if cli_query:
            query = cli_query
            cli_query = None
            print(f"\nSearching for: {query}")
        else:
            query = input("\nWhich skin? ").strip()
        if not query:
            continue

        import get_all_skins as ses
        q_low = query.lower()

        # 1. Live2D matches from existing catalog
        by_norm = {}
        def _nk(s): return re.sub(r"[^a-z0-9]+", "", str(s or "").lower())

        for item in catalog:
            if q_low in item["display_name"].lower() or q_low in item["skin_code"].lower():
                k = _nk(item["display_name"])
                by_norm[k] = {
                    "kind": "l2d",
                    "display_name": item["display_name"],
                    "skin_code": item["skin_code"],
                    "folder": item["folder"],
                    "l2d_item": item,
                    "dyn_entry": None,
                    "static_ship": None,
                }

        # 2. Dynamic/Spine matches from spine/index.json (JP server)
        sp_idx = fetch_json(f"{DATA_BASE}/spine/index.json") or {}
        sp_raw = sp_idx.get("skins") or {}
        sp_list = sp_raw.values() if isinstance(sp_raw, dict) else sp_raw
        for v in sp_list:
            if not isinstance(v, dict) or not v.get("available", True) or "JP" not in (v.get("servers") or []):
                continue
            ship_en = (v.get("shipName") or {}).get("EN") or (v.get("displayName") or {}).get("EN") or v.get("asset") or ""
            skin_en = (v.get("skinName") or {}).get("EN") or "Default"
            disp = f"{ship_en} - {skin_en}"
            asset = str(v.get("asset") or "")
            if q_low in disp.lower() or q_low in asset.lower():
                k = _nk(disp)
                if k in by_norm:
                    by_norm[k]["kind"] = "dual"
                    by_norm[k]["dyn_entry"] = v
                else:
                    fld = f"dyn_{ses.slugify_extra(ship_en, skin_en, v.get('id', asset))}"
                    by_norm[k] = {
                        "kind": "dynamic",
                        "display_name": disp,
                        "skin_code": asset,
                        "folder": fld,
                        "l2d_item": None,
                        "dyn_entry": v,
                        "static_ship": None,
                    }

        # 3. Static matches from paintingface/index.json (JP server)
        sh_idx = fetch_json(f"{DATA_BASE}/paintingface/index.json") or {}
        for sh in (sh_idx.get("entries") or []):
            if not isinstance(sh, dict) or "JP" not in (sh.get("servers") or []):
                continue
            ship_names = sh.get("shipName") or sh.get("names") or {}
            skin_names = sh.get("skinName") or {}
            ship_en = (ship_names.get("EN") or ship_names.get("JP") or sh.get("painting") or "").strip()
            raw_sk = (skin_names.get("EN") or skin_names.get("JP") or "").strip()
            gid = str(sh.get("groupId") or "").strip()
            sid = str(sh.get("skinId") or "").strip()
            is_def = (not raw_sk) or (raw_sk.lower() == ship_en.lower()) or (gid and sid == f"{gid}0")
            sk_en = "Default" if is_def else raw_sk
            disp = f"{ship_en} - {sk_en}"
            asset = str(sh.get("painting") or "")
            if q_low in disp.lower() or q_low in asset.lower():
                k = _nk(disp)
                if k not in by_norm:
                    fld = f"static_{ses.slugify_extra(ship_en, sk_en, sid or asset)}"
                    by_norm[k] = {
                        "kind": "static",
                        "display_name": disp,
                        "skin_code": asset,
                        "folder": fld,
                        "l2d_item": None,
                        "dyn_entry": None,
                        "static_ship": sh,
                    }

        matches = sorted(by_norm.values(), key=lambda x: x["display_name"].lower())

        def _is_entry_installed(m):
            if m["kind"] == "l2d":
                return is_skin_complete(m["folder"])
            if m["kind"] == "dual":
                dyn_fld = f"dyn_{ses.slugify_extra((m['dyn_entry'].get('shipName') or {}).get('EN') or '', (m['dyn_entry'].get('skinName') or {}).get('EN') or 'Default', m['dyn_entry'].get('id', ''))}"
                return is_skin_complete(m["folder"]) and os.path.exists(os.path.join(ASSETS_DIR, dyn_fld, "spine_bundle.js"))
            if m["kind"] == "dynamic":
                return os.path.exists(os.path.join(ASSETS_DIR, m["folder"], "spine_bundle.js")) and os.path.exists(os.path.join(ASSETS_DIR, m["folder"], "painting_face.json"))
            return os.path.exists(os.path.join(ASSETS_DIR, m["folder"], "painting.png")) and os.path.exists(os.path.join(ASSETS_DIR, m["folder"], "painting_face.json"))

        selected = None
        if not matches:
            print(f"No matches found for '{query}'.")
        elif len(matches) == 1:
            selected = matches[0]
            print(f"Found: [{selected['kind'].upper()}] {selected['display_name']} [{selected['skin_code']}]")
        else:
            print(f"\n{len(matches)} matches found:")
            for idx, m in enumerate(matches, 1):
                installed = " (already installed)" if _is_entry_installed(m) else ""
                print(f"  [{idx}] [{m['kind'].upper()}] {m['display_name']}{installed}")

            choice = input("\nSelect number (or 0 to cancel): ").strip()
            if choice.isdigit():
                num = int(choice)
                if 1 <= num <= len(matches):
                    selected = matches[num - 1]

        if selected:
            already = _is_entry_installed(selected)
            if already and not force_mode:
                confirm = input(f"'{selected['display_name']}' is already installed. Force re-download? (y/n): ").strip().lower()
            else:
                label = "Force re-download" if already else "Download"
                confirm = input(f"{label} [{selected['kind'].upper()}] '{selected['display_name']}'? (y/n): ").strip().lower()

            if confirm in ("y", "yes"):
                do_force = already or force_mode
                ok = False
                if selected["l2d_item"]:
                    marker = os.path.join(ASSETS_DIR, selected["folder"], ".oath_synced_v2")
                    if os.path.exists(marker):
                        try: os.remove(marker)
                        except OSError: pass
                    ok = bool(download_single_skin(selected["l2d_item"], force=do_force))
                    if ok: ses.download_painting_face(selected["skin_code"], os.path.join(ASSETS_DIR, selected["folder"]), force=do_force)
                    if ok: rebuild_js_lists()
                if selected["dyn_entry"]:
                    res_d = ses.sync_dynamic_skin(selected["dyn_entry"], force=do_force)
                    ok = bool(res_d) or ok
                if selected["static_ship"]:
                    res_s = ses.sync_static_ship(selected["static_ship"], force=do_force)
                    ok = bool(res_s) or ok
                if selected["dyn_entry"] or selected["static_ship"]:
                    ses.rebuild_extra_skins_js()
            else:
                print("Download cancelled.")

        again = input("\nSearch for another skin? (y/n): ").strip().lower()
        if again not in ("y", "yes"):
            print("Script finished.")
            break


if __name__ == "__main__":
    main()

