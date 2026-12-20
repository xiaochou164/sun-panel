#!/usr/bin/env python3
"""Convert a Sun-Panel .sun-panel.json export to a reviewable migration manifest.

This is intentionally a dry, local conversion: it never contacts the old or new
site and never writes to a database. The manifest can later be consumed by an
authenticated importer after the target D1 is confirmed.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from urllib.parse import urljoin


def convert(source: Path, old_origin: str) -> dict:
    payload = json.loads(source.read_text(encoding="utf-8"))
    groups = []
    website_count = 0
    webpage_count = 0
    for index, raw_group in enumerate(payload.get("icons", [])):
        title = str(raw_group.get("title") or f"未命名分组 {index + 1}").strip()
        items = []
        for child_index, raw_item in enumerate(raw_group.get("children", [])):
            url = str(raw_item.get("url") or "").strip()
            if not url:
                continue
            icon = raw_item.get("icon") if isinstance(raw_item.get("icon"), dict) else {}
            src = str(icon.get("src") or "")
            if src.startswith("/"):
                src = urljoin(old_origin.rstrip("/") + "/", src.lstrip("/"))
            items.append({
                "title": str(raw_item.get("title") or url).strip(),
                "url": url,
                "lanUrl": str(raw_item.get("lanUrl") or ""),
                "description": str(raw_item.get("description") or ""),
                "openMethod": int(raw_item.get("openMethod") or 1),
                "sort": int(raw_item.get("sort") or child_index + 1),
                "icon": {**icon, "src": src} if icon or src else {},
                "groupType": "website",
            })
        website_count += len(items)
        groups.append({
            "title": title,
            "description": "",
            "sort": int(raw_group.get("sort") or index),
            "groupType": "website",
            "items": items,
        })
    return {
        "manifestVersion": 1,
        "source": {
            "file": source.name,
            "appName": payload.get("appName"),
            "exportTime": payload.get("exportTime"),
            "sourceVersion": payload.get("version"),
            "oldOrigin": old_origin.rstrip("/"),
        },
        "summary": {
            "groups": len(groups),
            "websiteItems": website_count,
            "webpageItems": webpage_count,
            "bookmarkFolders": 0,
            "bookmarks": 0,
            "note": "The supplied export contains website navigation fields only; no webpage bookmark/tag fields were present.",
        },
        "groups": groups,
        "bookmarkFolders": [],
        "bookmarks": [],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--old-origin", default="https://home.sundays.ink")
    args = parser.parse_args()
    manifest = convert(args.source, args.old_origin)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["summary"], ensure_ascii=False))


if __name__ == "__main__":
    main()
