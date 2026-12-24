# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5", "pillow==13.0.0", "pyproj==3.8.0", "rasterio==1.5.2", "shapely==2.2.0"]
# ///
"""Build the terrain tiles for the 3D city view (see docs/CITY3D.md).

    uv run data-pipeline/city3d/terrain.py [--cache DIR] [--out DIR] [--print-pins]

Source: LiDAR for Scotland Phase 5 DTM, 0.5 m, EPSG:27700, heights in metres above
Ordnance Datum Newlyn. Each 5 km quarter file is a tiled GeoTIFF with internal
overviews, so only its 4x overview (2 m) is read over HTTP, never the 400 MB
file. That overview is the plain average of 4x4 source pixels (checked against
block means of the 0.5 m data). The pins below fix the ETag and size of every
file and the SHA-256 of the pixels read; a change stops the build.

Steps: average the 2 m grid into one Web Mercator grid per zoom, fill the cells
with no source data by smooth (Laplace) extension of their surroundings so there
is no cliff, quantise to HEIGHT_STEP, encode Terrarium PNGs, then decode the PNGs
again and compare them with the 0.5 m source at random points. Every zoom is cut
from a single array, so neighbouring tiles share exact values and cannot seam.
"""

import argparse
import hashlib
import io
import json
import logging
import math
import os
import shutil
import sys
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio import features
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.warp import reproject
from rasterio.windows import Window
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline_io import atomic_text_writer, configure_logging  # noqa: E402

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "frontend/fire_website/public/data/city3d"
CACHE = Path.home() / "Library/Caches/firesight-3d-src/terrain"
WARDS = ROOT / "backend/data/glasgow_wards.geojson"  # geometry only, never the demo properties

BASE_URL = "https://srsp-open-data.s3.eu-west-2.amazonaws.com/lidar/phase-5/dtm/27700/gridded/"
FILE_SUFFIX = "_50CM_DTM_PHASE5.tif"
RETRIEVED_ON = "2026-12-22"
OVERVIEW = 4  # read the 4x overview: 2 m cells
SOURCE_CELL = 0.5 * OVERVIEW
QUARTER = 5000  # metres per quarter file
BUFFER_M = 1500.0
NODATA = -9999.0
# The source has interpolation artefacts (heights down to -278 m) within 100 m of the edge of the survey.
# Cells within this distance of a no-data cell are dropped and filled like any other gap.
TRIM_M = 200.0

MIN_ZOOM, MAX_ZOOM, TILE = 8, 12, 512
BOUNDS_STEP = 0.00005  # degrees; bounds are rounded inwards to this, so none reaches past a tile edge
HEIGHT_STEP = 0.0625  # metres; heights are rounded to this before encoding
WORLD = 40075016.685578488  # Web Mercator circumference in metres
ORIGIN = WORLD / 2

