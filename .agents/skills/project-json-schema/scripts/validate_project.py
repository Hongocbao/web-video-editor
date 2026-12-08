#!/usr/bin/env python3
"""Kiểm tra ProjectJSON của editor video. Dùng: python validate_project.py project.json"""
import json
import math
import sys

TRACK_TYPES = {"video", "audio", "text"}
ASSET_TYPES = {"video", "audio", "image"}
ASPECT_RATIOS = {"16:9", "9:16", "1:1"}
TRANSITION_TYPES = {"none", "fade", "slideLeft", "zoomIn"}
EFFECTS = {"brightness", "contrast", "saturation", "blur", "fadeIn", "fadeOut", "chromaKey"}


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def validate(p):
    errs = []
    if p.get("version") != 1:
        errs.append("version phải là 1")
    if not isinstance(p.get("id"), str) or not p["id"].strip():
        errs.append("project.id không được để trống")
    if not isinstance(p.get("name"), str) or not p["name"].strip():
        errs.append("project.name không được để trống")
    aspect_ratio = p.get("aspectRatio", "16:9")
    if aspect_ratio not in ASPECT_RATIOS:
        errs.append(f"project.aspectRatio không hợp lệ: {aspect_ratio}")

    s = p.get("settings", {})
    for k in ("width", "height", "fps", "sampleRate"):
        if not is_int(s.get(k)) or s[k] <= 0:
            errs.append(f"settings.{k} phải là số nguyên dương")

    assets = {}
    for a in p.get("assets", []):
        aid = a.get("id")
        if not isinstance(aid, str) or not aid.strip():
            errs.append("asset thiếu id")
            continue
        if aid in assets:
            errs.append(f"asset trùng id: {aid}")
        assets[aid] = a
        if a.get("type") not in ASSET_TYPES:
            errs.append(f"asset {aid}: type không hợp lệ")
        if not isinstance(a.get("src"), str) or not a["src"].strip():
            errs.append(f"asset {aid}: thiếu src")
        if a.get("type") in ("video", "audio") and (
            not is_int(a.get("duration")) or a["duration"] <= 0
        ):
            errs.append(f"asset {aid}: thiếu duration (số nguyên dương ms)")

    seen_tracks = set()
    seen_clips = set()
    for t in p.get("tracks", []):
        tid = t.get("id")
        if tid in seen_tracks:
            errs.append(f"track trùng id: {tid}")
        seen_tracks.add(tid)
        ttype = t.get("type")
        if ttype not in TRACK_TYPES:
            errs.append(f"track {tid}: type không hợp lệ")

        clips = t.get("clips", [])
        for c in clips:
            cid = c.get("id")
            if cid in seen_clips:
                errs.append(f"clip trùng id: {cid}")
            seen_clips.add(cid)

            start_time = c.get("startTime")
            duration = c.get("duration")
            trim_start = c.get("trimStart")
            trim_end = c.get("trimEnd")
            speed = c.get("speed", 1)
            volume = c.get("volume", 1)

            if not is_int(start_time) or start_time < 0:
                errs.append(f"clip {cid}: startTime phải là số nguyên >= 0")
            if not is_int(duration) or duration <= 0:
                errs.append(f"clip {cid}: duration phải là số nguyên > 0")
            if not is_int(trim_start) or trim_start < 0:
                errs.append(f"clip {cid}: trimStart phải là số nguyên >= 0")
            if not is_int(trim_end) or trim_end < 0:
                errs.append(f"clip {cid}: trimEnd phải là số nguyên >= 0")
            if is_int(trim_start) and is_int(trim_end) and trim_end < trim_start:
                errs.append(f"clip {cid}: trimEnd phải >= trimStart")
            if not is_num(speed) or speed <= 0 or speed > 16:
                errs.append(f"clip {cid}: speed phải trong khoảng (0, 16]")
            if not is_num(volume) or volume < 0 or volume > 1:
                errs.append(f"clip {cid}: volume phải trong khoảng [0, 1]")

            if ttype == "text":
                text_content = c.get("textContent")
                if not isinstance(text_content, str) or not text_content.strip():
                    errs.append(f"clip {cid}: clip chữ thiếu textContent không rỗng")
            else:
                src = c.get("src")
                if not isinstance(src, str) or not src.strip():
                    errs.append(f"clip {cid}: clip media thiếu src")
                if is_int(trim_start) and is_int(trim_end):
                    if trim_end <= trim_start:
                        errs.append(f"clip {cid}: trimEnd phải > trimStart")
                    if is_int(duration) and is_num(speed):
                        if trim_start + math.floor(duration * speed) > trim_end:
                            errs.append(
                                f"clip {cid}: duration * speed vượt quá khoảng [trimStart, trimEnd]"
                            )
                aid = c.get("assetId")
                if aid is not None:
                    a = assets.get(aid)
                    if a is None:
                        errs.append(f"clip {cid}: assetId '{aid}' không tồn tại")
                    elif a.get("duration") and is_int(trim_end) and trim_end > a["duration"]:
                        errs.append(f"clip {cid}: trimEnd vượt quá độ dài file nguồn")

            for tr_key in ("transitionIn", "transitionOut"):
                tr = c.get(tr_key)
                if tr is not None:
                    if not isinstance(tr, dict):
                        errs.append(f"clip {cid}: {tr_key} phải là object")
                    else:
                        if tr.get("type", "none") not in TRANSITION_TYPES:
                            errs.append(f"clip {cid}: {tr_key}.type không hợp lệ")
                        if not is_int(tr.get("durationMs", 0)) or tr.get("durationMs", 0) < 0:
                            errs.append(f"clip {cid}: {tr_key}.durationMs phải là số nguyên >= 0")

            for e in c.get("effects", []):
                if e.get("type") not in EFFECTS:
                    errs.append(f"clip {cid}: hiệu ứng lạ {e.get('type')}")

        ordered = sorted(
            (c for c in clips if is_int(c.get("startTime")) and is_int(c.get("duration"))),
            key=lambda c: c["startTime"],
        )
        for prev, cur in zip(ordered, ordered[1:]):
            if prev["startTime"] + prev["duration"] > cur["startTime"]:
                errs.append(f"track {tid}: clip {prev['id']} chồng lên {cur['id']}")
    return errs


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Cách dùng: validate_project.py project.json")
        sys.exit(2)
    with open(sys.argv[1], encoding="utf-8") as f:
        errors = validate(json.load(f))
    if errors:
        print("Project KHÔNG hợp lệ:")
        for e in errors:
            print(" -", e)
        sys.exit(1)
    print("Project hợp lệ")
