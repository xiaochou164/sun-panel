#!/usr/bin/env python3
"""Safely import a converted Sun-Panel manifest into a Sun-Panel API.

Dry-run is the default. The importer is idempotent by matching group titles and
item URLs within each group. It does not delete anything and never imports the
old user id. Icon URLs are preserved as absolute old-origin URLs; use
--icon-mode empty if the old uploads are not available to the new site.
"""
from __future__ import annotations

import argparse
import json
import urllib.error
import urllib.request
from pathlib import Path


def call(base: str, path: str, token: str, payload: dict) -> dict:
    request = urllib.request.Request(
        base.rstrip("/") + path,
        data=json.dumps(payload, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode())
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")
        raise RuntimeError(f"{path}: HTTP {error.code}: {detail[:300]}") from error


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--base-url", required=True, help="New Sun-Panel origin, e.g. https://new.example.com")
    parser.add_argument("--token", help="Bearer token; omit for dry-run")
    parser.add_argument("--apply", action="store_true", help="Perform writes; otherwise only print the plan")
    parser.add_argument("--confirm", action="store_true", help="Required together with --apply")
    parser.add_argument("--icon-mode", choices=("preserve", "empty"), default="preserve")
    args = parser.parse_args()
    if args.apply and (not args.token or not args.confirm):
        parser.error("--apply requires --token and --confirm")

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    groups = manifest.get("groups", [])
    print(f"Plan: {len(groups)} groups, {sum(len(g.get('items', [])) for g in groups)} items")
    if not args.apply:
        print("Dry run only; no data was changed.")
        return

    existing = call(args.base_url, "/api/panel/itemIconGroup/getList", args.token, {})
    if existing.get("code") != 0:
        raise RuntimeError(f"group listing failed: {existing}")
    group_by_title = {str(row.get("title")): row for row in existing.get("data", {}).get("list", [])}
    created_groups = created_items = skipped_items = 0
    for group in groups:
        title = str(group.get("title") or "未命名分组")[:50]
        row = group_by_title.get(title)
        if row is None:
            response = call(args.base_url, "/api/panel/itemIconGroup/edit", args.token, {
                "title": title,
                "description": str(group.get("description") or "")[:1000],
                "groupType": "website",
                "sort": int(group.get("sort") or 0),
            })
            if response.get("code") != 0:
                raise RuntimeError(f"group create failed: {response}")
            row = response.get("data") or {}
            group_by_title[title] = row
            created_groups += 1
        group_id = int(row["id"])
        current = call(args.base_url, "/api/panel/itemIcon/getListByGroupId", args.token, {"itemIconGroupId": group_id})
        existing_urls = {str(item.get("url")): item for item in current.get("data", {}).get("list", [])}
        for item in group.get("items", []):
            url = str(item.get("url") or "").strip()
            if not url or url in existing_urls:
                skipped_items += 1
                continue
            icon = item.get("icon") if isinstance(item.get("icon"), dict) else {}
            if args.icon_mode == "empty":
                icon = {}
            response = call(args.base_url, "/api/panel/itemIcon/edit", args.token, {
                "itemIconGroupId": group_id,
                "title": str(item.get("title") or url)[:50],
                "url": url,
                "lanUrl": str(item.get("lanUrl") or ""),
                "description": str(item.get("description") or "")[:1000],
                "openMethod": int(item.get("openMethod") or 1),
                "sort": int(item.get("sort") or 9999),
                "icon": icon,
            })
            if response.get("code") != 0:
                raise RuntimeError(f"item create failed: {response}")
            created_items += 1
    print(f"Imported groups={created_groups}, items={created_items}, skipped existing/invalid={skipped_items}")


if __name__ == "__main__":
    main()
