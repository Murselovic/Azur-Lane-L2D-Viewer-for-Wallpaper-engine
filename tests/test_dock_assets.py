import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import get_dock_assets
import prepare_full_dock
from get_dock_names import load_names
from get_dock_assets import DECORATIONS, OUTPUT_NAMES, fetch_current_metadata, load_metadata, metadata_spec, prepare


def png_bytes(width=1, height=1):
    def chunk(name, payload):
        body = name + payload
        return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)
    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    pixels = zlib.compress((b"\0" + bytes(width * 4)) * height)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload
        self.headers = {}

    def __enter__(self): return self
    def __exit__(self, *args): return None
    def read(self, size=-1): return self.payload[:size] if size >= 0 else self.payload


class DockAssetPreparationTests(unittest.TestCase):
    def test_full_catalog_counts_unique_groups_and_preserves_installed_model_rows(self):
        rows = [
            {"groupId": 1, "templateId": 11, "name": "既存", "painting": "existing"},
            {"groupId": "1", "templateId": 12, "name": "duplicate", "painting": "duplicate"},
            {"groupId": 2, "templateId": 21, "name": "静的", "painting": "static"},
        ]
        metadata = prepare_full_dock.unique_metadata_rows(rows)
        catalog = prepare_full_dock.make_catalog(metadata, {"1"})
        self.assertEqual(len(metadata), 2)
        self.assertEqual(catalog[0]["modelAvailable"], True)
        self.assertEqual(catalog[1]["modelAvailable"], False)
        self.assertEqual(catalog[1]["displayName"], "静的")
        self.assertEqual(prepare_full_dock.painting_candidates(catalog[1]), ["static"])

    def test_full_catalog_dry_run_uses_original_shipyardicon_and_separate_paths(self):
        catalog = [
            {"shipId": "1", "modelAvailable": False, "painting": "test_name"},
            {"shipId": "2", "modelAvailable": True, "painting": "unused"},
        ]
        records = prepare_full_dock.prepare_portraits(catalog, dry_run=True)
        self.assertTrue(records["1"]["url"].startswith("https://azlassets.nagami.moe/JP/shipyardicon/test_name.png"))
        self.assertTrue(records["1"]["path"].startswith("assets/dock-full/portraits/"))
        self.assertEqual(records["2"]["status"], "uses-installed-live2d-portrait")

    def test_full_catalog_png_validation_checks_crc_and_full_zlib_decode(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "image.png"
            payload = png_bytes(2, 3)
            path.write_bytes(payload)
            self.assertEqual(prepare_full_dock.valid_png(path), (2, 3))
            corrupted = bytearray(payload)
            corrupted[-5] ^= 0xff
            path.write_bytes(corrupted)
            self.assertIsNone(prepare_full_dock.valid_png(path))
            path.write_bytes(payload[:-8])
            self.assertIsNone(prepare_full_dock.valid_png(path))

    def test_full_portrait_cache_is_keyed_by_group_and_painting_provenance(self):
        with tempfile.TemporaryDirectory() as temporary:
            assets = Path(temporary) / "assets"
            old_path = assets / "dock-full" / "portraits" / "1_old.png"
            old_path.parent.mkdir(parents=True)
            old_path.write_bytes(png_bytes())
            catalog = [{"shipId": "1", "modelAvailable": False, "painting": "new"}]
            previous = [{"shipId": "1", "modelAvailable": False, "painting": "old", "portraitSource": "https://azlassets.nagami.moe/JP/shipyardicon/old.png", "portraitPath": str(old_path)}]
            def write_png(_url, destination):
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(png_bytes(2, 2))
                return destination.stat().st_size
            with patch.object(prepare_full_dock, "ASSETS", assets), patch.object(prepare_full_dock, "PORTRAIT_DIR", assets / "dock-full" / "portraits"), patch.object(prepare_full_dock, "fetch_png", side_effect=lambda url, path, force=False: write_png(url, path)) as fetch:
                result = prepare_full_dock.prepare_portraits(catalog, previous_catalog=previous)
            self.assertEqual(fetch.call_count, 1)
            self.assertIn("1_new.png", result["1"]["path"])
            self.assertEqual(old_path.read_bytes(), png_bytes())

    def test_full_catalog_decoration_preparation_is_metadata_scoped_and_deduplicated(self):
        metadata = {str(index): {"groupId": index, "name": f"Ship {index}", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0} for index in range(4)}
        with tempfile.TemporaryDirectory() as temporary:
            assets = Path(temporary) / "assets"
            def write_png(_url, destination):
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(png_bytes())
                return destination.stat().st_size
            with patch.object(prepare_full_dock, "ASSETS", assets), patch.object(get_dock_assets, "ASSETS_DIR", assets / "dock-ui"), patch.object(get_dock_assets, "fetch_png", side_effect=write_png) as fetch:
                decorations, manifest = prepare_full_dock.prepare_decorations(metadata)
        self.assertEqual(fetch.call_count, 4)
        self.assertEqual(decorations["0"], decorations["3"])
        self.assertIn("frame", decorations["0"])
        self.assertEqual(len(manifest["ships"]), 4)

    def test_jp_names_join_strictly_on_group_id(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "ships.json"
            source.write_text('{"69902": {"groupId": 69902, "name": "ナポリ"}, "bad": {"groupId": 9, "name": "別名"}}', encoding="utf-8")
            self.assertEqual(load_names(source, {"69902"}), {"69902": "ナポリ"})
            source.write_text('{"69902": {"shipId": 69902, "name": "Не использовать"}}', encoding="utf-8")
            self.assertEqual(load_names(source, {"69902"}), {})

    def test_name_loader_accepts_current_nagami_ships_envelope(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "ships.json"
            source.write_text('{"schemaVersion":4,"ships":[{"groupId":960017,"name":"メルクーリィ"}]}', encoding="utf-8")
            self.assertEqual(load_names(source, {"960017"}), {"960017": "メルクーリィ"})
    def test_only_confirmed_ships_are_supported(self):
        self.assertEqual(set(DECORATIONS), {"69902", "960003"})
        self.assertEqual(set(OUTPUT_NAMES), {"rarity", "shipframe", "shipbg", "class", "faction"})

    def test_metadata_routes_are_universal_and_shared(self):
        rows = {
            "101": {"groupId": "101", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 3},
            "102": {"groupId": "102", "name": "B", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 3},
            "103": {"groupId": "103", "name": "Missing", "rarity": 5, "hullType": 999, "nationality": 6},
        }
        specs = {key: metadata_spec(row)[1] for key, row in rows.items() if metadata_spec(row)}
        self.assertEqual(set(specs), {"101", "102", "103"})
        with tempfile.TemporaryDirectory() as temporary:
            with patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)):
                manifest = prepare([], dry_run=True, metadata=specs)
            a = manifest["ships"]["101"]["files"]["shipframe"]["path"]
            b = manifest["ships"]["102"]["files"]["shipframe"]["path"]
            self.assertEqual(a, b)
            self.assertTrue(a.replace("\\", "/").startswith("shared/"))

    def test_frame_suffix_uses_handbook_type(self):
        base = {"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6}
        self.assertTrue(metadata_spec({**base, "handbookType": 0})[1]["shipframe"].endswith("4.png"))
        self.assertTrue(metadata_spec({**base, "handbookType": 2})[1]["shipframe"].endswith("4_0.png"))
        self.assertTrue(metadata_spec({**base, "handbookType": 3})[1]["shipframe"].endswith("4_1.png"))
        self.assertTrue(metadata_spec({**base, "rarity": 6, "handbookType": 0})[1]["shipframe"].endswith("5.png"))

    def test_metadata_is_restricted_to_installed_catalog(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "catalog.json").write_text('[{"shipId": "1"}]', encoding="utf-8")
            (root / "ships.json").write_text('[{"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6}, {"groupId": "2", "name": "B", "rarity": 5, "hullType": 3, "nationality": 6}]', encoding="utf-8")
            self.assertEqual(set(load_metadata(root / "ships.json", root / "catalog.json")), {"1"})

    def test_current_nagami_schema_matches_group_id_without_normalization(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "catalog.json").write_text('[{"shipId": "30409"}, {"shipId": "960017"}]', encoding="utf-8")
            rows = {"schemaVersion": 4, "ships": [
                {"groupId": 30409, "name": "安土", "rarity": 6, "hullType": 4, "nationality": 3, "handbookType": 0},
                {"groupId": 960017, "name": "メルクーリィ", "rarity": 5, "hullType": 23, "nationality": 96, "handbookType": 0},
            ]}
            source = root / "current.json"
            source.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            metadata = load_metadata(source, root / "catalog.json")
            self.assertEqual(set(metadata), {"30409", "960017"})
            self.assertEqual(metadata["960017"]["shipName"], "メルクーリィ")

    def test_metadata_download_deduplicates_shared_routes(self):
        rows = {str(i): metadata_spec({"groupId": str(i), "name": str(i), "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0})[1] for i in (1, 2)}
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", return_value=10) as fetch:
            manifest = prepare([], metadata=rows)
        self.assertEqual(fetch.call_count, 4)
        self.assertEqual(len({manifest["ships"][key]["files"]["shipframe"]["path"] for key in rows}), 1)

    def test_generated_decorations_file_matches_browser_path(self):
        row = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0})
        outside = Path(tempfile.gettempdir()) / "dock-decorations.json"
        before = outside.read_bytes() if outside.exists() else None
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", return_value=10):
            assets_root = Path(temporary) / "assets"
            dock_ui = assets_root / "dock-ui"
            with patch.object(get_dock_assets, "ASSETS_DIR", dock_ui):
                prepare([], metadata={"1": row[1]})
            output = assets_root / "dock-decorations.json"
            self.assertTrue(output.is_file())
            self.assertIn("assets/dock-ui/shared/", output.read_text(encoding="utf-8").replace("\\", "/"))
            after = outside.read_bytes() if outside.exists() else None
            self.assertEqual(after, before)

    def test_suffixed_frame_falls_back_to_base_route(self):
        row = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 2})
        def fetch(url, destination):
            if "_0" in url:
                raise ValueError("missing suffixed asset")
            return 10
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", side_effect=fetch) as mocked:
            manifest = prepare([], metadata={"1": row[1]})
        frame = manifest["ships"]["1"]["files"]["shipframe"]
        self.assertEqual(frame["status"], "ready")
        self.assertTrue(frame["url"].endswith("shipframe/4.png"))
        self.assertTrue(any("shipframe/4_0.png" in call.args[0] for call in mocked.call_args_list))

    def test_unknown_icon_metadata_keeps_known_layers(self):
        spec = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 999, "nationality": 999})
        self.assertEqual(set(spec[1]) - {"shipName", "_rarity"}, {"rarity", "shipframe", "shipbg"})

    def test_empty_metadata_does_not_fall_back_to_legacy_ships(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)):
            manifest = prepare(["69902"], metadata={})
        self.assertEqual(manifest["ships"], {})

    def test_partial_prepare_preserves_other_local_dock_entries(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "assets"
            dock_ui = root / "dock-ui"
            root.mkdir()
            (root / "dock-decorations.json").write_text('{"1":{"shipbg":"assets/dock-ui/shared/old.png","class":"assets/dock-ui/shared/class.png"}}', encoding="utf-8")
            (root / "dock-ship-meta.json").write_text('{"1":{"name":"Old JP","rarity":4}}', encoding="utf-8")
            (root / "dock-names-ja.json").write_text('{"1":"古い名前"}', encoding="utf-8")
            spec = metadata_spec({"groupId": "2", "name": "新しい船", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0})[1]

            def write_png(_url, destination):
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(png_bytes())
                return destination.stat().st_size

            with patch.object(get_dock_assets, "ASSETS_DIR", dock_ui), patch.object(get_dock_assets, "fetch_png", side_effect=write_png):
                prepare([], metadata={"2": spec})

            decorations = json.loads((root / "dock-decorations.json").read_text(encoding="utf-8"))
            metadata = json.loads((root / "dock-ship-meta.json").read_text(encoding="utf-8"))
            names = json.loads((root / "dock-names-ja.json").read_text(encoding="utf-8"))
            self.assertIn("1", decorations)
            self.assertIn("2", decorations)
            self.assertEqual(metadata["1"]["rarity"], 4)
            self.assertEqual(metadata["2"]["rarity"], 5)
            self.assertEqual(names["1"], "古い名前")
            self.assertEqual(names["2"], "新しい船")

    def test_failed_current_metadata_download_preserves_cached_source(self):
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            target = cache / "ships-JP.json"
            target.write_bytes(b'{"old":"valid cache"}')
            manifest = json.dumps({"datasets": {"ships": {"baseUrl": "https://data.nagami.moe/ships", "version": 1}}}).encode()
            invalid_schema = b'{"schemaVersion":3,"ships":[]}'
            cases = [
                [OSError("offline")],
                [FakeResponse(manifest), FakeResponse(b"not-json")],
                [FakeResponse(manifest), FakeResponse(invalid_schema)],
            ]
            for response_sequence in cases:
                with self.subTest(response_sequence=response_sequence), patch("get_dock_assets.urllib.request.urlopen", side_effect=response_sequence):
                    with self.assertRaises((OSError, ValueError, json.JSONDecodeError)):
                        fetch_current_metadata(cache)
                    self.assertEqual(target.read_bytes(), b'{"old":"valid cache"}')

    def test_dry_run_is_local_manifest_free_and_has_origin_routes(self):
        manifest = prepare(["69902", "960003"], dry_run=True)
        self.assertEqual(manifest["origin"], "https://azurlane.nagami.moe")
        for record in manifest["ships"].values():
            self.assertEqual({value["status"] for value in record["files"].values()}, {"planned"})
            self.assertTrue(all(value["url"].startswith("https://azurlane.nagami.moe/") for value in record["files"].values()))

    def test_valid_existing_png_is_cached_without_network(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / "69902" / "rarity.png"
            target.parent.mkdir()
            for name in OUTPUT_NAMES.values():
                (target.parent / name).write_bytes(png_bytes())
            with patch.object(get_dock_assets, "ASSETS_DIR", root), patch("get_dock_assets.urllib.request.urlopen") as network:
                manifest = prepare(["69902"], dry_run=False)
            network.assert_not_called()
            self.assertEqual(manifest["ships"]["69902"]["files"]["rarity"]["status"], "cached")

    def test_corrupt_existing_png_attempts_replacement_and_reports_error(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / "69902" / "rarity.png"
            target.parent.mkdir()
            target.write_bytes(b"broken")
            with patch.object(get_dock_assets, "ASSETS_DIR", root), patch("get_dock_assets.urllib.request.urlopen", side_effect=OSError("offline")) as network:
                manifest = prepare(["69902"], dry_run=False)
            self.assertEqual(network.call_count, len(OUTPUT_NAMES))
            self.assertEqual(manifest["ships"]["69902"]["files"]["rarity"]["status"], "error")
            self.assertEqual(target.read_bytes(), b"broken")


if __name__ == "__main__":
    unittest.main()