# name: (ETag, bytes, SHA-256 of the float32 pixels read from the 4x overview)
PINS = {
    "NS45NE": ("754a95a94f9ced31ca856de6dafb5913-3", 24661137, "72d34637a4d0867054d6fead1a14767e8d13ddc839137a03affeced9b3d1b751"),
    "NS46NE": ("7e94d206ed7a53804855720e42d0dbdf-45", 372531842, "9b42d6f3395916d992b9785526e4a832add6e9ef23342264f3f604af1ef94536"),
    "NS46SE": ("8fd11410d5dd4b49bb0a4e22830eb5d9-36", 297027083, "a6afa52901b12c88554acff9c4628a3a0bee90ba198522fb7f28b8299ccaaee2"),
    "NS47SE": ("6c84162c4815c58cfdde4022b84bc2b4-47", 386393835, "6d1533ef96e61132ed2e172e92a4a9b0470eec698ba926f21e1383c116546aa7"),
    "NS55NE": ("24f486adf8fb57ab9d77b378ca6f6fe0-51", 426602334, "651f9fae7c93108aa383cf1c1f0f05dad033022f5d91d47a2a1440c00775d3c4"),
    "NS55NW": ("8d6a54db9dcc4c06a02bde34075da96e-39", 325617042, "7d1bf772384fec4bfcd0ff1680e96557ccfea781596bd2a3d293b08835b2ff6b"),
    "NS56NE": ("7cf6efcb78b4c27df69735504c7a2e14-51", 423632234, "d2a03c948b28259061b0c361676e3c783e3c15697605be9a977a17f01a6edf73"),
    "NS56NW": ("4881977f06bda74f95e2198eb2d6e8c8-48", 399688284, "fc73c51f38f611285a9feacb6e4499dae46e6ab6ce2464c4e1ece801d4ef377f"),
    "NS56SE": ("a1539bb3e2dfae73ce2cb1ca11ebe668-50", 413651306, "a1691213645923ae85ffa0643da966e21e9f5eb2e1009ad9de9ab70ddc5b8b87"),
    "NS56SW": ("2a8ada1a563e9d9a3f0cc21734d7f640-49", 407014441, "5b0424837ca4aeadee25518ca9c526f18fbb93a4789c5917e4922d85529fd6ed"),
    "NS57SE": ("27d4c2ee32ddab41fb3e8e1ef85fe4a4-49", 407052238, "8b1edccbd61738ded05ef51842679454c72818d24d39654f05e2f55c5916209f"),
    "NS57SW": ("b36ad29596bbb299e2d17de4a547234a-51", 427678635, "0c1658328578e65a6c1bb53cf49d3e0dbc53c223443783852b03efff12e5ea2b"),
    "NS65NE": ("664fa89854cae7634e37fc5126f25165-16", 126650810, "bd93bb0be1cf4c362a00679db214e8ffbedd61bd43aff23f68a08b3843ea3455"),
    "NS65NW": ("24961029445f851901ceeda84c48fcb2-30", 247121045, "755c3a020f2ea152f1af6b022061f24702d0a3ab6e0c85bd7519b3556cb15a41"),
    "NS65SW": ("867f397fb29d44fdb4535f5b05b0d709-3", 22715214, "e49b2f7c3520b9ba2db0aefb5f4610bb904f067b0ed5e14b2f2e3bccf3bf1077"),
    "NS66NE": ("8cd8641d4882d00c5732a56939a9cb04-48", 401220209, "172ed2a7d93ed2e89f7f3f2338a885d21633bac1c732e485f97106bf58b8548f"),
    "NS66NW": ("395f031342a2d766b956da2dc02d9381-49", 410931892, "e12b023e8f7833961c4b50f5e055a978deb3bd4fa6e815032c5055c02723d074"),
    "NS66SE": ("078faefc31c6908c20f4ce291870b4a2-49", 407280636, "0a499caa33526810441ddfb284d2b5e9fa43c47670c61c95b51c1973984af138"),
    "NS66SW": ("ed4e6fab369fdc721488f5def438bfa6-49", 408176055, "abdf593cb7b50c034111cfc13f84004be3ec5bc3d02f9f7ec14b0f55ff787078"),
    "NS67SE": ("ab9b4fc700e1b5235b970f0c35d9ad6f-50", 412215139, "e99df9fec6ef281bc629ab5ece06f930f8a6481f6ced43fb2f1142a5243b7ff5"),
    "NS67SW": ("a4535336c9ec171b03ccb0bbdaf7c1d3-48", 399087440, "467e5a2769710670bf7573ae3468d7108c61f6bf396aa725e5140d571215df9f"),
    "NS76NW": ("877aa595e0d9d76c58412db497d282e9-50", 414071312, "c624dfa145072a87c42273c21dac1f2b7b54eaaf92ea8f817edcbe48aa99ab3b"),
    "NS76SW": ("49a4992a60c44fe440cd341c23e1fe4b-50", 415919704, "188b84d290518e5aedf0c05438ad7420e9f1e1fcc31d496b487be10d77d1dcf5"),
}

