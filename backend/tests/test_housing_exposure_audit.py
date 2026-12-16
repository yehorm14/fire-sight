"""Check housing release eligibility and the matched Poisson exposure calculation."""

import ast
from datetime import date
from pathlib import Path
import sys

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data-pipeline"))
from audit_housing_exposure import DZ2022_RELEASE, LEGACY_RELEASE, eligible_origins, profiled_poisson


def test_no_modern_stock_release_was_available_at_any_matched_origin():
    assert eligible_origins(LEGACY_RELEASE) == {2024: [1]}
    assert eligible_origins(DZ2022_RELEASE) == {}
    assert eligible_origins(date(2025, 3, 31)) == {2024: [1]}
    assert eligible_origins(date(2025, 4, 1)) == {}


def test_exposure_scales_per_ward_expected_counts_after_an_omitted_training_year():
    years = [2019, 2021, 2022]
    stocks = np.array([[100, 200, 300], [400, 400, 500]])
    counts = stocks * np.array([[0.1], [0.2]])
    predicts = profiled_poisson(counts, years, 2023, stocks, [400, 600])
    np.testing.assert_allclose(predicts, [40, 120])


def test_exposure_must_be_complete_and_positive():
    with pytest.raises(ValueError, match="complete positive stock"):
        profiled_poisson([[1, 2]], [2019, 2020], 2021, [[20, 30]], [0])


def test_time_invariant_housing_feature_is_aliased_with_ward_intercepts():
    with pytest.raises(ValueError, match="within-ward"):
        profiled_poisson([[1, 2], [3, 4]], [2019, 2020], 2021,
                         feature=[[0.1, 0.1], [0.4, 0.4]], target_feature=[0.1, 0.4])


def test_workbook_sheets_are_read_only_while_the_workbook_is_open():
    """#127: every sheets(book) call sits inside the `with closing(...) as book` that opened it."""
    source = Path(__file__).resolve().parents[2] / "data-pipeline" / "audit_housing_exposure.py"
    audit = next(node for node in ast.parse(source.read_text(encoding="utf-8")).body
                 if isinstance(node, ast.FunctionDef) and node.name == "audit")
    opened, inside = set(), set()
    for block in ast.walk(audit):
        if not isinstance(block, ast.With):
            continue
        for item in block.items:
            call = item.context_expr
            if (isinstance(call, ast.Call) and getattr(call.func, "id", None) == "closing"
                    and isinstance(item.optional_vars, ast.Name)):
                name = item.optional_vars.id
                opened.add(name)
                inside |= {id(node) for stmt in block.body for node in ast.walk(stmt)
                           if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "sheets"
                           and node.args and getattr(node.args[0], "id", None) == name}
    calls = [node for node in ast.walk(audit)
             if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "sheets"
             and node.args and getattr(node.args[0], "id", None) in opened]
    assert calls, "expected sheets() calls on workbooks opened with closing()"
    closed = [f"line {node.lineno}: sheets({node.args[0].id})" for node in calls if id(node) not in inside]
    assert closed == []
