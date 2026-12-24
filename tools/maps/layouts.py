# /// script
# dependencies = ["pillow"]
# ///
# Step 4: the hand-designed competitive layouts of the Dhaka maps (replaces the random search in grid.mjs).
#   Each map sits on the real landmark (areas: centre + rotation, metres from areas.json's centre) and keeps the real
#   street pattern as its lanes, squared to the 2 m grid. Everything is a rectangle of cells (r0, c0, r1, c1), inclusive.
#     floors  carve open ground, with what it's paved with (road | path | tile | market)
#     blds    who owns the solid cells round it: (rect, style, storeys); a solid cell outside every rect joins the nearest
#     props   cover, placed on purpose: (kind, row, col, "h" | "v")
#   The script measures what makes a map fair (routes, sightlines, entrances, lane widths) and refuses a broken one.
# Writes maps-src/<id>/04-gameplay/{<id>.txt, layout.json, routes.json, preview.png} and the generated block in
# packages/game/src/maps.ts. Run: uv run tools/maps/layouts.py
import json
import math
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
W, H, CELL, RUN = 80, 60, 2, 5.4

# kind: (collision char, cells long, cells wide). o = 1.1 m, m = 1.7 m, O = 2.5 m (map.ts COVER_H)
PROPS = {
    "rickshaw-van": ("o", 2, 1), "fruit-cart": ("o", 2, 1), "sacks": ("o", 1, 1), "bricks": ("o", 2, 1), "barrier": ("o", 2, 1),
    "planter": ("o", 2, 1), "median": ("o", 4, 1), "rings": ("o", 1, 1), "crates": ("o", 1, 1),
    "rickshaws": ("m", 1, 1), "cng": ("m", 2, 1), "microbus": ("m", 2, 1),
    "bus": ("O", 5, 1), "covered-van": ("O", 3, 1), "tong": ("O", 2, 1), "police-box": ("O", 1, 1), "generator": ("O", 2, 1),
}

