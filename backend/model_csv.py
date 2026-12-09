"""Read the model CSVs without inferring types for identifiers or text fields."""

import csv
import math
import re
from pathlib import Path

NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
INTEGER = re.compile(r"[+-]?[0-9]+")


def read_model_csv(path: Path) -> tuple[set[str], list[dict[str, str | None]]]:
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle, strict=True)
        header = reader.fieldnames or []
        columns = set(header)
        if not columns or "" in columns or len(header) != len(columns):
            raise ValueError("missing, empty, or duplicate CSV header")
        rows = []
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"unexpected number of fields at CSV line {reader.line_num}")
            rows.append({key: value if value != "" else None for key, value in row.items()})
    return columns, rows


def finite_csv_number(value: str | None) -> int | float | None:
    cell = value.strip() if value is not None else ""
    if not NUMBER.fullmatch(cell):
        return None
    number = float(cell)
    if not math.isfinite(number):
        return None
    if not INTEGER.fullmatch(cell):
        return number
    # Leading zeroes do not contribute to the value or count toward Python's integer digit limit.
    digits = cell.lstrip("+-").lstrip("0") or "0"
    return -int(digits) if cell.startswith("-") else int(digits)
