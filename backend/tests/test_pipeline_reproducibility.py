"""Pipeline outputs are byte-stable across operating systems; downloads and coverage are checked (#96)."""

import ast
import hashlib
import io
import logging
import shutil
import subprocess
import sys
import types
import zipfile
from pathlib import Path
from unittest.mock import Mock

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data-pipeline"))

import data_contract as dc  # noqa: E402
import download_datasets  # noqa: E402
import pipeline_io  # noqa: E402
import run_model  # noqa: E402
import ward_forecasts  # noqa: E402
from test_zone_pipeline import FakeResponse  # noqa: E402

COMMITTED_CSVS = [dc.ZONES_CSV, dc.WARD_FORECASTS_CSV]
URL = download_datasets.SIMD_DECILES_URL


# --- line endings and encoding -------------------------------------------------

def test_gitattributes_pins_text_outputs_to_lf():
    rules = {line.strip() for line in (ROOT / ".gitattributes").read_text(encoding="utf-8").splitlines()}
    assert {"*.csv text eol=lf", "*.json text eol=lf", "*.geojson text eol=lf"} <= rules


@pytest.mark.skipif(shutil.which("git") is None, reason="git not available")
@pytest.mark.parametrize("path", COMMITTED_CSVS + [dc.MANIFEST_JSON, dc.WARDS_FILE])
def test_git_reports_lf_for_pinned_files(path):
    result = subprocess.run(
        ["git", "check-attr", "eol", "--", path.relative_to(ROOT).as_posix()],
        cwd=ROOT, capture_output=True, text=True, check=True,
    )
    assert result.stdout.strip().endswith("eol: lf")


@pytest.mark.parametrize("path", COMMITTED_CSVS + [dc.MANIFEST_JSON])
def test_committed_outputs_contain_no_carriage_returns(path):
    assert b"\r" not in path.read_bytes()


def test_write_csv_is_utf8_lf_and_atomic(tmp_path):
    target = tmp_path / "out" / "frame.csv"
    pipeline_io.write_csv(pd.DataFrame({"name": ["Glasgow café"], "n": [1]}), target)
    assert target.read_bytes() == "name,n\nGlasgow café,1\n".encode("utf-8")
    assert [p.name for p in target.parent.iterdir()] == ["frame.csv"]


def test_failed_write_keeps_the_previous_output(tmp_path):
    target = tmp_path / "frame.csv"
    target.write_bytes(b"previous\n")
    with pytest.raises(RuntimeError):
        with pipeline_io.atomic_text_writer(target) as handle:
            handle.write("half-written")
            raise RuntimeError("interrupted")
    assert target.read_bytes() == b"previous\n"
    assert [p.name for p in tmp_path.iterdir()] == ["frame.csv"]


def test_ward_forecast_cli_reproduces_committed_bytes(tmp_path, monkeypatch):
    monkeypatch.setattr(ward_forecasts, "HERE", tmp_path)
    ward_forecasts.main(["-v"])
    assert (tmp_path / "output" / "glasgow_ward_forecasts.csv").read_bytes() == dc.WARD_FORECASTS_CSV.read_bytes()


# --- undefined trend ------------------------------------------------------------

def test_trend_is_undefined_not_zero_when_the_latest_count_is_zero():
    assert ward_forecasts.forecast_ward([5, 3, 0])["trendpct"] is None
    assert ward_forecasts.forecast_ward([4])["trendpct"] is None
    assert ward_forecasts.forecast_ward([10, 20, 30])["trendpct"] == pytest.approx(33.3)
    # A genuinely flat series is 0.0, which is different from undefined.
    assert ward_forecasts.forecast_ward([10, 10, 10])["trendpct"] == 0.0


def test_undefined_trend_is_a_blank_csv_cell(tmp_path):
    history = pd.DataFrame({
        "GeographyCode": ["WARD"] * 3, "GeographyName": ["Fixture"] * 3,
        "DateCode": ["2019/2020", "2020/2021", "2021/2022"],
        "Type Of Fire": ["Dwelling Fire"] * 3, "Accident Status": ["All"] * 3,
        "Measurement": ["Count"] * 3, "Value": [5, 3, 0],
    })
    wards = ward_forecasts.project_wards(history, {"WARD"})
    pipeline_io.write_csv(wards, tmp_path / "wards.csv")
    loaded = pd.read_csv(tmp_path / "wards.csv", keep_default_na=False, na_values=[""])
    assert pd.isna(loaded.loc[0, "trend_pct"])  # the API serialises this as null