MAPS = {
    # The circle is mid. West arc (tower forecourts) is A, east arc (DNCC kitchen-market side) is B.
    "gulshan2": {
        "name": "Gulshan 2", "centre": (-38, -10), "rot": -22,
        "T": (50, 34, 53, 45), "D": (2, 34, 5, 45), "a": (15, 10, 24, 21), "b": (15, 58, 24, 69),
        "floors": [
            ((46, 12, 49, 67), "road"), ((50, 34, 53, 45), "road"),
            ((36, 12, 45, 17), "road"), ((31, 10, 35, 22), "path"), ((27, 10, 30, 14), "path"), ((14, 9, 26, 22), "tile"),
            ((32, 23, 34, 31), "path"), ((23, 32, 36, 47), "road"), ((37, 33, 45, 39), "road"), ((22, 23, 25, 31), "road"),
            ((10, 41, 22, 46), "road"), ((2, 34, 5, 45), "road"), ((6, 11, 9, 68), "road"),
            ((10, 17, 13, 21), "path"), ((10, 25, 21, 28), "path"),
            ((14, 57, 26, 70), "market"), ((10, 58, 13, 62), "market"), ((10, 51, 28, 54), "road"), ((18, 55, 21, 56), "market"),
            ((25, 48, 28, 50), "road"), ((37, 62, 45, 67), "road"), ((32, 57, 36, 71), "market"), ((27, 66, 31, 70), "market"),
            ((39, 40, 41, 61), "market"),
        ],
        "solid": [((28, 36, 31, 43), "island"), ((6, 21, 7, 22), "kiosk"), ((8, 28, 9, 29), "kiosk"), ((8, 52, 9, 53), "kiosk"), ((6, 58, 7, 59), "kiosk"),
                  ((46, 22, 47, 23), "kiosk"), ((48, 29, 49, 30), "kiosk"), ((48, 50, 49, 51), "kiosk"), ((46, 57, 47, 58), "kiosk")],
        "blds": [
            ((0, 0, 9, 10), "res", 9), ((0, 11, 5, 22), "office", 12), ((0, 23, 5, 33), "glass", 14), ((0, 34, 1, 45), "office", 12), ((0, 46, 5, 58), "glass", 13), ((0, 59, 5, 79), "res", 10),
            ((10, 0, 26, 8), "glass", 12), ((27, 0, 38, 9), "res", 10), ((39, 0, 59, 11), "office", 9),
            ((10, 11, 13, 16), "office", 6), ((10, 22, 13, 24), "office", 6), ((14, 23, 21, 24), "office", 6), ((10, 29, 21, 40), "glass", 16), ((26, 15, 31, 31), "office", 12), ((35, 18, 45, 32), "glass", 15),
            ((10, 47, 24, 50), "net", 13), ((10, 55, 17, 57), "market", 3), ((10, 63, 13, 71), "market", 3), ((22, 55, 31, 65), "market", 3), ((29, 48, 38, 56), "res", 8), ((42, 40, 45, 61), "market", 4),
            ((6, 69, 26, 79), "market", 4), ((27, 71, 37, 79), "res", 7), ((38, 68, 59, 79), "res", 9),
            ((50, 12, 59, 24), "res", 8), ((50, 25, 59, 33), "glass", 11), ((54, 34, 59, 45), "wall", 1), ((50, 46, 59, 56), "office", 10), ((50, 57, 59, 67), "res", 8),
        ],
        "props": [
            # A: tower forecourt. A van is the default plant cover, planters cut the main and link angles
            ("covered-van", 19, 14, "h"), ("planter", 16, 19, "v"), ("planter", 23, 11, "h"), ("microbus", 22, 18, "h"), ("planter", 14, 12, "h"), ("generator", 25, 21, "h"),
            ("police-box", 32, 12, "h"), ("planter", 34, 18, "h"), ("microbus", 39, 16, "v"), ("barrier", 43, 12, "h"), ("planter", 24, 27, "h"),
            # circle: corner cover round the island, no straight line through it
            ("covered-van", 26, 34, "h"), ("cng", 30, 46, "v"), ("barrier", 33, 35, "h"), ("barrier", 25, 44, "v"), ("police-box", 35, 46, "h"),
            ("bus", 40, 36, "v"), ("covered-van", 14, 45, "v"), ("barrier", 19, 42, "h"), ("cng", 11, 42, "v"),
            # B: kitchen market. Stalls and carts, tighter than A
            ("tong", 18, 64, "h"), ("tong", 21, 61, "v"), ("fruit-cart", 16, 59, "h"), ("sacks", 23, 67, "h"), ("sacks", 23, 68, "h"), ("fruit-cart", 20, 68, "v"), ("rings", 24, 63, "h"), ("bricks", 15, 67, "h"),
            ("rickshaws", 33, 62, "h"), ("rickshaws", 33, 63, "h"), ("bricks", 35, 67, "h"), ("rickshaw-van", 34, 58, "v"), ("cng", 41, 62, "v"), ("fruit-cart", 39, 51, "h"), ("sacks", 41, 56, "h"),
            ("cng", 21, 51, "v"), ("bricks", 27, 53, "h"), ("sacks", 15, 54, "h"),
            # streets behind both teams: long views broken by parked traffic
            ("bus", 49, 18, "h"), ("bus", 46, 61, "h"), ("microbus", 46, 26, "h"), ("cng", 46, 53, "h"), ("covered-van", 6, 31, "h"), ("covered-van", 6, 47, "h"), ("cng", 9, 17, "h"), ("microbus", 9, 62, "h"),
        ],
        "callouts": [["A Main", 14, 40], ["A Elbow", 16, 33], ["A Link", 27, 23.5], ["Bank Lane", 26.5, 14], ["Circle", 39.5, 25.5], ["Mid", 36.5, 42], ["Top Mid", 44, 14], ["B Link", 52.5, 25], ["Market", 52, 40], ["B Main", 64.5, 41], ["B Elbow", 62, 34], ["North Ave", 22, 7.5], ["South Ave", 27, 48]],
    },
    # Mid is the road under the station: piers, a planted median and stopped buses. A is the fire-service yard, B the hospital yard.
    "mirpur": {
        "name": "Mirpur 10", "centre": (-22, -48), "rot": -13.5,
        "T": (52, 34, 55, 45), "D": (2, 34, 5, 45), "a": (15, 10, 25, 21), "b": (17, 58, 27, 69),
        "floors": [
            ((41, 27, 51, 52), "road"), ((52, 34, 55, 45), "road"), ((43, 10, 47, 26), "road"), ((43, 53, 47, 69), "road"),
            ((10, 32, 40, 47), "road"), ((2, 34, 5, 45), "road"), ((6, 12, 9, 67), "path"),
            ((32, 10, 42, 15), "market"), ((27, 10, 31, 14), "market"), ((14, 9, 26, 22), "tile"), ((10, 14, 13, 18), "path"),
            ((19, 23, 22, 31), "market"), ((34, 16, 36, 31), "market"),
            ((34, 64, 42, 69), "path"), ((29, 65, 33, 69), "path"), ((16, 57, 28, 70), "tile"), ((10, 57, 15, 60), "path"),
            ((24, 48, 27, 56), "market"), ((37, 48, 39, 63), "market"),
        ],
        "solid": [((45, 38, 48, 41), "island"), ((6, 22, 7, 23), "kiosk"), ((8, 29, 9, 30), "kiosk"), ((8, 49, 9, 50), "kiosk"), ((6, 56, 7, 57), "kiosk"),
                  ((43, 20, 44, 21), "kiosk"), ((46, 25, 47, 26), "kiosk"), ((46, 53, 47, 54), "kiosk"), ((43, 59, 44, 60), "kiosk")]
        + [((r, c, r, c), "pier") for r in (12, 21, 30, 39) for c in (36, 43)] + [((25, 38, 27, 43), "stairs"), ((16, 32, 17, 39), "stairs"), ((35, 41, 38, 47), "stairs"), ((42, 33, 43, 35), "stairs"), ((42, 45, 43, 47), "stairs")],
        "blds": [
            ((0, 0, 9, 11), "res", 6), ((0, 12, 5, 24), "res", 7), ((0, 25, 5, 33), "old", 5), ((0, 34, 1, 45), "wall", 1), ((0, 46, 5, 56), "res", 6), ((0, 57, 5, 79), "old", 5),
            ((10, 0, 28, 8), "wall", 1), ((29, 0, 42, 9), "old", 4), ((43, 0, 59, 9), "res", 6),
            ((10, 9, 13, 13), "res", 5), ((10, 19, 18, 31), "old", 4), ((23, 23, 33, 31), "market", 5), ((27, 15, 33, 22), "market", 4), ((37, 16, 42, 31), "res", 7),
            ((48, 10, 59, 22), "res", 6), ((52, 23, 59, 33), "market", 6), ((56, 34, 59, 45), "wall", 1), ((52, 46, 59, 58), "market", 9), ((48, 59, 59, 79), "res", 6),
            ((10, 48, 23, 56), "res", 7), ((10, 61, 15, 65), "old", 4), ((28, 48, 36, 56), "glass", 8), ((29, 57, 36, 63), "net", 9), ((40, 48, 42, 63), "res", 6),
            ((6, 66, 15, 79), "res", 6), ((16, 71, 33, 79), "wall", 1), ((34, 70, 47, 79), "res", 6),
        ],
        "props": [
            # A: fire-service yard, open middle, cover at the edges
            ("covered-van", 20, 14, "h"), ("bricks", 16, 19, "v"), ("rings", 23, 11, "h"), ("rings", 23, 12, "h"), ("cng", 24, 18, "h"), ("sacks", 15, 12, "h"), ("generator", 17, 10, "v"),
            ("tong", 33, 12, "h"), ("fruit-cart", 37, 14, "v"), ("rickshaws", 40, 11, "h"), ("sacks", 30, 14, "h"), ("fruit-cart", 35, 21, "h"), ("sacks", 21, 26, "h"),
            # mid: buses stagger the lanes either side of the median
            ("bus", 28, 33, "v"), ("bus", 20, 33, "v"), ("bus", 28, 46, "v"), ("bus", 10, 46, "v"),
            ("median", 11, 39, "v"), ("median", 20, 40, "v"), ("median", 30, 39, "v"), ("cng", 14, 33, "h"), ("rickshaws", 31, 43, "h"), ("rickshaws", 19, 44, "h"), ("microbus", 37, 34, "v"), ("cng", 33, 42, "h"),
            # circle
            ("rickshaws", 43, 34, "h"), ("rickshaws", 43, 35, "h"), ("police-box", 44, 44, "h"), ("barrier", 49, 35, "h"), ("barrier", 49, 43, "h"), ("bus", 45, 28, "v"), ("bus", 44, 51, "v"),
            # B: hospital yard under construction
            ("covered-van", 22, 63, "h"), ("bricks", 18, 67, "h"), ("microbus", 26, 60, "h"), ("planter", 19, 59, "v"), ("rings", 26, 67, "h"), ("bricks", 25, 65, "v"), ("generator", 17, 62, "h"),
            ("cng", 31, 65, "v"), ("bricks", 37, 66, "h"), ("microbus", 40, 68, "v"), ("tong", 38, 55, "h"), ("sacks", 26, 52, "h"),
            ("microbus", 47, 16, "h"), ("covered-van", 47, 63, "h"), ("covered-van", 6, 32, "h"), ("microbus", 6, 47, "h"), ("rickshaws", 9, 18, "h"), ("cng", 9, 60, "h"),
        ],
        "callouts": [["A Main", 12.5, 37], ["Hawkers", 23, 35], ["A Link", 27, 20.5], ["A Back", 16, 11.5], ["Station", 39.5, 17], ["Mid", 39.5, 30], ["Circle", 32, 48.5], ["B Link", 52, 25.5], ["Clinic Lane", 56, 38], ["B Main", 66.5, 36], ["B Back", 58.5, 12.5], ["Platform Rd", 24, 7.5], ["West Rd", 18, 45], ["East Rd", 62, 45]],
    },
    # Three different fights: the highway (long, B), the market arcade (close, mid) and the mosque road (medium, A).
    "uttara": {
        "name": "Uttara", "centre": (118, 158), "rot": 4,
        "T": (51, 32, 54, 43), "D": (2, 36, 5, 47), "a": (15, 9, 25, 21), "b": (15, 59, 25, 71),
        "floors": [
            ((46, 10, 50, 73), "road"), ((51, 32, 54, 43), "road"),
            ((34, 10, 45, 15), "road"), ((28, 9, 33, 13), "path"), ((14, 8, 27, 22), "tile"), ((10, 18, 13, 22), "path"),
            ((37, 16, 39, 32), "market"), ((34, 33, 45, 36), "tile"), ((25, 32, 33, 45), "tile"), ((22, 23, 24, 34), "market"),
            ((10, 40, 24, 43), "tile"), ((26, 46, 29, 50), "market"), ((21, 50, 29, 53), "market"), ((20, 54, 23, 57), "market"),
            ((2, 36, 5, 47), "road"), ((6, 12, 9, 73), "road"),
            ((14, 58, 45, 73), "road"), ((10, 62, 13, 70), "road"), ((41, 37, 43, 57), "market"),
        ],
        "solid": [((28, 37, 29, 40), "fountain"), ((28, 64, 31, 67), "brt"), ((36, 65, 38, 66), "brt"), ((10, 65, 12, 67), "brt"),
                  ((6, 22, 7, 23), "kiosk"), ((8, 30, 9, 31), "kiosk"), ((8, 53, 9, 54), "kiosk"), ((6, 59, 7, 60), "kiosk"),
                  ((46, 20, 48, 21), "kiosk"), ((48, 26, 50, 27), "kiosk"), ((48, 48, 50, 49), "kiosk"), ((46, 55, 48, 56), "kiosk")],
        "blds": [
            ((0, 0, 9, 11), "res", 6), ((0, 12, 5, 24), "res", 7), ((0, 25, 5, 35), "office", 9), ((0, 36, 1, 47), "wall", 1), ((0, 48, 5, 60), "glass", 10), ((0, 61, 5, 79), "office", 13),
            ((10, 0, 27, 7), "mosque", 3), ((28, 0, 45, 8), "res", 6), ((46, 0, 59, 9), "res", 7),
            ((10, 8, 13, 17), "mosque", 3), ((10, 23, 13, 28), "res", 6), ((14, 23, 21, 31), "res", 6), ((10, 29, 21, 39), "market", 4), ((25, 14, 36, 31), "market", 5), ((40, 16, 45, 32), "res", 7),
            ((51, 10, 59, 20), "res", 6), ((51, 21, 59, 31), "old", 5), ((55, 32, 59, 43), "wall", 1), ((51, 44, 59, 56), "office", 9), ((51, 57, 59, 79), "glass", 12),
            ((10, 44, 19, 57), "office", 11), ((20, 44, 25, 49), "market", 4), ((24, 54, 40, 57), "glass", 9), ((30, 46, 40, 53), "market", 5), ((44, 37, 45, 57), "market", 5),
            ((6, 74, 28, 79), "office", 12), ((29, 74, 59, 79), "res", 7),
        ],
        "props": [
            # A: mosque forecourt
            ("covered-van", 19, 13, "h"), ("planter", 16, 18, "v"), ("planter", 23, 10, "h"), ("cng", 23, 17, "h"), ("rickshaws", 16, 10, "h"), ("rickshaws", 17, 10, "h"), ("tong", 26, 20, "h"),
            ("tong", 31, 9, "v"), ("rickshaws", 36, 14, "h"), ("rickshaws", 37, 14, "h"), ("bricks", 42, 11, "h"), ("sacks", 38, 24, "h"), ("fruit-cart", 37, 30, "h"), ("sacks", 22, 29, "h"),
            # arcade: kiosks in the atrium
            ("tong", 26, 34, "h"), ("crates", 31, 42, "h"), ("crates", 32, 42, "h"), ("planter", 27, 41, "v"), ("crates", 32, 34, "h"), ("crates", 43, 34, "h"), ("crates", 17, 43, "h"), ("crates", 14, 40, "h"), ("crates", 41, 44, "h"),
            ("fruit-cart", 27, 48, "h"), ("sacks", 24, 50, "h"), ("sacks", 43, 52, "h"),
            # highway: bus bays, jersey barriers along the median
            ("bus", 40, 60, "v"), ("bus", 39, 71, "v"), ("bus", 32, 60, "v"), ("bus", 30, 72, "v"), ("barrier", 41, 65, "v"), ("barrier", 44, 65, "v"), ("barrier", 33, 65, "v"), ("covered-van", 34, 69, "v"), ("microbus", 36, 62, "v"),
            ("bus", 18, 61, "h"), ("covered-van", 24, 69, "h"), ("barrier", 22, 61, "h"), ("barrier", 23, 68, "h"), ("microbus", 20, 69, "h"), ("cng", 15, 60, "h"), ("barrier", 15, 68, "h"), ("cng", 25, 64, "h"),
            ("bus", 46, 13, "h"), ("bus", 50, 58, "h"), ("cng", 46, 45, "h"), ("covered-van", 6, 32, "h"), ("covered-van", 6, 49, "h"), ("cng", 9, 18, "h"), ("microbus", 9, 63, "h"),
        ],
        "callouts": [["A Main", 12.5, 41], ["Mosque Rd", 11.5, 30], ["A Link", 27.5, 23], ["A Back", 20, 11.5], ["Arcade", 35, 42], ["Atrium", 38.5, 31.5], ["Top Mid", 41.5, 13], ["Tailors", 22, 38], ["B Link", 51.5, 25], ["Highway", 69, 37], ["B Main", 62, 42], ["B Back", 63, 11.5], ["North Rd", 23, 7.5], ["Bus Stand", 25, 48]],
    },
}

