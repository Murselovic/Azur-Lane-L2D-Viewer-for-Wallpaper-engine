import os
import re
import json
import time
import hashlib
import subprocess

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(BASE_DIR, "lib", "nagami-engine")
MANIFEST_PATH = os.path.join(OUT_DIR, "engine_manifest.json")

os.makedirs(OUT_DIR, exist_ok=True)

SITE_URL = "https://azurlane.nagami.moe"
VIEWER_URL = f"{SITE_URL}/live2d-viewer"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"

def fetch_bytes(url):
    tmp_path = os.path.join(OUT_DIR, ".tmp_download")
    res = subprocess.run([
        "curl.exe", "-s", "-L", "-f",
        "-A", UA,
        "-e", VIEWER_URL,
        "-o", tmp_path, url
    ], capture_output=True, timeout=30)

    if res.returncode == 0 and os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 0:
        with open(tmp_path, "rb") as f:
            data = f.read()
        os.remove(tmp_path)
        if not data.lstrip().startswith(b"<!DOCTYPE"):
            return data
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    return None

def fetch_html(url):
    tmp_path = os.path.join(OUT_DIR, ".tmp_html")
    subprocess.run([
        "curl.exe", "-s", "-L",
        "-A", UA,
        "-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "-H", "Accept-Language: en-US,en;q=0.9",
        "-o", tmp_path, url
    ], capture_output=True, timeout=30)
    html = ""
    if os.path.exists(tmp_path):
        with open(tmp_path, "r", encoding="utf-8", errors="ignore") as f:
            html = f.read()
        os.remove(tmp_path)
    return html

def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()

def discover_entry_nodes():
    """Automatically locates the current Live2D viewer node via HTML -> app.*.js."""
    html = fetch_html(f"{VIEWER_URL}?v={int(time.time())}")
    if not html:
        print("[Error] Could not load HTML from /live2d-viewer.")
        return []

    found = set()
    # 1. Check direct matches in HTML
    for match in re.findall(r'(_app/immutable/(?:nodes/\d+\.[A-Za-z0-9_-]+\.js|chunks/[A-Za-z0-9_-]+\.js))', html):
        found.add(match)

    # 2. Extract app.*.js and start.*.js from HTML and search for the Live2D viewer node
    entry_scripts = re.findall(r'(_app/immutable/(?:entry/)?(?:app|start)\.[A-Za-z0-9_-]+\.js)', html)
    for rel_js in entry_scripts:
        js_data = fetch_bytes(f"{SITE_URL}/{rel_js}")
        if not js_data:
            continue
        js_text = js_data.decode("utf-8", errors="ignore")

        # Find all nodes/XX.Hash.js in the router script and check which file contains "newMainOffset" / "live2d-viewer"
        node_files = re.findall(r'(?:nodes/|\.\./nodes/)(\d+\.[A-Za-z0-9_-]+\.js)', js_text)
        for nf in sorted(set(node_files)):
            node_rel = f"_app/immutable/nodes/{nf}"
            node_data = fetch_bytes(f"{SITE_URL}/{node_rel}")
            if (node_data and b"newMainOffset" in node_data) or (node_data and b"live2d-viewer" in node_data):
                found.add(node_rel)

    if not found:
        print(f"  [Debug] HTML length: {len(html)} chars. Found entry scripts: {entry_scripts}")

    return sorted(found)