@pytest.fixture
def data_copy(tmp_path):
    for src in (dc.WARD_FORECASTS_CSV, dc.ZONES_CSV, dc.MANIFEST_JSON):
        shutil.copy(src, tmp_path / src.name)
    return tmp_path


def test_contract_rejects_a_zero_trend_over_a_zero_count(data_copy):
    path = data_copy / "glasgow_ward_forecasts.csv"
    frame = pd.read_csv(path)
    frame.loc[0, "history_annual"] = "[3.0, 2.0, 0.0]"
    pipeline_io.write_csv(frame, path)
    assert any("trend_pct must be blank" in p for p in dc.check_ward_forecasts(path))

    frame.loc[0, "trend_pct"] = None
    pipeline_io.write_csv(frame, path)
    assert not any("trend_pct" in p for p in dc.check_ward_forecasts(path))


def test_contract_rejects_a_blank_trend_over_a_positive_count(data_copy):
    path = data_copy / "glasgow_ward_forecasts.csv"
    frame = pd.read_csv(path)
    frame.loc[0, "trend_pct"] = None
    pipeline_io.write_csv(frame, path)
    assert any("trend_pct must be blank" in p for p in dc.check_ward_forecasts(path))


def test_api_serialises_an_undefined_trend_as_null(data_copy):
    import main

    path = data_copy / "glasgow_ward_forecasts.csv"
    frame = pd.read_csv(path)
    frame.loc[0, "trend_pct"] = None
    pipeline_io.write_csv(frame, path)
    rows = main._load_ward_forecast_rows(path)
    assert rows[frame.loc[0, "ward_id"]]["trend_pct"] is None


# --- coverage assertions --------------------------------------------------------

def fixture_inputs(n_zones=4):
    ids = [f"Z{i}" for i in range(n_zones)]
    deciles = pd.DataFrame({
        "CA": [run_model.GLASGOW_CA] * n_zones, "DataZone": ids,
        "IntZone": ["area"] * n_zones, "SIMD2020V2CountryDecile": [3] * n_zones,
    })
    indicators = pd.DataFrame({
        "Council_area": ["Glasgow City"] * n_zones, "Data_Zone": ids,
        "Total_population": [500] * n_zones, "overcrowded_rate": [0.1 * (i + 1) for i in range(n_zones)],
        "nocentralheat_rate": [0.05 * (i + 1) for i in range(n_zones)],
        "crime_rate": [10 * (i + 1) for i in range(n_zones)], "CIF": [100 + i for i in range(n_zones)],
    })
    return deciles, indicators


def test_zone_constants_match_the_data_contract():
    assert run_model.EXPECTED_ZONE_ROWS == dc.EXPECTED_ZONE_ROWS == 746
    assert run_model.MIN_SCORE_COMPONENTS == dc.MIN_SCORE_COMPONENTS
    assert dc.MAX_SCORE_COMPONENTS == len(run_model.RISK_WEIGHTS)


def test_missing_indicator_row_is_a_coverage_error_not_silent_nan():
    deciles, indicators = fixture_inputs()
    with pytest.raises(run_model.CoverageError, match="no row in the SIMD indicators"):
        run_model.build_zones(deciles, indicators.iloc[:-1])


def test_validate_zones_checks_row_count():
    deciles, indicators = fixture_inputs()
    zones = run_model.build_zones(deciles, indicators)
    run_model.validate_zones(zones, expected_rows=4)
    with pytest.raises(run_model.CoverageError, match="expected 746 DataZones, found 4"):
        run_model.validate_zones(zones)


def test_validate_zones_rejects_a_zone_scored_from_one_component():
    deciles, indicators = fixture_inputs()
    # Blank every indicator but the always-present deprivation decile for one zone.
    indicators.loc[0, ["overcrowded_rate", "nocentralheat_rate", "crime_rate", "CIF"]] = float("nan")
    zones = run_model.build_zones(deciles, indicators)
    assert zones.loc[0, "n_score_components"] == 1
    assert zones.loc[0, "data_quality"] == "insufficient"
    with pytest.raises(run_model.CoverageError, match="fewer than 3 components"):
        run_model.validate_zones(zones, expected_rows=4)