FLOOR = set(".abTD")


def cells(rect):
    r0, c0, r1, c1 = rect
    return [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]


def build(mid, m):
    g = [["#"] * W for _ in range(H)]
    ground, solid = {}, {}
    for rect, kind in m["floors"]:
        for r, c in cells(rect):
            assert 0 < r < H - 1 and 0 < c < W - 1, f"{mid}: floor {rect} touches the edge"
            g[r][c] = "."
            ground[(r, c)] = kind
    for rect, kind in m["solid"]:
        for q in cells(rect):
            assert g[q[0]][q[1]] == ".", f"{mid}: {kind} at {q} is not on floor"
            g[q[0]][q[1]] = "#"
            solid[q] = kind
    for ch, key in (("T", "T"), ("D", "D"), ("a", "a"), ("b", "b")):
        for r, c in cells(m[key]):
            if g[r][c] == ".":
                g[r][c] = ch
    props = []
    for kind, r, c, d in m["props"]:
        ch, ln, wd = PROPS[kind]
        best = None
        for dr, dc in sorted(((a, b) for a in range(-2, 3) for b in range(-2, 3)), key=lambda q: abs(q[0]) + abs(q[1])):
            cs = [(r + dr + (i if d == "v" else j), c + dc + (j if d == "v" else i)) for i in range(ln) for j in range(wd)]
            under = [g[a][b] for a, b in cs]
            if any(u not in ".ab" for u in under) or (g[r][c] in "ab" and any(u != g[r][c] for u in under)):
                continue
            for a, b in cs:
                g[a][b] = ch
            r0, r1, c0, c1 = min(q[0] for q in cs), max(q[0] for q in cs), min(q[1] for q in cs), max(q[1] for q in cs)
            tight = sum(1 for a in range(r0 - 2, r1 + 3) for b in range(c0 - 2, c1 + 3) if 0 < a < H - 1 and 0 < b < W - 1 and g[a][b] in FLOOR and min(run(g, a, b, 0, 1), run(g, a, b, 1, 0)) < 2)
            # a 1.7 m vehicle within a jump (3.6 m) of 2.5 m cover would be a ladder onto it
            other = {"m": "O", "O": "m"}.get(ch)
            tight += 20 * sum(1 for x, y in cs for a in range(x - 3, x + 4) for b in range(y - 3, y + 4) if 0 < a < H and 0 < b < W and g[a][b] == other
                              and CELL * math.hypot(max(abs(a - x) - 1, 0), max(abs(b - y) - 1, 0)) < 3.6)
            for (a, b), u in zip(cs, under):
                g[a][b] = u
            if best is None or tight < best[0]:  # nudged up to 2 cells so it stands against a wall or leaves 2 cells to pass
                best = (tight, cs)
        assert best, f"{mid}: no room for {kind} at {(r, c)}"
        for a, b in best[1]:
            g[a][b] = ch
        props.append({"kind": kind, "ch": ch, "cells": best[1], "dir": d})
    rows = ["".join(r) for r in g]
    owner = {}
    for r in range(H):
        for c in range(W):
            if rows[r][c] == "#" and (r, c) not in solid:
                best = min(range(len(m["blds"])), key=lambda i: gap(m["blds"][i][0], r, c))
                owner[(r, c)] = best
    return rows, ground, solid, props, owner


