#!/usr/bin/env python3
"""Compare two Quartz builds (output folders) file by file: the site acceptance test.

    python3 compare-builds.py <before> <after> [--show N]

Every file must be byte-identical, with one proven-harmless exception: Quartz numbers the
Explorer's DOM ids (`explorer-17`) with a module-level counter that depends on which worker
renders which page, so two builds of the same input differ there. Such a file counts as
identical when it is identical after renumbering its explorer ids in order of appearance
(each page's ids keep pointing at the same elements: id= and aria-controls= stay paired).

Exit 0 when the trees match under that rule, 1 otherwise, 2 when a folder is missing. Prints the counts per extension.
"""

from __future__ import annotations

import argparse
import collections
import re
import sys
from pathlib import Path

EXPLORER_ID = re.compile(rb"explorer-(\d+)")


def renumber_explorer_ids(data: bytes) -> bytes:
    seen: dict[bytes, bytes] = {}

    def sub(m: re.Match) -> bytes:
        return b"explorer-#" + seen.setdefault(m.group(1), str(len(seen)).encode())

    return EXPLORER_ID.sub(sub, data)


def files(root: Path) -> dict[str, Path]:
    return {p.relative_to(root).as_posix(): p for p in root.rglob("*") if p.is_file()}


def first_difference(a: bytes, b: bytes, context: int = 120) -> str:
    i = next((k for k in range(min(len(a), len(b))) if a[k] != b[k]), min(len(a), len(b)))
    lo = max(0, i - context)
    return (
        f"    at byte {i}:\n    - {a[lo : i + context].decode('utf-8', 'replace')!r}\n"
        f"    + {b[lo : i + context].decode('utf-8', 'replace')!r}"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("before", type=Path)
    ap.add_argument("after", type=Path)
    ap.add_argument("--show", type=int, default=5, help="print the first difference of N files")
    args = ap.parse_args()
    for folder in (args.before, args.after):
        if not folder.is_dir():
            ap.error(f"{folder} is not a directory")

    a, b = files(args.before), files(args.after)
    only_a, only_b = sorted(set(a) - set(b)), sorted(set(b) - set(a))
    stats: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    different: list[str] = []
    for rel in sorted(set(a) & set(b)):
        ext = Path(rel).suffix or "(none)"
        da, db = a[rel].read_bytes(), b[rel].read_bytes()
        if da == db:
            stats[ext]["identical"] += 1
        elif renumber_explorer_ids(da) == renumber_explorer_ids(db):
            stats[ext]["explorer ids only"] += 1
        else:
            stats[ext]["DIFFERENT"] += 1
            different.append(rel)

    print(f"{args.before} ({len(a)} files) vs {args.after} ({len(b)} files)")
    for ext in sorted(stats):
        print(f"  {ext:8} " + ", ".join(f"{n} {k}" for k, n in sorted(stats[ext].items())))
    total = collections.Counter()
    for c in stats.values():
        total.update(c)
    print("  total    " + ", ".join(f"{n} {k}" for k, n in sorted(total.items())))
    for rel in only_a:
        print(f"  only in before: {rel}")
    for rel in only_b:
        print(f"  only in after:  {rel}")
    for rel in different[: args.show]:
        print(f"  DIFFERENT {rel}\n{first_difference(renumber_explorer_ids(a[rel].read_bytes()), renumber_explorer_ids(b[rel].read_bytes()))}")
    ok = not (different or only_a or only_b)
    print("IDENTICAL (up to explorer ids)" if ok else "NOT IDENTICAL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
