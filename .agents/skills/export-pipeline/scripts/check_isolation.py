#!/usr/bin/env python3
"""Kiểm tra trang có đủ header cross-origin isolation cho FFmpeg.wasm đa luồng."""
import sys
import urllib.request

NEED = {
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
}

if len(sys.argv) != 2:
    print("Cách dùng: check_isolation.py http://localhost:3000")
    sys.exit(2)

with urllib.request.urlopen(sys.argv[1]) as r:
    headers = {k.lower(): v for k, v in r.headers.items()}

ok = True
for name, want in NEED.items():
    got = headers.get(name)
    status = "OK " if got == want else "THIẾU"
    if got != want:
        ok = False
    print(f"[{status}] {name}: {got or '(không có)'} (cần {want})")
sys.exit(0 if ok else 1)