def gap(rect, r, c):
    return math.hypot(max(rect[0] - r, 0, r - rect[2]), max(rect[1] - c, 0, c - rect[3]))


def flood(rows, starts):
    """Walking distance in metres (8-way, no corner cutting, as the bots walk)."""
    import heapq
    d, q = {s: 0.0 for s in starts}, [(0.0, s) for s in starts]
    ok = lambda r, c: rows[r][c] in FLOOR
    while q:
        k, (r, c) = heapq.heappop(q)
        if k > d[(r, c)]:
            continue
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                n = (r + dr, c + dc)
                if (dr or dc) and ok(*n) and (not (dr and dc) or (ok(r + dr, c) and ok(r, c + dc))):
                    nk = k + CELL * (1.41421 if dr and dc else 1)
                    if nk < d.get(n, 1e9):
                        d[n] = nk
                        heapq.heappush(q, (nk, n))
    return d


def measure(mid, m, rows):
    pick = lambda ch: [(r, c) for r in range(H) for c in range(W) if rows[r][c] == ch]
    floor = [(r, c) for r in range(H) for c in range(W) if rows[r][c] in FLOOR]
    dT, dD = flood(rows, pick("T")), flood(rows, pick("D"))
    assert len(dT) == len(floor), f"{mid}: {len(floor) - len(dT)} floor cells can't be reached: {[q for q in floor if q not in dT][:8]}"
    out = {}
    for s in "ab":
        cs = pick(s)
        near = lambda d: min(d[q] for q in cs)
        out[s.upper()] = {"attackSec": round(near(dT) / RUN, 1), "defendSec": round(near(dD) / RUN, 1)}
    A, B = pick("a"), pick("b")
    dA = flood(rows, A)
    out["rotateSec"] = round(min(dA[q] for q in B) / RUN, 1)
    # entrances: connected runs of floor just outside each site's room (the site rect grown by the margin it was carved with)
    # sightline: the longest straight line at eye height (only # and O block it), sampled in 64 directions
    longest, lines = (0, None), []
    for r, c in floor[::3]:
        for k in range(64):
            a = 2 * math.pi * k / 64
            t = 0.0
            while True:
                t += 0.5
                rr, cc = int(r + 0.5 + math.sin(a) * t), int(c + 0.5 + math.cos(a) * t)
                if rows[rr][cc] in "#O":
                    break
            if t * CELL > 60:
                lines.append((t * CELL, (r, c), (rr, cc)))
            if t * CELL > longest[0]:
                longest = (t * CELL, ((r, c), (rr, cc)))
    out["longestSightlineM"] = round(longest[0])
    out["longestAt"] = longest[1]
    seen = []  # the worst few distinct lines, so the next fix is obvious
    for d, a, b in sorted(lines, reverse=True):
        if all(math.dist(a, x) + math.dist(b, y) > 16 and math.dist(a, y) + math.dist(b, x) > 16 for _, x, y in seen):
            seen.append((round(d), a, b))
        if len(seen) == 6:
            break
    out["longLines"] = seen
    narrow = [(r, c) for r, c in floor if min(run(rows, r, c, 0, 1), run(rows, r, c, 1, 0)) < 2]
    out["oneCellGaps"] = narrow
    out["floorShare"] = round(len(floor) / (W * H), 2)
    return out


