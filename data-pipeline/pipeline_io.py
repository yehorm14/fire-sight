"""Shared output and logging helpers for the data-pipeline scripts.

Committed outputs are pinned by SHA-256 in data-pipeline/output/manifest.json,
so every writer must produce the same bytes on every operating system: UTF-8
and LF line endings, written atomically so an interrupted run cannot leave a
truncated file behind.
"""

import logging
import os
import tempfile
from contextlib import contextmanager
from pathlib import Path

ENCODING = "utf-8"
LINE_TERMINATOR = "\n"


def add_verbose_argument(parser) -> None:
    parser.add_argument("-v", "--verbose", action="store_true", help="log debug detail as well as progress")


def configure_logging(verbose: bool = False) -> None:
    """INFO by default, DEBUG with --verbose. Messages go to stderr."""
    logging.basicConfig(format="%(levelname)s %(message)s")
    logging.getLogger().setLevel(logging.DEBUG if verbose else logging.INFO)


@contextmanager
def atomic_text_writer(path: Path):
    """Yield a UTF-8, LF-only text handle; replace `path` only if the block succeeds."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle_fd, staging_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    staging = Path(staging_name)
    try:
        with os.fdopen(handle_fd, "w", encoding=ENCODING, newline=LINE_TERMINATOR) as handle:
            yield handle
        os.replace(staging, path)
    except BaseException:
        staging.unlink(missing_ok=True)
        raise


def write_csv(frame, path: Path) -> None:
    """Write a DataFrame as UTF-8 CSV with LF line endings, atomically."""
    with atomic_text_writer(path) as handle:
        frame.to_csv(handle, index=False, lineterminator=LINE_TERMINATOR)
