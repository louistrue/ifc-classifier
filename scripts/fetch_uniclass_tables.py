#!/usr/bin/env python3
"""Download Uniclass 2015 classes from bSDD and write per-table static JSON files.

By default this fetches every page from the buildingSMART Data Dictionary API
and writes public/data/uniclass_<table>.json for every Uniclass 2015 table
except Pr (which stays on the existing bundled public/data/uniclass_pr.json
unless --include-pr is passed).

Pass --input-dir <dir> to read pre-downloaded bSDD page JSON files (<offset>.json)
instead of calling the network.
"""

from __future__ import annotations

import argparse
import colorsys
import hashlib
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BSDD_DICTIONARY_URI = "https://identifier.buildingsmart.org/uri/nbs/uniclass2015/1"
BSDD_API_URL = "https://api.bsdd.buildingsmart.org/api/Dictionary/v1/Classes"
PAGE_LIMIT = 1000
REQUEST_TIMEOUT_SECONDS = 30

KNOWN_TABLES = (
    "Ac",
    "Co",
    "EF",
    "En",
    "FI",
    "PM",
    "Pr",
    "Ro",
    "SL",
    "Ss",
    "TE",
    "Zz",
)

UNICLASS_CODE_RE = re.compile(
    r"^(Ac|Co|EF|En|FI|PM|Pr|Ro|SL|Ss|TE|Zz)_\d{2}(?:_\d{2})*$"
)


def color_for_code(code: str) -> str:
    """Derive a deterministic hex colour from a classification code."""
    digest = hashlib.sha256(code.encode("utf-8")).digest()
    hue = int.from_bytes(digest[0:2], "big") / 65535.0
    saturation = 0.50 + (digest[2] / 255.0) * 0.35
    lightness = 0.35 + (digest[3] / 255.0) * 0.25
    r, g, b = colorsys.hls_to_rgb(hue, lightness, saturation)
    return f"#{round(r * 255):02x}{round(g * 255):02x}{round(b * 255):02x}"


def validate_page(
    payload: object, expected_offset: int, expected_total: int | None
) -> tuple[list[dict], int]:
    """Validate a single bSDD Classes response page and fail loudly on truncation."""
    if not isinstance(payload, dict):
        raise RuntimeError(f"Page at offset {expected_offset} is not a JSON object")

    total = payload.get("classesTotalCount")
    if not isinstance(total, int) or total <= 0:
        raise RuntimeError(
            f"Page at offset {expected_offset} has invalid classesTotalCount: {total!r}"
        )
    if expected_total is not None and total != expected_total:
        raise RuntimeError(
            f"classesTotalCount changed at offset {expected_offset}: "
            f"expected {expected_total}, got {total}"
        )

    actual_offset = payload.get("classesOffset")
    if actual_offset != expected_offset:
        raise RuntimeError(
            f"Page offset mismatch: expected {expected_offset}, got {actual_offset!r}"
        )

    classes = payload.get("classes")
    if not isinstance(classes, list):
        raise RuntimeError(f"Page at offset {expected_offset} has no classes list")

    reported_count = payload.get("classesCount")
    if reported_count != len(classes):
        raise RuntimeError(
            f"Page at offset {expected_offset} reported classesCount={reported_count!r} "
            f"but returned {len(classes)} entries"
        )

    return classes, total


def fetch_page(offset: int) -> dict:
    query = urllib.parse.urlencode(
        {
            "Uri": BSDD_DICTIONARY_URI,
            "Limit": PAGE_LIMIT,
            "Offset": offset,
        }
    )
    url = f"{BSDD_API_URL}?{query}"
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "ifc-classifier-uniclass-fetcher/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
            if resp.status != 200:
                raise RuntimeError(f"HTTP {resp.status} for {url}")
            body = resp.read().decode("utf-8")
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Failed to download {url}: {exc}") from exc

    try:
        return json.loads(body)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Invalid JSON returned by {url}: {exc}") from exc


def fetch_all_from_bsdd() -> tuple[list[dict], int, dict]:
    """Download every page of Uniclass 2015 from bSDD and verify completeness."""
    collected: list[dict] = []
    expected_total: int | None = None
    first_meta: dict = {}
    offset = 0

    while expected_total is None or offset < expected_total:
        payload = fetch_page(offset)
        if offset == 0:
            first_meta = {
                k: v for k, v in payload.items() if k != "classes"
            }
        classes, total = validate_page(payload, offset, expected_total)
        expected_total = total

        if not classes:
            raise RuntimeError(
                f"Partial download: empty page at offset {offset} "
                f"with {len(collected)}/{expected_total} classes collected"
            )

        collected.extend(classes)
        offset += len(classes)

    if len(collected) != expected_total:
        raise RuntimeError(
            f"Partial download: collected {len(collected)} classes, "
            f"expected classesTotalCount={expected_total}"
        )

    return collected, expected_total, first_meta