def build_nagami_spine_bundle(new_manifest):
    if os.path.exists(os.path.join(OUT_DIR, 'nagami-spine-bundle.js')):
        return True
    spine_chunk = None
    for fname in sorted(os.listdir(OUT_DIR)):
        if not fname.endswith(".js") or fname in ("engine-entry.js", "nagami-bundle.js", "nagami-spine-bundle.js"):
            continue
        fpath = os.path.join(OUT_DIR, fname)
        if not os.path.exists(fpath):
            continue
        try:
            with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
            if "SkeletonBinary" in content and "TextureAtlas" in content and "SpineParser" in content:
                spine_chunk = fname
                break
        except Exception:
            pass

    if not spine_chunk:
        print("[Spine Bundle] Kein Spine-Runtime-Chunk gefunden.")
        return False

    chunk_cache = {}
    def read_chunk(fn):
        if fn not in chunk_cache:
            fp = os.path.join(OUT_DIR, fn)
            if not os.path.exists(fp):
                data = fetch_bytes(f"{SITE_URL}/_app/immutable/chunks/{fn}")
                if data:
                    with open(fp, "wb") as f:
                        f.write(data)
            if os.path.exists(fp):
                with open(fp, "r", encoding="utf-8", errors="ignore") as f:
                    chunk_cache[fn] = f.read()
            else:
                chunk_cache[fn] = ""
        return chunk_cache[fn]

    src = read_chunk(spine_chunk)
    import_re = re.compile(r'import\s*\{([^}]+)\}\s*from\s*["\']\./([^"\']+)["\']\s*;?')

    needed_chunks = {}
    pixi_aliases = []

    def repl_import(m):
        spec_str = m.group(1)
        target_fn = m.group(2)
        target_src = read_chunk(target_fn)
        is_pixi = ("createUBOElements" in target_src or "kMaxIfStatementsInShader" in target_src)

        specs = []
        for part in spec_str.split(","):
            part = part.strip()
            if not part:
                continue
            if " as " in part:
                orig, alias = [x.strip() for x in part.split(" as ", 1)]
            else:
                orig = alias = part
            specs.append((orig, alias))

        if is_pixi:
            for orig, alias in specs:
                pixi_aliases.append(f"const {alias} = window.PIXI.{orig};")
            return ""

        mod_var = "__sp_mod_" + re.sub(r'[^A-Za-z0-9_]', '_', target_fn)
        needed_chunks[target_fn] = mod_var
        lines = []
        for orig, alias in specs:
            lines.append(f"const {alias} = {mod_var}.{orig};")
        return "\n".join(lines)

    body = import_re.sub(repl_import, src)

    # Unter-Chunks einbetten (ohne deren eigene Imports, falls sie nur kleine Utility-Module sind)
    dep_blocks = []
    for dep_fn, mod_var in needed_chunks.items():
        dep_src = read_chunk(dep_fn)
        dep_src = import_re.sub("", dep_src)
        exp_m = re.search(r'export\s*\{([^}]+)\}\s*;?\s*$', dep_src)
        if exp_m:
            exp_items = []
            for part in exp_m.group(1).split(","):
                part = part.strip()
                if not part:
                    continue
                if " as " in part:
                    local_n, exp_n = [x.strip() for x in part.split(" as ", 1)]
                else:
                    local_n = exp_n = part
                exp_items.append(f"{exp_n}: {local_n}")
            dep_body = dep_src[:exp_m.start()] + "\nreturn { " + ", ".join(exp_items) + " };"
        else:
            dep_body = dep_src + "\nreturn {};"
        dep_blocks.append(f"const {mod_var} = (function() {{\n{dep_body}\n}})();")

    # Export-Block am Ende von spine_chunk in window.NagamiSpine umwandeln
    main_exp_m = re.search(r'export\s*\{([^}]+)\}\s*;?\s*$', body)
    if not main_exp_m:
        print(f"[Spine Bundle] Konnte export-Block in {spine_chunk} nicht parsen.")
        return False

    main_exports = []
    for part in main_exp_m.group(1).split(","):
        part = part.strip()
        if not part:
            continue
        if " as " in part:
            local_n, exp_n = [x.strip() for x in part.split(" as ", 1)]
        else:
            local_n = exp_n = part
        main_exports.append(f"    {exp_n}: {local_n}")

    clean_body = body[:main_exp_m.start()]
    bundle_js = (
        "// Auto-generated offline Spine 3.8 runtime bundle from " + spine_chunk + "\n"
        "(function(global) {\n"
        "  'use strict';\n"
        "  if (!global.PIXI) { console.error('[NagamiSpine] PIXI must be loaded first'); return; }\n"
        + "\n".join("  " + x for x in pixi_aliases) + "\n\n"
        + "\n\n".join(dep_blocks) + "\n\n"
        + clean_body + "\n"
        + "  global.NagamiSpine = {\n" + ",\n".join(main_exports) + "\n  };\n"
        + "})(window);\n"
    )

    out_bundle = os.path.join(OUT_DIR, "nagami-spine-bundle.js")
    with open(out_bundle, "w", encoding="utf-8") as f:
        f.write(bundle_js)
    print(f"[Spine Bundle] Built nagami-spine-bundle.js ({len(bundle_js):,} bytes) from {spine_chunk}")
    return True