# SHA-256 of the 0.5 m windows used for the accuracy check (see check_accuracy).
TRUTH_SHA256 = "e9f0ba892bdf89da63e5465d202eaf042b9d215db7962a662e7bcb21e7e0f195"
TRUTH_POINTS, TRUTH_HALF, TRUTH_SEED = 2000, 4, 20261222
OPEN_GROUND_MAX_SLOPE = 15.0  # degrees over a 4 m window of the 0.5 m source


def quarter_origin(name):
    """South-west corner (easting, northing) of a quarter such as NS56NE."""
    easting = (int(name[2]) * 10000 + 200000) + (QUARTER if name[5] == "E" else 0)
    northing = (int(name[3]) * 10000 + 600000) + (QUARTER if name[4] == "N" else 0)
    return easting, northing


def quarter_at(x, y):
    e, n = int(x // QUARTER) * QUARTER, int(y // QUARTER) * QUARTER
    return f"NS{(e // 10000) % 10}{(n // 10000) % 10}{'N' if n % 10000 >= QUARTER else 'S'}{'E' if e % 10000 >= QUARTER else 'W'}", e, n


def file_url(name):
    return f"{BASE_URL}{name}{FILE_SUFFIX}"


def pixel_hash(array):
    return hashlib.sha256(np.ascontiguousarray(array, dtype="<f4").tobytes()).hexdigest()


def head(url):
    with urllib.request.urlopen(urllib.request.Request(url, method="HEAD")) as response:
        return response.headers["ETag"].strip('"'), int(response.headers["Content-Length"])


def open_remote(name):
    env = rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif")
    env.__enter__()
    return env, rasterio.open("/vsicurl/" + file_url(name))


def fetch_quarter(name, cache, pins_only):
    """The 4x overview of one quarter as float32, NaN where the source has no data."""
    path = cache / f"{name}_x{OVERVIEW}.npy"
    etag, size = head(file_url(name)) if (pins_only or not path.exists()) else (None, None)
    if path.exists() and not pins_only:
        array = np.load(path)
    else:
        env, dataset = open_remote(name)
        try:
            n = int(QUARTER / 0.5) // OVERVIEW
            array = dataset.read(1, out_shape=(n, n), resampling=Resampling.average).astype("float32")
            if (dataset.bounds.left, dataset.bounds.bottom) != tuple(map(float, quarter_origin(name))):
                raise SystemExit(f"{name}: file covers {dataset.bounds}, not the square its name says")
        finally:
            dataset.close()
            env.__exit__(None, None, None)
        cache.mkdir(parents=True, exist_ok=True)
        np.save(path, array)
    digest = pixel_hash(array)
    if not pins_only:
        want = PINS[name]
        if digest != want[2]:
            raise SystemExit(f"{name}: pixels changed (sha256 {digest}, pinned {want[2]})")
        if etag is not None and (etag, size) != want[:2]:
            raise SystemExit(f"{name}: file changed (ETag {etag}, {size} bytes, pinned {want[0]}, {want[1]})")
    return name, etag, size, digest, np.where(array == NODATA, np.nan, array)


def ward_area():
    """Wards united, in EPSG:27700 and Web Mercator, plus the 1.5 km buffer."""
    to_grid = Transformer.from_crs(4326, 27700, always_xy=True)
    to_merc = Transformer.from_crs(27700, 3857, always_xy=True)
    shapes = [shapely.from_geojson(json.dumps(f["geometry"])) for f in json.loads(WARDS.read_text())["features"]]
    wards = shapely.transform(shapely.union_all(shapes), lambda c: np.column_stack(to_grid.transform(c[:, 0], c[:, 1])))
    buffered = wards.buffer(BUFFER_M)
    merc = lambda g: shapely.transform(g, lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1])))  # noqa: E731
    return wards, buffered, merc(wards), merc(buffered), len(shapes)


