"""Pinned inputs for the published SIMD DataZone score."""

from hashlib import sha256
from pathlib import Path

SIMD_SHA256 = {
    "simd2020.csv": "686bc9aa38b61891f701e10d8a3970397c7be7f3819798dc43584ae42cb3a391",
    "simd2020_indicators.xlsx": "a90b4078e1af13cf48d540f324defaa01effb9043af3ed2cb3d2f11eefc3e365",
}


def verify_simd_input(path: Path, filename: str) -> None:
    expected = SIMD_SHA256[filename]
    actual = sha256(path.read_bytes()).hexdigest()
    if actual != expected:
        raise ValueError(f"{filename}: SHA-256 mismatch (expected {expected}, got {actual})")