def sync_engine():
    print("=== Checking nagami.moe Live2D Engine for updates ===")
    old_manifest = {}
    if os.path.exists(MANIFEST_PATH):
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                old_manifest = json.load(f)
        except Exception:
            old_manifest = {}

    entry_paths = discover_entry_nodes()
    if not entry_paths:
        print("[Warning] No entry chunks found in HTML – check your internet connection or URL.")
        return

    visited = set()
    new_manifest = {}
    stats = {"new": 0, "updated": 0, "unchanged": 0}

    def process_file(rel_url_path):
        filename = os.path.basename(rel_url_path)
        if filename in visited:
            return
        visited.add(filename)

        full_url = f"{SITE_URL}/{rel_url_path.lstrip('/')}"
        raw_data = fetch_bytes(full_url)
        if not raw_data:
            print(f"  [Missing] {filename}")
            return

        # Rewrite relative import paths (../chunks/XYZ.js -> ./XYZ.js) for 100% offline usage
        text = raw_data.decode("utf-8", errors="ignore")
        patched_text = re.sub(r'from\s*(["\'])\.\./chunks/', r'from\1./', text)
        patched_text = re.sub(r'import\s*(["\'])\.\./chunks/', r'import\1./', patched_text)
        final_bytes = patched_text.encode("utf-8")

        file_hash = sha256_bytes(final_bytes)
        dest_path = os.path.join(OUT_DIR, filename)
        old_hash = old_manifest.get(filename)

        if not os.path.exists(dest_path) or old_hash != file_hash:
            with open(dest_path, "wb") as f:
                f.write(final_bytes)
            if old_hash is None:
                print(f"  [New] {filename}")
                stats["new"] += 1
            else:
                print(f"  [Updated] {filename}")
                stats["updated"] += 1
        else:
            stats["unchanged"] += 1

        new_manifest[filename] = file_hash

        # Recursively fetch all imported sub-chunks
        for imp in re.findall(r'(?:from|import)\s*["\'](?:\.\./chunks/|\./)([A-Za-z0-9_-]+\.js)["\']', text):
            process_file(f"_app/immutable/chunks/{imp}")

    for ep in entry_paths:
        process_file(ep)

    # Clean up obsolete chunks that no longer exist in the new build
    for old_file in list(old_manifest.keys()):
        if old_file not in new_manifest:
            obsolete_path = os.path.join(OUT_DIR, old_file)
            if os.path.exists(obsolete_path):
                os.remove(obsolete_path)
                print(f"  [Removed] Obsolete chunk {old_file}")

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(new_manifest, f, indent=2)

    # Identify viewer node and Live2D core/transform chunks dynamically by content
    viewer_node = None
    core_filename = None
    trans_filename = None
    trans_import_alias = None

    for fname in new_manifest:
        fpath = os.path.join(OUT_DIR, fname)
        if not os.path.exists(fpath):
            continue
        with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
            txt = f.read()
        if re.match(r"^\d+\.[A-Za-z0-9_-]+\.js$", fname) and ("newMainOffset" in txt or "live2d-viewer" in txt):
            viewer_node = fname
        if "Live2DModel.registerTicker" in txt and "CubismConfig.setOpacityFromMotion" in txt:
            core_filename = fname
            # Find the small transform chunk imported as {r as <alias>}
            for m_imp in re.finditer(r'import\s*\{([^}]*)\}\s*from\s*["\']\./([A-Za-z0-9_-]+\.js)["\']', txt):
                specifiers, imp_file = m_imp.group(1), m_imp.group(2)
                m_r = re.search(r'\br\s+as\s+([A-Za-z0-9_$]+)', specifiers)
                if m_r:
                    cand_path = os.path.join(OUT_DIR, imp_file)
                    if os.path.exists(cand_path) and os.path.getsize(cand_path) < 10000:
                        trans_filename = imp_file
                        trans_import_alias = m_r.group(1)
                        break

    entry_lines = []
    if core_filename:
        entry_lines.append(f'import * as Live2DCore from "./{core_filename}";')
    if trans_filename and os.path.exists(os.path.join(OUT_DIR, trans_filename)):
        entry_lines.append(f'import * as Live2DTransform from "./{trans_filename}";')
    if viewer_node:
        entry_lines.append(f'import * as ViewerNode from "./{viewer_node}";')
    else:
        entry_lines.append('const ViewerNode = null;')

    entry_lines.append('window.NagamiEngine = { Live2DCore, Live2DTransform, ViewerNode };')
    entry_lines.append('window.dispatchEvent(new CustomEvent("nagami-engine-ready", { detail: window.NagamiEngine }));')

    with open(os.path.join(OUT_DIR, "engine-entry.js"), "w", encoding="utf-8") as f:
        f.write("\n".join(entry_lines) + "\n")

    # Build classic offline bundle without ES modules for Wallpaper Engine (file://)
    core_path = os.path.join(OUT_DIR, core_filename) if core_filename else ""
    trans_path = os.path.join(OUT_DIR, trans_filename) if trans_filename else ""

    if core_path and os.path.exists(core_path) and trans_path and os.path.exists(trans_path):
        with open(trans_path, "r", encoding="utf-8", errors="ignore") as f:
            trans_code = f.read()
        with open(core_path, "r", encoding="utf-8", errors="ignore") as f:
            core_code = f.read()

        # Resolve minified export identifiers dynamically from export{...}
        trans_exports = {}
        m_texp = re.search(r'export\s*\{([^}]+)\}', trans_code)
        if m_texp:
            for item in m_texp.group(1).split(","):
                parts = [p.strip() for p in item.split(" as ")]
                if len(parts) == 2:
                    trans_exports[parts[1]] = parts[0]

        core_locals = []
        m_cexp = re.search(r'export\s*\{([^}]+)\}', core_code)
        if m_cexp:
            for item in m_cexp.group(1).split(","):
                parts = [p.strip() for p in item.split(" as ")]
                core_locals.append(parts[0])

        # Identify each core symbol by its unique code signature
        sym = {}
        for name in core_locals:
            esc = re.escape(name)
            m_cls = re.search(rf'class\s+{esc}\b\{{.{{0,400}}', core_code)
            if m_cls and "idleGroup" in m_cls.group(0):
                sym["Controller"] = name
                continue
            m_fn = re.search(rf'function\s+{esc}\b\([^)]*\)\{{.{{0,400}}', core_code)
            if m_fn:
                body = m_fn.group(0)
                if "OnAnimEvent" in body:
                    sym["getClipEventTime"] = name
                elif "bgmsingle" in body:
                    sym["parseClipEvent"] = name
                elif "anyState" in body or "await" in body and ".json()" in body and "Live2D model request failed" not in body:
                    sym["parseAnimator"] = name

        required = ("Controller", "parseAnimator", "getClipEventTime", "parseClipEvent")
        if all(k in sym for k in required) and "c" in trans_exports and "r" in trans_exports:
            trans_clean = re.sub(r'^import\s+.*?;', '', trans_code, flags=re.MULTILINE)
            trans_clean = re.sub(r'export\s*\{[^}]+\}\s*;?', '', trans_clean)

            core_clean = re.sub(r'import\s*\{[^}]*\}\s*from\s*["\'][^"\']+["\']\s*;?', '', core_code)
            core_clean = re.sub(r'export\s*\{[^}]+\}\s*;?', '', core_clean)
            core_clean = core_clean.replace("import.meta.url", "window.location.href")

            alias_line = f"const {trans_import_alias} = _trans.r;\n" if trans_import_alias else ""
            bundle = (
                "(function(){\n"
                + f"const _trans = (function(){{\n{trans_clean}\nreturn {{ c: {trans_exports['c']}, r: {trans_exports['r']} }};\n}})();\n"
                + alias_line
                + core_clean + "\n"
                + f"window.NagamiCore = {{ Controller: {sym['Controller']}, createTransform: _trans.c, parseAnimator: {sym['parseAnimator']}, getClipEventTime: {sym['getClipEventTime']}, parseClipEvent: {sym['parseClipEvent']} }};\n"
                + "})();\n"
            )
            with open(os.path.join(OUT_DIR, "nagami-bundle.js"), "w", encoding="utf-8") as f:
                f.write(bundle)
            print(f"  [Bundle] Auto-built nagami-bundle.js from {core_filename} + {trans_filename} ({sym}).")
        else:
            print(f"  [Warning] Could not resolve all symbols ({sym}, trans={trans_exports}) - kept existing nagami-bundle.js.")
    else:
        print("  [Warning] Could not locate Live2D core/transform chunks for nagami-bundle.js.")
    build_nagami_spine_bundle(new_manifest)

    print(f"\n[Done] New: {stats['new']} | Updated: {stats['updated']} | Unchanged: {stats['unchanged']} (Total: {len(new_manifest)} files)")

    # Check Live2D catalog via get_skin.load_catalog()
    try:
        import get_skin as gs
        catalog = gs.load_catalog() or []
        current_skins = {}
        for entry in catalog:
            if not isinstance(entry, dict):
                continue
            code = entry.get("skin_code") or entry.get("folder") or entry.get("display_name")
            if not code:
                continue
            name = entry.get("display_name") or str(code)
            sig = json.dumps(entry, sort_keys=True, ensure_ascii=False)
            current_skins[str(code)] = {"name": str(name), "sig": sig, "folder": entry.get("folder", "")}

        cache_path = os.path.join(OUT_DIR, "live2d_index_cache.json")
        old_skins = {}
        if os.path.exists(cache_path):
            with open(cache_path, "r", encoding="utf-8") as f:
                old_skins = json.load(f)

        if old_skins and current_skins:
            added = [f"{v['name']} [{k}]" for k, v in current_skins.items() if k not in old_skins]
            patched = [
                (k, v["name"], v.get("folder", "")) for k, v in current_skins.items()
                if k in old_skins and old_skins[k].get("sig") != v["sig"]
            ]

            print("\n=== Live2D Patch Notes / Skin Changes ===")
            if added:
                print(f"  [+] Neu ({len(added)}): " + ", ".join(added[:10]) + (" ..." if len(added) > 10 else ""))
            if patched:
                print(f"  [*] Gefixt/Aktualisiert ({len(patched)}):")
                for code, name, folder in patched:
                    local_tag = " [LOKAL INSTALLIERT!]" if folder and os.path.isdir(os.path.join("assets", folder)) else ""
                    print(f"      - {name} [{code}]{local_tag} -> py get_skin.py --force \"{code}\"")
            if not added and not patched:
                print("  Keine neuen oder geänderten Live2D-Skins seit dem letzten Check.")
        elif current_skins:
            print(f"\n[Changelog] Live2D-Katalog-Baseline gespeichert ({len(current_skins)} Skins). Ab dem nächsten Lauf werden neue/gefixte Skins hier angezeigt.")

        if current_skins:
            out_js = out_js.replace("const xn=bn(Zn);", "const xn=Zn;")
    out_js = out_js.replace("ri=Gn(ti)", "ri=ti")
    out_js = out_js.replace('typeof ze=="object"&&ze', 'typeof globalThis=="object"&&globalThis')
    out_js = out_js.replace('typeof ze<"u"&&P===ze', 'typeof globalThis<"u"&&P===globalThis')
    out_js = out_js.replace("const __sp_mod_BOOhcajt_js = (function() {", "const __sp_mod_BOOhcajt_js = (function() {\nconst le=__sp_mod_DQj8ujLe_js.s,fe=__sp_mod_DQj8ujLe_js.B,Xn=__sp_mod_DQj8ujLe_js.M;\n")
    out_js = out_js.replace("const Gs = __sp_mod_DQj8ujLe_js.l;", "const Gs = window.PIXI.extensions || { add() {} };")
    out_js = out_js.replace("window.PIXI.a2", "window.PIXI.Texture")
    with open(cache_path, "w", encoding="utf-8") as f:
                json.dump(current_skins, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print(f"\n[Changelog] Konnte Live2D-Katalog nicht abrufen: {e}")
    print("[Info] Patch Notes & Status: Announcements / Data Status auf azurlane.nagami.moe")

if __name__ == "__main__":
    sync_engine()