def test_validate_zones_rejects_unexpected_blanks():
    deciles, indicators = fixture_inputs()
    zones = run_model.build_zones(deciles, indicators)
    zones.loc[1, "population"] = float("nan")
    with pytest.raises(run_model.CoverageError, match="blank population"):
        run_model.validate_zones(zones, expected_rows=4)


def test_committed_zones_pass_the_pipeline_coverage_check():
    run_model.validate_zones(pd.read_csv(dc.ZONES_CSV))


def write_zone_csv(path, **overrides):
    frame = pd.read_csv(dc.ZONES_CSV)
    for column, value in overrides.items():
        frame.loc[0, column] = value
    pipeline_io.write_csv(frame, path)


def test_contract_requires_the_expected_zone_count(tmp_path):
    path = tmp_path / "zones.csv"
    pipeline_io.write_csv(pd.read_csv(dc.ZONES_CSV).iloc[:-1], path)
    assert any("must cover 746 DataZones, found 745" in p for p in dc.check_zones(path))


def test_contract_rejects_insufficient_zones(tmp_path):
    path = tmp_path / "zones.csv"
    write_zone_csv(path, n_score_components=1, data_quality="insufficient")
    problems = dc.check_zones(path)
    assert any("n_score_components" in p for p in problems)
    assert any("data_quality" in p for p in problems)


def test_contract_accepts_the_minimum_component_count(tmp_path):
    path = tmp_path / "zones.csv"
    write_zone_csv(path, n_score_components=3, data_quality="limited")
    assert dc.check_zones(path) == []


# --- run_model.main -------------------------------------------------------------

def test_missing_raw_inputs_point_to_the_downloader(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(run_model, "RAW", tmp_path / "raw")
    monkeypatch.setattr(run_model, "OUTPUT", tmp_path / "output")
    with pytest.raises(SystemExit) as exit_info:
        run_model.main([])
    assert exit_info.value.code == 1
    assert "python data-pipeline/download_datasets.py" in capsys.readouterr().err
    assert not (tmp_path / "output").exists()


def stub_inputs(monkeypatch, tmp_path):
    raw = tmp_path / "raw"
    raw.mkdir()
    monkeypatch.setattr(run_model, "RAW", raw)
    monkeypatch.setattr(run_model, "OUTPUT", tmp_path / "output")
    monkeypatch.setattr(run_model, "verify_simd_input", lambda path, filename: None)
    deciles, indicators = fixture_inputs()
    deciles.to_csv(raw / "simd2020.csv", index=False)
    monkeypatch.setattr(run_model.pd, "read_excel", lambda *args, **kwargs: indicators)


def test_failed_coverage_check_writes_nothing(tmp_path, monkeypatch, capsys):
    stub_inputs(monkeypatch, tmp_path)
    with pytest.raises(SystemExit) as exit_info:
        run_model.main(["--zones-only"])  # four fixture zones are not the 746 the score promises
    assert exit_info.value.code == 1
    assert "expected 746 DataZones" in capsys.readouterr().err
    assert not (tmp_path / "output").exists()


def test_run_model_writes_lf_utf8_and_logs_progress(tmp_path, monkeypatch, caplog):
    stub_inputs(monkeypatch, tmp_path)
    monkeypatch.setattr(run_model, "validate_zones", lambda zones: None)
    with caplog.at_level(logging.INFO):
        assert run_model.main(["--zones-only"]) == 0
    written = (tmp_path / "output" / "glasgowzones.csv").read_bytes()
    assert written.startswith(b"zoneid,") and b"\r" not in written
    assert "Saved 4 DataZones" in caplog.text


# --- downloads ------------------------------------------------------------------

def make_zip(members):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data)
    return buffer.getvalue()


def test_fetch_capped_rejects_declared_and_streamed_oversize(monkeypatch):
    monkeypatch.setattr(download_datasets.requests, "get", Mock(
        return_value=FakeResponse(b"x" * 10, headers={"Content-Length": "10"})))
    with pytest.raises(download_datasets.DownloadError, match="limit"):
        download_datasets.fetch_capped(URL, max_bytes=5, timeout=1)
    # No Content-Length: the stream itself is cut off.
    monkeypatch.setattr(download_datasets.requests, "get", Mock(return_value=FakeResponse(b"x" * 10)))
    with pytest.raises(download_datasets.DownloadError, match="limit"):
        download_datasets.fetch_capped(URL, max_bytes=5, timeout=1)
    assert download_datasets.fetch_capped(URL, max_bytes=10, timeout=1) == b"x" * 10


