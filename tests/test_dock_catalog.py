import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import get_skin


class DockCatalogTests(unittest.TestCase):
    def test_catalog_groups_multiple_skins_and_skips_missing_ids(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            rows = {
                "ship_a": {"shipId": 1, "skinId": 101, "displayName": "Ship A - Default"},
                "ship_a_summer": {"shipId": 1, "skinId": 102, "displayName": "Ship A - Summer"},
                "ship_b": {"shipId": 2, "skinId": 201, "displayName": "Ship B"},
                "missing_id": {"skinId": 301, "displayName": "No ship ID"},
            }
            for folder, meta in rows.items():
                target = root / folder
                target.mkdir()
                (target / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
            names = {folder: meta["displayName"] for folder, meta in rows.items()}
            catalog = get_skin.build_dock_catalog(root, {name: folder for folder, name in names.items()})
            groups = {}
            for item in catalog:
                groups.setdefault(item["shipId"], []).append(item)
            self.assertEqual(set(groups), {"1", "2"})
            self.assertEqual([item["skinId"] for item in groups["1"]], ["101", "102"])

    def test_rebuild_cli_uses_local_files_and_writes_catalog(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            assets, js, bg = root / "assets", root / "js", root / "bg"
            assets.mkdir()
            js.mkdir()
            bg.mkdir()
            skin = assets / "offline_skin"
            skin.mkdir()
            (skin / "meta.json").write_text(json.dumps({
                "shipId": "55", "skinId": "5501", "displayName": "Offline Ship - Skin"
            }), encoding="utf-8")
            with mock.patch.multiple(get_skin, ASSETS_DIR=str(assets), JS_DIR=str(js), BG_DIR=str(bg)), \
                    mock.patch.object(get_skin, "is_skin_complete", return_value=True):
                self.assertEqual(get_skin.main(["--rebuild-catalog"]), 0)
            saved = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))
            self.assertEqual(saved, [{
                "shipId": "55", "skinId": "5501",
                "displayName": "Offline Ship - Skin", "folder": "offline_skin"
            }])


if __name__ == "__main__":
    unittest.main()