def needed_quarters(area):
    xmin, ymin, xmax, ymax = area.bounds
    names = set()
    for e in range(int(xmin // QUARTER) * QUARTER, int(xmax) + QUARTER, QUARTER):
        for n in range(int(ymin // QUARTER) * QUARTER, int(ymax) + QUARTER, QUARTER):
            if area.intersects(shapely.box(e, n, e + QUARTER, n + QUARTER)):
                names.add(quarter_at(e, n)[0])
    return names


def mosaic(parts):
    origins = {name: quarter_origin(name) for name in parts}
    e0 = min(e for e, _ in origins.values())
    n1 = max(n for _, n in origins.values()) + QUARTER
    e1 = max(e for e, _ in origins.values()) + QUARTER
    n0 = min(n for _, n in origins.values())
    size = int(QUARTER / SOURCE_CELL)
    grid = np.full((int((n1 - n0) / SOURCE_CELL), int((e1 - e0) / SOURCE_CELL)), np.nan, dtype="float32")
    present = np.zeros(grid.shape, dtype=bool)  # inside a quarter file, whether or not it has data
    for name, array in parts.items():
        e, n = origins[name]
        row, col = int((n1 - n - QUARTER) / SOURCE_CELL), int((e - e0) / SOURCE_CELL)
        grid[row:row + size, col:col + size] = array
        present[row:row + size, col:col + size] = True
    return grid, Affine(SOURCE_CELL, 0, e0, 0, -SOURCE_CELL, n1), present


def trim_survey_edge(grid, present):
    """Drop cells within TRIM_M (square window) of a no-data cell inside a source file. Returns the count dropped."""
    reach = int(TRIM_M / SOURCE_CELL)
    near = present & np.isnan(grid)
    for axis in (0, 1):
        pad = [(reach + 1, reach) if a == axis else (0, 0) for a in (0, 1)]
        total = np.cumsum(np.pad(near, pad), axis=axis, dtype=np.int16)
        length = near.shape[axis]
        near = (np.take(total, np.arange(2 * reach + 1, 2 * reach + 1 + length), axis=axis)
                - np.take(total, np.arange(length), axis=axis)) > 0
    dropped = near & np.isfinite(grid)
    grid[dropped] = np.nan
    return int(dropped.sum())


def tile_range(bounds, zoom):
    span = WORLD / 2**zoom
    x0, y0, x1, y1 = bounds
    return (int((x0 + ORIGIN) // span), int((ORIGIN - y1) // span), int((x1 + ORIGIN) // span), int((ORIGIN - y0) // span))


def fill_holes(values):
    """Replace NaN by the smooth (Laplace) extension of the valid cells around it.

    Coarse to fine: block means give a starting guess for the holes, then a few
    neighbour-averaging sweeps over only the hole cells smooth it. The array edge
    is treated as flat. Valid cells are never changed, so no value is invented
    inside the surveyed area, and the fill meets the edge of the data with no step.
    """
    hole = np.isnan(values)
    if not hole.any():
        return values
    if hole.all():
        raise SystemExit("No source data in the terrain area")
    levels = [(np.where(hole, 0.0, values).astype("float64"), (~hole).astype("float64"))]
    while levels[-1][1].min() == 0 and min(levels[-1][0].shape) > 2:
        total, count = levels[-1]
        h, w = (total.shape[0] + 1) // 2 * 2, (total.shape[1] + 1) // 2 * 2
        total, count = (np.pad(a, ((0, h - a.shape[0]), (0, w - a.shape[1]))) for a in (total, count))
        levels.append(tuple(a.reshape(h // 2, 2, w // 2, 2).sum(axis=(1, 3)) for a in (total, count)))
    total, count = levels[-1]
    mean = total.sum() / count.sum()
    guess = np.where(count > 0, total / np.maximum(count, 1), mean)
    for total, count in reversed(levels[:-1]):
        guess = np.repeat(np.repeat(guess, 2, axis=0), 2, axis=1)[:total.shape[0], :total.shape[1]]
        known = count > 0
        guess = np.where(known, total / np.maximum(count, 1), guess)
        free = ~known
        for _ in range(60):
            padded = np.pad(guess, 1, mode="edge")
            average = (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2] + padded[1:-1, 2:]) / 4
            guess = np.where(free, average, guess)
    return np.where(hole, guess, values).astype("float32")


def quantise(values):
    """Terrarium units of 1/256 m, rounded to HEIGHT_STEP, as an int array."""
    unit = round(HEIGHT_STEP * 256)
    return (np.round((values.astype("float64") + 32768) * 256 / unit) * unit).astype("int64")


def encode_png(units):
    rgb = np.stack([(units >> 16) & 255, (units >> 8) & 255, units & 255], axis=-1).astype("uint8")
    buffer = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(buffer, "PNG", optimize=True, compress_level=9)
    return buffer.getvalue()


def decode_png(data):
    rgb = np.asarray(Image.open(io.BytesIO(data)).convert("RGB")).astype("int64")
    return (rgb[..., 0] * 65536 + rgb[..., 1] * 256 + rgb[..., 2]) / 256 - 32768


def write_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, staging = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(handle, "wb") as file:
            file.write(data)
        os.chmod(staging, 0o644)
        os.replace(staging, path)
    except BaseException:
        Path(staging).unlink(missing_ok=True)
        raise


def build_zoom(source, source_transform, zoom, bounds, outside, wards_merc, out_dir):
    x0, y0, x1, y1 = tile_range(bounds, zoom)
    span = WORLD / 2**zoom
    pixel = span / TILE
    shape = ((y1 - y0 + 1) * TILE, (x1 - x0 + 1) * TILE)
    transform = Affine(pixel, 0, x0 * span - ORIGIN, 0, -pixel, ORIGIN - y0 * span)
    grid = np.full(shape, NODATA, dtype="float32")
    reproject(source, grid, src_transform=source_transform, src_crs="EPSG:27700", src_nodata=np.nan,
              dst_transform=transform, dst_crs="EPSG:3857", dst_nodata=NODATA, resampling=Resampling.average)
    grid[grid == NODATA] = np.nan
    missing = np.isnan(grid)
    area = {
        "cells": int(grid.size), "filled": int(missing.sum()),
        "filled_in_wards": int((missing & features.rasterize([(wards_merc, 1)], out_shape=shape, transform=transform).astype(bool)).sum()),
        "filled_in_buffer": int((missing & features.rasterize([(outside, 1)], out_shape=shape, transform=transform).astype(bool)).sum()),
    }
    units = quantise(fill_holes(grid))
    files = {}
    for ty in range(y1 - y0 + 1):
        for tx in range(x1 - x0 + 1):
            data = encode_png(units[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE])
            relative = f"terrain/{zoom}/{x0 + tx}/{y0 + ty}.png"
            write_bytes(out_dir / relative, data)
            files[relative] = data
    return files, area, (x0, y0, x1, y1), grid


def fetch_truth(points, cache):
    """0.5 m windows (9x9) around the check points, read from the source files over HTTP."""
    by_quarter = {}
    for index, (x, y) in enumerate(points):
        by_quarter.setdefault(quarter_at(x, y)[0], []).append(index)
    half = TRUTH_HALF

    def read(item):
        name, indices = item
        e, n = quarter_origin(name)
        out = {}
        if name not in PINS:
            raise SystemExit(f"Check point falls in {name}, which is not a pinned source quarter")
        env, dataset = open_remote(name)
        try:
            for index in indices:
                col, row = int((points[index][0] - e) / 0.5), int((n + QUARTER - points[index][1]) / 0.5)
                if half <= col < 10000 - half and half <= row < 10000 - half:
                    out[index] = dataset.read(1, window=Window(col - half, row - half, 2 * half + 1, 2 * half + 1))
        finally:
            dataset.close()
            env.__exit__(None, None, None)
        return out

    windows = {}
    with ThreadPoolExecutor(6) as pool:
        for part in pool.map(read, sorted(by_quarter.items())):
            windows.update(part)
    keep = sorted(windows)
    return np.array([points[i] for i in keep]), np.stack([windows[i] for i in keep]).astype("float32")


def check_accuracy(out_dir, tiles, bounds, buffered, cache, source, source_transform):
    """Decode the written PNGs and compare with the 0.5 m source at random points."""
    rng = np.random.default_rng(TRUTH_SEED)
    xmin, ymin, xmax, ymax = buffered.bounds
    points = []
    while len(points) < TRUTH_POINTS:
        x, y = rng.uniform(xmin, xmax), rng.uniform(ymin, ymax)
        if buffered.contains(shapely.Point(x, y)):
            points.append((x, y))
    path = cache / "check_windows.npz"
    if path.exists():
        saved = np.load(path)
        coords, windows = saved["coords"], saved["windows"]
    else:
        coords, windows = fetch_truth(points, cache)
        np.savez(path, coords=coords, windows=windows)
    digest = pixel_hash(windows)
    if TRUTH_SHA256 and digest != TRUTH_SHA256:
        raise SystemExit(f"Check windows changed (sha256 {digest}, pinned {TRUTH_SHA256})")

    x0, y0, x1, y1 = bounds
    pixel = WORLD / 2**MAX_ZOOM / TILE
    height = np.zeros(((y1 - y0 + 1) * TILE, (x1 - x0 + 1) * TILE))
    for ty in range(y1 - y0 + 1):
        for tx in range(x1 - x0 + 1):
            height[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE] = decode_png(tiles[f"terrain/{MAX_ZOOM}/{x0 + tx}/{y0 + ty}.png"])
    to_merc = Transformer.from_crs(27700, 3857, always_xy=True)
    mx, my = to_merc.transform(coords[:, 0], coords[:, 1])
    col = (np.asarray(mx) + ORIGIN - x0 * WORLD / 2**MAX_ZOOM) / pixel - 0.5
    row = (ORIGIN - y0 * WORLD / 2**MAX_ZOOM - np.asarray(my)) / pixel - 0.5
    c0, r0 = np.floor(col).astype(int), np.floor(row).astype(int)
    fc, fr = col - c0, row - r0
    c0, r0 = np.clip(c0, 0, height.shape[1] - 2), np.clip(r0, 0, height.shape[0] - 2)
    modelled = (height[r0, c0] * (1 - fc) * (1 - fr) + height[r0, c0 + 1] * fc * (1 - fr)
                + height[r0 + 1, c0] * (1 - fc) * fr + height[r0 + 1, c0 + 1] * fc * fr)
    centre = windows[:, TRUTH_HALF, TRUTH_HALF]
    kept = np.isfinite(source[((source_transform.f - coords[:, 1]) / SOURCE_CELL).astype(int),
                              ((coords[:, 0] - source_transform.c) / SOURCE_CELL).astype(int)])  # False in the trimmed band at the survey edge
    valid = (windows != NODATA).all(axis=(1, 2)) & kept
    gy, gx = np.gradient(windows, 0.5, axis=(1, 2))
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))[:, TRUTH_HALF, TRUTH_HALF]
    error = np.abs(modelled - centre)
    result = {"points_drawn": TRUTH_POINTS, "points_with_source_data": int((windows != NODATA).all(axis=(1, 2)).sum()),
              "points_in_trimmed_survey_edge": int(((windows != NODATA).all(axis=(1, 2)) & ~kept).sum()), "windows_sha256": digest}
    for label, mask in (("open_ground", valid & (slope < OPEN_GROUND_MAX_SLOPE)), ("all_ground", valid)):
        e = error[mask]
        result[label] = {"points": int(mask.sum()), "median_m": round(float(np.median(e)), 3), "mean_m": round(float(e.mean()), 3),
                         "p90_m": round(float(np.percentile(e, 90)), 3), "p99_m": round(float(np.percentile(e, 99)), 3),
                         "max_m": round(float(e.max()), 2)}
    return result


def tree_hash(files):
    digest = hashlib.sha256()
    for relative in sorted(files):
        digest.update(f"{relative}\n{hashlib.sha256(files[relative]).hexdigest()}\n".encode())
    return digest.hexdigest()


def inward_bounds(west, south, east, north):
    """Round longitude and latitude bounds to BOUNDS_STEP, never outwards: MapLibre asks for the next tiles if a
    bound lies even slightly past the edge of the built ones."""
    steps = (math.ceil(west / BOUNDS_STEP), math.ceil(south / BOUNDS_STEP),
             math.floor(east / BOUNDS_STEP), math.floor(north / BOUNDS_STEP))
    return [round(step * BOUNDS_STEP, 5) for step in steps]


def lonlat(x, y):
    return Transformer.from_crs(3857, 4326, always_xy=True).transform(x, y)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--print-pins", action="store_true", help="read the sources and print PINS lines instead of building")
    args = parser.parse_args()
    configure_logging()

    wards, buffered, wards_merc, buffered_merc, ward_count = ward_area()
    names = sorted(needed_quarters(buffered))
    logger.info("%d wards, %d source quarters needed", ward_count, len(names))
    if args.print_pins:
        names_to_read = names
    else:
        if missing := sorted(set(names) - set(PINS)):
            raise SystemExit(f"No pin for {missing}")
        names_to_read = sorted(PINS)
    with ThreadPoolExecutor(6) as pool:
        got = list(pool.map(lambda n: fetch_quarter(n, args.cache, args.print_pins), names_to_read))
    if args.print_pins:
        for name, etag, size, digest, _ in got:
            print(f'    "{name}": ("{etag}", {size}, "{digest}"),')
        return
    source, source_transform, present = mosaic({name: array for name, _, _, _, array in got})
    trimmed = trim_survey_edge(source, present)
    del present
    logger.info("source mosaic %s, %.1f%% with data after dropping %d cells at the survey edge",
                source.shape, 100 * float(np.isfinite(source).mean()), trimmed)

    out_dir = args.out
    tiles, areas, ranges = {}, {}, {}
    for zoom in range(MIN_ZOOM, MAX_ZOOM + 1):
        files, areas[zoom], ranges[zoom], _ = build_zoom(source, source_transform, zoom, buffered_merc.bounds, buffered_merc, wards_merc, out_dir)
        tiles.update(files)
        logger.info("z%d: %d tiles, %.2f MB, %s", zoom, len(files), sum(map(len, files.values())) / 1e6, areas[zoom])
    if areas[MAX_ZOOM]["filled_in_wards"]:
        raise SystemExit("A ward has terrain cells with no source data")

    accuracy = check_accuracy(out_dir, tiles, ranges[MAX_ZOOM], buffered, args.cache, source, source_transform)
    logger.info("accuracy %s", accuracy)

    x0, y0, x1, y1 = ranges[MAX_ZOOM]
    span = WORLD / 2**MAX_ZOOM
    west, south = lonlat(x0 * span - ORIGIN, ORIGIN - (y1 + 1) * span)
    east, north = lonlat((x1 + 1) * span - ORIGIN, ORIGIN - y0 * span)
    bounds = inward_bounds(west, south, east, north)
    attribution = ("Contains public sector information licensed under the Open Government Licence v3.0. "
                   "Crown copyright Scottish Government and Fugro (2021).")
    tilejson = {
        "tilejson": "3.0.0", "name": "Glasgow terrain", "scheme": "xyz",
        "description": "Bare-earth height in metres above Ordnance Datum Newlyn, Terrarium encoding, from LiDAR for Scotland Phase 5.",
        "tiles": ["/data/city3d/terrain/{z}/{x}/{y}.png"], "minzoom": MIN_ZOOM, "maxzoom": MAX_ZOOM, "bounds": bounds,
        "center": [round((west + east) / 2, 5), round((south + north) / 2, 5), 11],
        "attribution": attribution, "encoding": "terrarium", "tileSize": TILE,
        "vertical_datum": "Ordnance Datum Newlyn (OSGM15)", "height_step_m": HEIGHT_STEP,
    }
    text = json.dumps(tilejson, indent=2) + "\n"
    with atomic_text_writer(out_dir / "terrain.json") as handle:
        handle.write(text)
    tiles["terrain.json"] = text.encode()

    # Remove tiles left over from an earlier run with other zooms or bounds.
    wanted = {out_dir / relative for relative in tiles}
    for stale in (out_dir / "terrain").rglob("*.png"):
        if stale not in wanted:
            stale.unlink()
    for folder in sorted((out_dir / "terrain").rglob("*"), reverse=True):
        if folder.is_dir() and not any(folder.iterdir()):
            shutil.rmtree(folder)

    cell = span / TILE * math.cos(math.radians(55.85))  # ground metres per cell at the finest zoom
    record = {
        "id": "terrain",
        "title": "LiDAR for Scotland Phase 5, digital terrain model (0.5 m), resampled to Terrarium tiles",
        "publisher": "Scottish Government (Scottish Remote Sensing Portal). Captured by Fugro for Scottish Power Energy Networks, 2020 to 2021.",
        "licence": "Open Government Licence v3.0",
        "licence_url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        "attribution": attribution,
        "source_url": "https://www.data.gov.uk/dataset/lidar-for-scotland-phase-5-dtm",
        "source_date": "2021-09-17",
        "retrieved_on": RETRIEVED_ON,
        "inputs": [{"name": name, "url": file_url(name), "sha256": digest, "etag": PINS[name][0], "bytes": PINS[name][1],
                    "note": "sha256 of the 2 m (4x overview) float32 pixels read, not of the file"}
                   for name, _, _, digest, _ in got],
        "outputs": {"files": len(tiles), "bytes": sum(map(len, tiles.values())), "sha256": tree_hash(tiles)},
        "counts": {
            "wards": ward_count, "source_quarters": len(got), "zooms": [MIN_ZOOM, MAX_ZOOM], "tile_size": TILE,
            "tiles_per_zoom": {str(z): (r[2] - r[0] + 1) * (r[3] - r[1] + 1) for z, r in ranges.items()},
            "height_step_m": HEIGHT_STEP, "cell_size_m_at_max_zoom": round(cell, 2),
            "largest_file_bytes": max(len(v) for v in tiles.values()),
            "source_cells_dropped_at_survey_edge": trimmed, "survey_edge_trim_m": TRIM_M,
            "cells_filled_at_max_zoom": areas[MAX_ZOOM], "accuracy_vs_0_5m_source": accuracy,
        },
        "limits": [
            "Heights are bare ground in metres above Ordnance Datum Newlyn (OSGM15 geoid), so buildings, trees and bridges are not in them.",
            f"Cells are about {cell:.1f} m across at the finest zoom and heights are rounded to {HEIGHT_STEP} m, so small banks, kerbs and walls are smoothed away.",
            f"The survey does not reach the south-west and south edges of the 1.5 km buffer (about {areas[MAX_ZOOM]['filled_in_buffer'] * cell**2 / 1e6:.1f} square km). Those cells, and the tile area beyond the buffer, are a smooth extension of the nearest surveyed ground and are not measured. Every ward has measured terrain.",
            f"The source has interpolation errors (heights down to -278 m) within 100 m of the edge of the survey, so the outer {TRIM_M:.0f} m of surveyed ground there is dropped and filled like the unsurveyed cells.",
            "The LiDAR was flown in 2020 and 2021, so later earthworks are not shown.",
        ],
    }
    with atomic_text_writer(out_dir / "sources/terrain.json") as handle:
        handle.write(json.dumps(record, indent=2) + "\n")
    logger.info("wrote %d files, %.2f MB", len(tiles), record["outputs"]["bytes"] / 1e6)


if __name__ == "__main__":
    main()