def test_oversize_download_is_refused_without_touching_the_destination(tmp_path, monkeypatch):
    dest = tmp_path / "file.csv"
    monkeypatch.setattr(download_datasets.requests, "get", Mock(return_value=FakeResponse(b"x" * 10)))
    assert not download_datasets.download(URL, dest, "fixture", max_bytes=5)
    assert list(tmp_path.iterdir()) == []


def test_os_errors_are_reported_as_failed_downloads(tmp_path, monkeypatch):
    monkeypatch.setattr(download_datasets.requests, "get", Mock(side_effect=ConnectionResetError("reset")))
    assert not download_datasets.download(URL, tmp_path / "a.csv", "fixture")
    monkeypatch.setattr(download_datasets.requests, "get", Mock(return_value=FakeResponse(b"data")))
    monkeypatch.setattr(download_datasets.os, "replace", Mock(side_effect=PermissionError("locked")))
    assert not download_datasets.download(URL, tmp_path / "a.csv", "fixture")
    assert list(tmp_path.iterdir()) == []


def test_zip_declared_expansion_and_member_count_are_capped(monkeypatch):
    archive = zipfile.ZipFile(io.BytesIO(make_zip({"a.shp": b"x" * 100, "a.dbf": b"y" * 100})))
    monkeypatch.setattr(download_datasets, "MAX_UNCOMPRESSED_BYTES", 150)
    with pytest.raises(download_datasets.DownloadError, match="expands to"):
        download_datasets.check_zip_limits(archive)
    monkeypatch.setattr(download_datasets, "MAX_UNCOMPRESSED_BYTES", 10_000)
    monkeypatch.setattr(download_datasets, "MAX_ZIP_MEMBERS", 1)
    with pytest.raises(download_datasets.DownloadError, match="members"):
        download_datasets.check_zip_limits(archive)


def test_extraction_needs_exactly_one_shapefile(tmp_path):
    only = download_datasets.extract_single_shapefile(
        make_zip({"dir/zones.shp": b"s", "dir/zones.dbf": b"d"}), tmp_path / "a")
    assert only.name == "zones.shp"
    for members in ({"zones.dbf": b"d"}, {"a.shp": b"1", "b.shp": b"2"}):
        with pytest.raises(FileNotFoundError, match="exactly one"):
            download_datasets.extract_single_shapefile(make_zip(members), tmp_path / "b")


def forge_file_sizes(data: bytes, size: int) -> bytes:
    """Rewrite every declared uncompressed size, in both header copies, to `size`."""
    forged = bytearray(data)
    for signature, offset in ((b"PK\x03\x04", 22), (b"PK\x01\x02", 24)):
        start = forged.find(signature)
        while start != -1:
            forged[start + offset:start + offset + 4] = size.to_bytes(4, "little")
            start = forged.find(signature, start + 4)
    return bytes(forged)


def bomb_zip(size: int) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("zones.shp", b"\0" * size)
    return buffer.getvalue()


def test_forged_file_size_zip_bomb_is_refused_without_writing_past_the_limit(tmp_path, monkeypatch):
    monkeypatch.setattr(download_datasets, "MAX_UNCOMPRESSED_BYTES", 4096)
    forged = forge_file_sizes(bomb_zip(1 << 20), 10)
    # The headers now claim 10 bytes, so the declared-size check is fooled.
    download_datasets.check_zip_limits(zipfile.ZipFile(io.BytesIO(forged)))
    with pytest.raises((download_datasets.DownloadError, zipfile.BadZipFile)):
        download_datasets.extract_single_shapefile(forged, tmp_path)
    assert sum(path.stat().st_size for path in tmp_path.rglob("*") if path.is_file()) <= 4096


def test_extraction_limit_counts_streamed_bytes_not_declared_sizes(tmp_path, monkeypatch):
    # Stand in for headers that lie: the declared-size check passes whatever
    # the archive holds, so only the streamed count can stop it.
    monkeypatch.setattr(download_datasets, "check_zip_limits", lambda archive: None)
    monkeypatch.setattr(download_datasets, "MAX_UNCOMPRESSED_BYTES", 150)
    with pytest.raises(download_datasets.DownloadError, match="expanded past"):
        download_datasets.extract_single_shapefile(make_zip({"a.shp": b"x" * 100, "a.dbf": b"y" * 100}), tmp_path)
    assert sum(path.stat().st_size for path in tmp_path.rglob("*") if path.is_file()) <= 150


