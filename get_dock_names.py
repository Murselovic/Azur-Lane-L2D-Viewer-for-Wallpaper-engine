"""Build a small offline JP ship-name map from an already available ships.json."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def load_names(ships_path: Path, ship_ids: set[str]) -> dict[str, str]:
    data = json.loads(ships_path.read_text(encoding="utf-8-sig"))
    rows = data["ships"] if isinstance(data, dict) and isinstance(data.get("ships"), list) else data.values() if isinstance(data, dict) else data
    result: dict[str, str] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        group_id = row.get("groupId")
        name = row.get("name")
        if group_id is None or not isinstance(name, str) or not name.strip():
            continue
        key = str(group_id)
        if key in ship_ids:
            result[key] = name.strip()
    return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Prepare local JP Dock ship names without storing ships.json.")
    parser.add_argument("--ships-json", required=True, type=Path)
    parser.add_argument("--catalog", type=Path, default=Path("assets/dock-catalog.json"))
    parser.add_argument("--output", type=Path, default=Path("assets/dock-names-ja.json"))
    args = parser.parse_args(argv)
    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    ship_ids = {str(row["shipId"]) for row in catalog if isinstance(row, dict) and row.get("shipId") is not None}
    names = load_names(args.ships_json, ship_ids)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(names, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(names)} JP Dock names to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