def load_all_from_dir(input_dir: Path) -> tuple[list[dict], int, dict]:
    """Read pre-downloaded <offset>.json bSDD page files and verify completeness."""
    if not input_dir.is_dir():
        raise RuntimeError(f"Input directory does not exist: {input_dir}")

    collected: list[dict] = []
    expected_total: int | None = None
    first_meta: dict = {}
    offset = 0

    while expected_total is None or offset < expected_total:
        page_path = input_dir / f"{offset}.json"
        if not page_path.is_file():
            raise RuntimeError(
                f"Partial download: missing page file {page_path} "
                f"({len(collected)}/{expected_total or '?'} classes collected)"
            )
        try:
            payload = json.loads(page_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"Invalid JSON in {page_path}: {exc}") from exc

        if offset == 0:
            first_meta = {
                k: v for k, v in payload.items() if k != "classes"
            }
        classes, total = validate_page(payload, offset, expected_total)
        expected_total = total

        if not classes:
            raise RuntimeError(
                f"Partial download: empty page {page_path} "
                f"with {len(collected)}/{expected_total} classes collected"
            )

        collected.extend(classes)
        offset += len(classes)

    if len(collected) != expected_total:
        raise RuntimeError(
            f"Partial download: collected {len(collected)} classes, "
            f"expected classesTotalCount={expected_total}"
        )

    return collected, expected_total, first_meta


def split_tables(
    classes: list[dict], expected_total: int
) -> tuple[dict[str, list[dict]], dict[str, dict]]:
    """Split validated bSDD classes by Uniclass table prefix, omitting bare roots."""
    if len(classes) != expected_total:
        raise RuntimeError(
            f"Class count mismatch: got {len(classes)}, expected {expected_total}"
        )

    tables: dict[str, list[dict]] = {prefix: [] for prefix in KNOWN_TABLES}
    roots: dict[str, dict] = {}
    seen_codes: set[str] = set()

    for entry in classes:
        if not isinstance(entry, dict):
            raise RuntimeError(f"Unexpected non-object class entry: {entry!r}")

        code = entry.get("code")
        name = entry.get("name")
        if not isinstance(code, str) or not code.strip():
            raise RuntimeError(f"Class entry has empty code: {entry!r}")
        if not isinstance(name, str) or not name.strip():
            raise RuntimeError(f"Class entry {code!r} has empty name")
        if code in seen_codes:
            raise RuntimeError(f"Duplicate Uniclass code: {code!r}")
        seen_codes.add(code)

        # Bare table root rows ("Ss", "EF", ...) are omitted to match uniclass_pr.json.
        if "_" not in code:
            if code not in tables:
                raise RuntimeError(f"Unexpected root code without underscore: {code!r}")
            roots[code] = entry
            continue

        if not UNICLASS_CODE_RE.match(code):
            raise RuntimeError(f"Unexpected Uniclass code format: {code!r}")

        prefix = code.split("_", 1)[0]
        # Keep code and name verbatim to honour NBS CC BY-ND 4.0 terms.
        tables[prefix].append(
            {
                "code": code,
                "name": name,
                "color": color_for_code(code),
                "elements": [],
            }
        )

    missing_roots = [t for t in KNOWN_TABLES if t not in roots]
    if missing_roots:
        raise RuntimeError(f"Missing bare table root rows: {missing_roots}")

    empty_tables = [t for t in KNOWN_TABLES if not tables[t]]
    if empty_tables:
        raise RuntimeError(f"Empty Uniclass tables after split: {empty_tables}")

    kept_total = sum(len(rows) for rows in tables.values())
    if kept_total + len(roots) != expected_total:
        raise RuntimeError(
            f"Validation mismatch: kept {kept_total} + roots {len(roots)} "
            f"!= expected {expected_total}"
        )

    for prefix in tables:
        tables[prefix].sort(key=lambda item: item["code"])

    return tables, roots


def main(argv: list[str] | None = None) -> int:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Fetch Uniclass 2015 tables from bSDD and write static JSON files."
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=repo_root / "public" / "data",
        help="Directory to write uniclass_<table>.json files (default: public/data)",
    )
    parser.add_argument(
        "--input-dir",
        type=Path,
        default=None,
        help="Optional directory with pre-downloaded <offset>.json bSDD page files",
    )
    parser.add_argument(
        "--include-pr",
        action="store_true",
        help="Also overwrite uniclass_pr.json (skipped by default to keep the bundled Pr file)",
    )
    args = parser.parse_args(argv)

    if args.input_dir is not None:
        classes, expected_total, meta = load_all_from_dir(args.input_dir)
    else:
        classes, expected_total, meta = fetch_all_from_bsdd()

    tables, _roots = split_tables(classes, expected_total)

    args.output_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    for prefix in KNOWN_TABLES:
        if prefix == "Pr" and not args.include_pr:
            continue
        out_path = args.output_dir / f"uniclass_{prefix.lower()}.json"
        out_path.write_text(
            json.dumps(tables[prefix], indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        print(f"Wrote {out_path} ({len(tables[prefix])} classes)")
        written += 1

    print(
        f"Validated {expected_total} bSDD classes "
        f"(version {meta.get('version')}, released {meta.get('releaseDate')}); "
        f"wrote {written} table files."
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as err:
        print(f"Error: {err}", file=sys.stderr)
        raise SystemExit(1)