@pytest.mark.parametrize("name", [
    "../evil.shp", "a/../../evil.shp", "/abs/evil.shp", "..\\evil.shp", "\\abs\\evil.shp",
    "C:/evil.shp", "C:evil.shp", "zones.shp:stream",
])
def test_extraction_refuses_paths_that_leave_the_work_directory(tmp_path, name):
    workdir = tmp_path / "work"
    workdir.mkdir()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(zipfile.ZipInfo(name), b"payload")
    with pytest.raises(download_datasets.DownloadError, match="unsafe path"):
        download_datasets.extract_single_shapefile(buffer.getvalue(), workdir)
    assert sorted(p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*")) == ["work"]


def redirect(location, status=302):
    return FakeResponse(b"", headers={"Location": location}, status_code=status)


@pytest.mark.parametrize("location", [
    "http://www.opendata.nhs.scot/simd.csv",
    "https://attacker.example/simd.csv",
    "https://www.opendata.nhs.scot.attacker.example/simd.csv",
    "//attacker.example/simd.csv",
    "ftp://www.opendata.nhs.scot/simd.csv",
])
def test_redirect_to_plain_http_or_another_host_is_refused(monkeypatch, location):
    get = Mock(side_effect=[redirect(location), FakeResponse(b"payload")])
    monkeypatch.setattr(download_datasets.requests, "get", get)
    with pytest.raises(download_datasets.DownloadError, match="not an allowed HTTPS host"):
        download_datasets.fetch_capped(URL, max_bytes=100, timeout=1)
    assert get.call_count == 1
    assert get.call_args.kwargs["allow_redirects"] is False


def test_redirects_within_allowed_https_hosts_are_followed_and_bounded(monkeypatch):
    get = Mock(side_effect=[redirect("/moved/simd.csv", 301), FakeResponse(b"payload")])
    monkeypatch.setattr(download_datasets.requests, "get", get)
    assert download_datasets.fetch_capped(URL, max_bytes=100, timeout=1) == b"payload"
    assert get.call_args.args[0] == "https://www.opendata.nhs.scot/moved/simd.csv"

    monkeypatch.setattr(download_datasets.requests, "get", Mock(side_effect=lambda *a, **k: redirect(URL)))
    with pytest.raises(download_datasets.DownloadError, match="redirects"):
        download_datasets.fetch_capped(URL, max_bytes=100, timeout=1)


def test_initial_url_must_be_https_on_an_allowed_host(monkeypatch):
    get = Mock(return_value=FakeResponse(b"payload"))
    monkeypatch.setattr(download_datasets.requests, "get", get)
    for url in ("http://www.opendata.nhs.scot/simd.csv", "https://attacker.example/simd.csv"):
        with pytest.raises(download_datasets.DownloadError, match="not an allowed HTTPS host"):
            download_datasets.fetch_capped(url, max_bytes=100, timeout=1)
    get.assert_not_called()


class FakeFrame:
    def __init__(self, fail=False):
        self.fail = fail

    def to_crs(self, crs):
        return self

    def __len__(self):
        return 3

    def to_file(self, path, driver):
        Path(path).write_text("{}", encoding="utf-8")
        if self.fail:
            raise OSError("disk full")


@pytest.fixture
def raw_dir(tmp_path, monkeypatch):
    raw = tmp_path / "raw"
    raw.mkdir()
    monkeypatch.setattr(download_datasets, "RAW", raw)
    return raw


def install_fake_geopandas(monkeypatch, frame):
    seen = []
    module = types.ModuleType("geopandas")
    module.read_file = lambda path: seen.append(Path(path)) or frame
    monkeypatch.setitem(sys.modules, "geopandas", module)
    return seen


def test_boundaries_are_extracted_in_a_fresh_directory_and_published_atomically(raw_dir, monkeypatch):
    # A directory left behind by a killed run, with a stale shapefile in it.
    stale = raw_dir / "_dz_tmp"
    stale.mkdir()
    (stale / "stale.shp").write_bytes(b"stale")
    seen = install_fake_geopandas(monkeypatch, FakeFrame())
    monkeypatch.setattr(download_datasets.requests, "get", Mock(
        return_value=FakeResponse(make_zip({"fresh.shp": b"new"}), chunk_size=64)))

    download_datasets.download_boundaries()

    assert [path.name for path in seen] == ["fresh.shp"]
    assert (raw_dir / "scotland_datazones.geojson").read_text(encoding="utf-8") == "{}"
    assert sorted(p.name for p in raw_dir.iterdir()) == ["_dz_tmp", "scotland_datazones.geojson"]


def test_failed_boundary_conversion_leaves_no_partial_geojson_or_temp_dirs(raw_dir, monkeypatch):
    install_fake_geopandas(monkeypatch, FakeFrame(fail=True))
    monkeypatch.setattr(download_datasets.requests, "get", Mock(
        return_value=FakeResponse(make_zip({"fresh.shp": b"new"}), chunk_size=64)))
    download_datasets.download_boundaries()
    assert list(raw_dir.iterdir()) == []


def test_oversize_boundary_archive_is_refused(raw_dir, monkeypatch):
    install_fake_geopandas(monkeypatch, FakeFrame())
    monkeypatch.setattr(download_datasets, "MAX_ZIP_BYTES", 10)
    monkeypatch.setattr(download_datasets.requests, "get", Mock(
        return_value=FakeResponse(make_zip({"fresh.shp": b"new"}))))
    download_datasets.download_boundaries()
    assert list(raw_dir.iterdir()) == []


def test_boundary_archive_must_match_the_pin_when_one_is_set(raw_dir, monkeypatch):
    archive = make_zip({"fresh.shp": b"new"})
    seen = install_fake_geopandas(monkeypatch, FakeFrame())
    monkeypatch.setattr(download_datasets.requests, "get", Mock(
        side_effect=lambda *a, **k: FakeResponse(archive, chunk_size=64)))

    monkeypatch.setenv("DATAZONE_BOUNDARIES_SHA256", "0" * 64)
    download_datasets.download_boundaries()
    assert seen == [] and list(raw_dir.iterdir()) == []

    monkeypatch.setenv("DATAZONE_BOUNDARIES_SHA256", "not-a-digest")
    download_datasets.download_boundaries()
    assert seen == [] and list(raw_dir.iterdir()) == []

    monkeypatch.delenv("DATAZONE_BOUNDARIES_SHA256")
    monkeypatch.setattr(download_datasets, "DATAZONE_BOUNDARIES_SHA256", "f" * 64)
    download_datasets.download_boundaries()
    assert seen == [] and list(raw_dir.iterdir()) == []

    monkeypatch.setenv("DATAZONE_BOUNDARIES_SHA256", hashlib.sha256(archive).hexdigest().upper())
    download_datasets.download_boundaries()
    assert [path.name for path in seen] == ["fresh.shp"]
    assert [p.name for p in raw_dir.iterdir()] == ["scotland_datazones.geojson"]


def test_unpinned_boundary_archive_logs_its_digest_for_recording(raw_dir, monkeypatch, caplog):
    archive = make_zip({"fresh.shp": b"new"})
    install_fake_geopandas(monkeypatch, FakeFrame())
    monkeypatch.delenv("DATAZONE_BOUNDARIES_SHA256", raising=False)
    monkeypatch.setattr(download_datasets.requests, "get", Mock(return_value=FakeResponse(archive, chunk_size=64)))
    with caplog.at_level(logging.WARNING):
        download_datasets.download_boundaries()
    assert hashlib.sha256(archive).hexdigest() in caplog.text


# --- logging --------------------------------------------------------------------

def test_verbose_flag_switches_to_debug():
    pipeline_io.configure_logging(False)
    assert logging.getLogger().level == logging.INFO
    pipeline_io.configure_logging(True)
    assert logging.getLogger().level == logging.DEBUG
    pipeline_io.configure_logging(False)


@pytest.mark.parametrize("script", ["run_model", "ward_forecasts", "download_datasets", "build_ward_lookup"])
def test_pipeline_scripts_log_instead_of_printing(script):
    tree = ast.parse((ROOT / "data-pipeline" / f"{script}.py").read_text(encoding="utf-8"))
    prints = [n for n in ast.walk(tree) if isinstance(n, ast.Call) and getattr(n.func, "id", None) == "print"]
    assert prints == []
