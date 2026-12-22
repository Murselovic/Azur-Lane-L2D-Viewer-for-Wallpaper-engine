import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import get_skin


class JapaneseSkinImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.assets = root / "assets"
        self.assets.mkdir()
        self.backgrounds = self.assets / "bg"
        self.backgrounds.mkdir()
        self.js = root / "js"
        self.js.mkdir()
        self.asset_patch = patch.multiple(
            get_skin,
            ASSETS_DIR=str(self.assets),
            BG_DIR=str(self.backgrounds),
            JS_DIR=str(self.js),
        )
        self.asset_patch.start()

    def tearDown(self):
        self.asset_patch.stop()
        self.temp.cleanup()

    def make_complete_package(self, folder="existing_skin", skin_code="existing_1", skin_id="900"):
        skin = self.assets / folder
        (skin / "motions").mkdir(parents=True)
        (skin / "textures").mkdir()
        (skin / "meta.json").write_text(json.dumps({
            "displayName": "Existing Skin",
            "skinCode": skin_code,
            "skinId": skin_id,
        }), encoding="utf-8")
        model = {"FileReferences": {
            "Moc": f"{skin_code}.moc3",
            "Physics": f"{skin_code}.physics3.json",
            "Textures": ["textures/texture_00.png"],
            "Motions": {"idle": [{"File": "motions/idle.motion3.json"}]},
        }}
        (skin / f"{folder}.model3.json").write_text(json.dumps(model), encoding="utf-8")
        (skin / f"{folder}.animator.json").write_text("{}", encoding="utf-8")
        (skin / "states.json").write_text(json.dumps({"state": "ready"}), encoding="utf-8")
        for relative in (f"{skin_code}.moc3", f"{skin_code}.physics3.json", "textures/texture_00.png", "motions/idle.motion3.json"):
            path = skin / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("{}", encoding="utf-8") if path.suffix == ".json" else path.write_bytes(b"local")
        return {
            "folder": folder,
            "display_name": "Existing Skin",
            "skin_code": skin_code,
            "ship_id": "1",
            "skin_id": skin_id,
            "bg": "",
        }

    def test_catalog_requests_only_japanese_mapping(self):
        mapping = {
            "1": {
                "names": {"EN": "Ship"},
                "skins": [{"prefab": "ship_1", "names": {"EN": "Summer"}, "id": "101"}],
            }
        }
        with patch.object(get_skin, "fetch_json", return_value=mapping) as fetch:
            catalog = get_skin.load_catalog()
        self.assertEqual(len(catalog), 1)
        self.assertEqual(catalog[0]["locale"], "JP")
        self.assertIn("/JP/l2d_mapping.json", fetch.call_args.args[0])
        self.assertEqual(fetch.call_count, 1)

    def test_existing_en_package_is_not_recognized_as_jp(self):
        item = self.make_complete_package()
        self.assertFalse(get_skin.is_skin_complete(item["folder"]))
        with patch.object(get_skin, "download_file", side_effect=AssertionError("EN package must not be overwritten")):
            self.assertFalse(get_skin.download_single_skin(item))

    def test_confirmed_jp_package_is_reused_without_downloading(self):
        item = self.make_complete_package("jp_skin", "jp_1", "901")
        get_skin.write_origin_marker(item["folder"], item["skin_code"], item["skin_id"], "ready")
        self.assertTrue(get_skin.is_skin_complete(item["folder"]))
        with patch.object(get_skin, "download_file", side_effect=AssertionError("ready JP package must be reused")):
            self.assertTrue(get_skin.download_single_skin(item))

    def test_voice_repair_resumes_only_missing_jp_audio_and_indexes_aliases(self):
        self.make_complete_package()
        get_skin.write_origin_marker("existing_skin", "existing_1", "900", "ready")
        skin = self.assets / "existing_skin"
        model = skin / "existing_skin.model3.json"
        data = json.loads(model.read_text())
        data["FileReferences"]["Motions"].update(touch_body=[], touch_special=[], touch_drag1=[])
        model.write_text(json.dumps(data))
        (skin / "sounds").mkdir()
        (skin / "sounds/touch.ogg").write_bytes(b"OggS cached")
        (skin / "sounds/touch2.ogg").write_bytes(b"bad")
        metadata = {"touch": {"cue": "one"}, "touch2": {"cue": "two"}}
        with patch.object(get_skin, "fetch_json", return_value=metadata), patch.object(
            get_skin.urllib.request, "urlopen", return_value=BytesIO(b"OggS new")
        ) as request:
            for _ in range(2):
                self.assertEqual(get_skin.main(["--voices-only", "--select", "existing_1", "--jp"]), 0)
            request.assert_called_once()
            self.assertIn("/JP/voices/existing_1/two.ogg", request.call_args.args[0].full_url)
        row, = json.loads((self.assets / "voice-report.json").read_text())
        self.assertEqual(row["foundOgg"], 2)
        self.assertEqual(row["linkedActions"], {"touch_body": "touch", "touch_special": "touch2"})
        self.assertEqual(row["unmappedActions"], ["touch_drag1"])
        self.assertEqual(row["missingJP"], [])
        self.assertFalse(list(skin.rglob("*.part")))

    def test_all_voices_skips_unconfirmed_and_curated_packages_and_reports_zero(self):
        for folder in ("unknown", "nabulesi_3", "ready", "partial"):
            self.make_complete_package(folder)
            if folder != "unknown":
                get_skin.write_origin_marker(folder, "existing_1", "900", "ready")
        (self.assets / "partial/states.json").unlink()
        with patch.object(get_skin, "fetch_json", return_value={"login": {"cue": "login"}}) as metadata, patch.object(
            get_skin, "download_file", return_value=False
        ):
            self.assertEqual(get_skin.main(["--voices-only", "--all", "--jp"]), 2)
            metadata.assert_called_once()
        partial, ready = json.loads((self.assets / "voice-report.json").read_text())
        self.assertFalse(partial["ready"])
        self.assertTrue(ready["ready"])
        self.assertEqual(ready["foundOgg"], 0)
        self.assertEqual(ready["missingJP"], ["login.ogg"])
        self.assertTrue(get_skin.is_skin_complete("ready"))

    def test_selection_supports_one_many_first_and_all(self):
        catalog = [
            {"display_name": f"Ship {index}", "skin_code": f"ship_{index}", "folder": f"ship_{index}", "skin_id": str(index)}
            for index in range(1, 4)
        ]
        self.assertEqual(get_skin.select_catalog_items(catalog, ["ship_2"]), [catalog[1]])
        self.assertEqual(get_skin.select_catalog_items(catalog, ["ship_1", "ship_3"]), [catalog[0], catalog[2]])
        self.assertEqual(get_skin.select_catalog_items(catalog, first=2), catalog[:2])
        self.assertEqual(get_skin.select_catalog_items(catalog, all_skins=True), catalog)
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            get_skin.select_catalog_items(catalog, ["Ship"])

    def test_download_skips_valid_file_and_repairs_invalid_json_atomically(self):
        valid = self.assets / "cached.json"
        valid.write_text('{"cached": true}', encoding="utf-8")
        with patch.object(get_skin.urllib.request, "urlopen", side_effect=AssertionError("cached file was requested")):
            self.assertTrue(get_skin.download_file("https://example.invalid/cached", str(valid)))
        self.assertEqual(json.loads(valid.read_text(encoding="utf-8")), {"cached": True})

        broken = self.assets / "broken.json"
        broken.write_text("{partial", encoding="utf-8")
        with patch.object(get_skin.urllib.request, "urlopen", return_value=BytesIO(b'{"recovered": true}')):
            self.assertTrue(get_skin.download_file("https://example.invalid/recovered", str(broken)))
        self.assertEqual(json.loads(broken.read_text(encoding="utf-8")), {"recovered": True})
        self.assertFalse(Path(str(broken) + ".part").exists())

    def test_package_download_uses_only_jp_resources_and_voice_metadata(self):
        item = {
            "folder": "test_ship_skin",
            "display_name": "Test Ship - Skin",
            "skin_code": "test_ship_1",
            "ship_id": "123",
            "skin_id": "456",
            "bg": "",
        }
        model = {
            "FileReferences": {
                "Moc": "test_ship_1.moc3",
                "Physics": "test_ship_1.physics3.json",
                "Textures": ["textures/texture_00.png"],
                "Motions": {"idle": [{"File": "motions/idle.motion3.json"}]},
            }
        }
        downloaded_urls = []

        def fake_download(url, destination, overwrite=False):
            downloaded_urls.append(url)
            path = Path(destination)
            path.parent.mkdir(parents=True, exist_ok=True)
            if url.endswith(".model3.json"):
                path.write_text(json.dumps(model), encoding="utf-8")
            elif url.endswith(".animator.json"):
                path.write_text("{}", encoding="utf-8")
            elif url.endswith("states.json") or "/skins/" in url or "/JP/test_ship_1.json" in url:
                path.write_text(json.dumps({"description": "x" * 250}), encoding="utf-8")
            elif url.endswith(".json"):
                path.write_text("{}", encoding="utf-8")
            else:
                path.write_bytes(b"OggS japanese resource")
            return True

        voice_data = {"456": {"touch_head": {"cue": "head_jp", "text": "Japanese"}}}
        with patch.object(get_skin, "download_file", side_effect=fake_download), patch.object(
            get_skin, "fetch_json", return_value=voice_data
        ) as fetch_metadata:
            self.assertTrue(get_skin.download_single_skin(item))

        self.assertTrue(get_skin.is_skin_complete(item["folder"]))
        marker = json.loads((self.assets / item["folder"] / get_skin.JP_ORIGIN_MARKER).read_text(encoding="utf-8"))
        self.assertEqual(marker["region"], "JP")
        self.assertEqual(marker["skinId"], item["skin_id"])
        self.assertTrue(any("/JP/voices/test_ship_1/head_jp.ogg" in url for url in downloaded_urls))
        self.assertTrue(all("/EN/" not in url and "/CN/" not in url for url in downloaded_urls))
        self.assertTrue(all("/JP/" in call.args[0] for call in fetch_metadata.call_args_list))
        self.assertTrue((self.assets / item["folder"] / "sounds" / "touch_head.ogg").is_file())

    def test_missing_assets_are_reported_and_partial_skin_is_not_catalogued(self):
        skin = self.assets / "partial_skin"
        skin.mkdir()
        (skin / "meta.json").write_text("{}", encoding="utf-8")
        (skin / "partial_skin.animator.json").write_text("{}", encoding="utf-8")
        (skin / "states.json").write_text("{}", encoding="utf-8")
        model = {"FileReferences": {"Moc": "model.moc3", "Textures": ["textures/one.png"], "Motions": {}}}
        (skin / "partial_skin.model3.json").write_text(json.dumps(model), encoding="utf-8")

        missing = get_skin.skin_missing_resources("partial_skin")
        self.assertIn("model.moc3", missing)
        self.assertIn("textures/one.png", missing)
        get_skin.rebuild_js_lists()
        catalog = (self.js / "charData.js").read_text(encoding="utf-8")
        self.assertNotIn("partial_skin", catalog)

    def test_batch_continues_after_per_skin_failure_and_writes_report(self):
        items = [
            {"display_name": "Broken", "folder": "broken", "skin_code": "broken"},
            {"display_name": "Also Broken", "folder": "also_broken", "skin_code": "also_broken"},
        ]
        with patch.object(
            get_skin, "download_single_skin", side_effect=[RuntimeError("network failed"), False]
        ) as download, patch.object(
            get_skin, "rebuild_js_lists"
        ):
            ready, total = get_skin.download_batch(items)
        self.assertEqual((ready, total), (0, 2))
        self.assertEqual(download.call_count, 2)
        report = json.loads((self.assets / "import-report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["language"], "ja-JP")
        self.assertEqual(len(report["skins"]), 2)
        self.assertTrue(report["skins"][0]["missing"])


if __name__ == "__main__":
    unittest.main()
