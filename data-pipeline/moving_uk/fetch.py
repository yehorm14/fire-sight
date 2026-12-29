"""Fetch the main roads of the UK, with the lights and bus stops on them, for build.py (docs/MOVING_UK.md).

    PINS='-p 3.13 --no-project --with-requirements data-pipeline/city3d/moving-requirements.txt'
    uv run $PINS data-pipeline/moving_uk/fetch.py [--cache DIR]

Overture Maps takes its releases down after a while, so the rows are kept in the cache, in the order of their id, and
the build pins their SHA-256. Takes about two minutes.
"""

import argparse
import logging
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset
import pyarrow.fs
import pyarrow.parquet as pq

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "city3d")]
from moving_streets import COLUMNS, RELEASE, SEGMENTS_URL  # noqa: E402
from pipeline_io import configure_logging  # noqa: E402

logger = logging.getLogger("moving_uk.fetch")

CACHE = Path.home() / "Library/Caches/firesight-3d-src/moving-uk"
BOX = (-8.7, 49.8, 1.9, 60.95)
SEGMENTS = ("segments.parquet", "22da5a87703809ef67c7cc222a1dbbc12df4c63d79ae85572f016a3e0a7abf37", SEGMENTS_URL)
SIGNS = ("infrastructure.parquet", "33f7c149ace048e5564566c9ca3459660f2ca64ef2559f2f4833e6839a5fb4b2", f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=base/type=infrastructure/")
WANTED = {
    "segments.parquet": (COLUMNS, ["motorway", "trunk", "primary", "secondary", "tertiary"]),
    "infrastructure.parquet": (["id", "class", "source_tags", "geometry"], ["bus_stop", "traffic_signals", "crossing"]),
}
AT_ONCE = 6


def fetch(name, url, path):
    columns, classes = WANTED[name]
    west, south, east, north = BOX
    here = (pc.field("bbox", "xmin") < east) & (pc.field("bbox", "xmax") > west) & (pc.field("bbox", "ymin") < north) & (pc.field("bbox", "ymax") > south)
    source = pyarrow.dataset.dataset(url.removeprefix("s3://"), filesystem=pyarrow.fs.S3FileSystem(anonymous=True, region="us-west-2"), format="parquet")
    parts = [part for file in source.get_fragments(filter=here) for part in file.split_by_row_group(here)]
    wanted = here & pc.field("class").isin(classes)
    with ThreadPoolExecutor(AT_ONCE) as pool:
        tables = [table for table in pool.map(lambda part: part.to_table(columns=columns, filter=wanted), parts) if table.num_rows]
    table = pa.concat_tables(tables).sort_by("id")
    path.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, path, compression="zstd")
    logger.info("%s: %d rows, %.0f MB", name, table.num_rows, path.stat().st_size / 1e6)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=CACHE, help="where to keep the inputs (default: %(default)s)")
    args = parser.parse_args()
    configure_logging()
    for name, _, url in (SEGMENTS, SIGNS):
        fetch(name, url, args.cache / name)


if __name__ == "__main__":
    main()