def run(rows, r, c, dr, dc):
    n = 1
    for s in (1, -1):
        k = 1
        while rows[r + dr * k * s][c + dc * k * s] in FLOOR:
            n += 1
            k += 1
    return n


STYLE = {"res": (196, 176, 150), "old": (200, 170, 90), "market": (190, 110, 60), "glass": (90, 140, 175), "office": (170, 178, 186), "net": (80, 140, 95), "mosque": (150, 200, 170), "wall": (120, 116, 110)}
GROUND = {"road": (88, 90, 96), "path": (150, 128, 112), "tile": (190, 184, 170), "market": (150, 140, 118)}


def preview(rows, ground, owner, m, path):
    k = 14
    im = Image.new("RGB", (W * k, H * k))
    d = ImageDraw.Draw(im)
    for r in range(H):
        for c in range(W):
            ch = rows[r][c]
            col = GROUND.get(ground.get((r, c)), (60, 60, 60))
            if ch == "#":
                col = STYLE[m["blds"][owner[(r, c)]][1]] if (r, c) in owner else (160, 60, 190)
            col = {"a": (240, 200, 80), "b": (240, 200, 80), "T": (220, 110, 100), "D": (100, 150, 220), "o": (240, 235, 225), "m": (90, 220, 120), "O": (20, 20, 24)}.get(ch, col)
            d.rectangle((c * k, r * k, c * k + k - 2, r * k + k - 2), fill=col)
    for n, c, r in m["callouts"]:
        d.text((c * k - 18, r * k - 5), n, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    im.save(path)


def main():
    built = {}
    for mid, m in MAPS.items():
        rows, ground, solid, props, owner = build(mid, m)
        facts = measure(mid, m, rows)
        out = os.path.join(ROOT, "maps-src", mid, "04-gameplay")
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, f"{mid}.txt"), "w").write("\n".join(rows) + "\n")
        json.dump({
            "id": mid, "name": m["name"], "cell": CELL, "size": [W, H],
            "area": {"centre": {"x": m["centre"][0], "z": m["centre"][1]}, "rotationDeg": m["rot"]},
            "ground": [[r, c, k] for (r, c), k in ground.items()], "solid": [[r, c, k] for (r, c), k in solid.items()],
            "owner": [[r, c, i] for (r, c), i in owner.items()], "blds": [{"rect": b[0], "style": b[1], "floors": b[2]} for b in m["blds"]],
            "props": props, "callouts": m["callouts"],
        }, open(os.path.join(out, "layout.json"), "w"), separators=(",", ":"))
        json.dump(facts, open(os.path.join(out, "routes.json"), "w"), indent=1)
        preview(rows, ground, owner, m, os.path.join(out, "preview.png"))
        built[mid] = rows
        print(mid, json.dumps(facts))
    if "--dry" in sys.argv:
        return
    path = os.path.join(ROOT, "packages/game/src/maps.ts")
    src, mark = open(path).read(), "// ---- Dhaka maps: generated by tools/maps/"
    block = "// ---- Dhaka maps: generated by tools/maps/layouts.py. Don't edit by hand. ----\n\n"
    for mid, rows in built.items():
        block += f"/** {MAPS[mid]['name']}: {W * CELL}×{H * CELL} m on the real junction. */\nexport const {mid.upper()} = `\n" + "\n".join(rows) + "`;\n\n"
    block += "/** Minimap callouts for the Dhaka maps: [name, column, row]. */\nexport const DHAKA_CALLOUTS: Record<string, [string, number, number][]> = {\n"
    block += "".join(f"  {mid}: {json.dumps(MAPS[mid]['callouts'])},\n" for mid in built) + "};\n"
    open(path, "w").write(src[:src.index(mark)] + block)


main()
