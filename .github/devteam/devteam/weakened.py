from __future__ import annotations

import re
from typing import Iterator, List, NamedTuple

from devteam.git import Git
from devteam.paths import matching

TEST_FILES = (
    "**/test_*.py", "**/*_test.py", "**/conftest.py", "**/*_test.go", "**/*_test.rs", "**/*_test.rb", "**/*_spec.rb",
    "**/*_test.exs", "**/*_test.dart", "**/*.test.*", "**/*.spec.*",
    "**/test/**", "**/tests/**", "**/__tests__/**", "**/spec/**", "**/e2e/**", "**/*.tests/**",
)
WHOLE_LINE_COMMENT = re.compile(r"^\s*(?:#(?!\[)|//).*$", re.MULTILINE)
TEST = re.compile(
    r"^\s*(?:async\s+)?def\s+test\w*\s*\("
    r"|^\s*func\s+(?:\([^)]*\)\s*)?[Tt]est\w*\s*\("
    r"|^\s*(?:it|test|specify|scenario)(?:\.\w+)*\s*[(\"'`]"
    r"|^\s*@(?:Test|ParameterizedTest|RepeatedTest)\b"
    r"|^\s*#\[(?:\w+::)*test\b"
    r"|^\s*\[(?:Fact|Theory|Test|TestMethod|TestCase)\b",
    re.MULTILINE,
)
SKIP = re.compile(
    r"@(?:pytest\.mark\.|unittest\.)?(?:skip|skipIf|skipif|skipUnless|xfail|expectedFailure)\b"
    r"|\bpytest\.(?:skip|xfail)\s*\(|\.skipTest\s*\("
    r"|\b(?:it|test|describe|context)\.(?:skip|only|todo|fixme|fails)\b"
    r"|^\s*(?:xit|xtest|xdescribe|xcontext|fit|fdescribe)\s*\("
    r"|^\s*(?:skip|pending)\s*(?:$|[\"'(])"
    r"|\bt\.Skip\w*\s*\(|@(?:Disabled|Ignore)\b|#\[ignore\b|\[Ignore\b|\bSkip\s*=|\bXCTSkip\w*",
    re.MULTILINE,
)
CHECK = re.compile(
    r"^\s*(?:assert|refute)\b"
    r"|(?i:\bassert\w*\s*[(!]|\bassert\.\w|\bXCTAssert\w*|\bexpect\w*\s*\(|\bexpect\.\w)"
    r"|\.should\b|\bis_expected\b|\bverify\w*\s*\("
    r"|\bt\.(?:Error|Fatal|Fail)\w*\s*\(|\brequire\.\w+\s*\(|\b(?:REQUIRE|CHECK)(?:_\w+)?\s*\(",
    re.MULTILINE,
)


class Counts(NamedTuple):
    tests: int
    checks: int
    skips: int


NOTHING = Counts(0, 0, 0)


class Change(NamedTuple):
    old: str
    new: str
    before: Counts
    after: Counts


def reasons(git: Git, base: str, candidate: str) -> List[str]:
    """How the test files this branch changes check less than they did where it left the base branch."""
    start = git.run("merge-base", base, candidate)
    changes = [change for change in _changes(git, start, candidate) if change.before != change.after]
    fewer_tests = _fell(changes, "tests")
    fewer_checks = _fell(changes, "checks")
    found = []
    if fewer_tests or fewer_checks:
        found += [f"takes away the test file {change.old}" for change in changes if not change.new]
    if fewer_checks:
        found += [f"{change.new} no longer checks anything" for change in changes
                  if change.new and change.before.checks and not change.after.checks]
    if fewer_tests:
        where = [change.new for change in changes if change.new and change.after.tests < change.before.tests]
        if where:
            found.append(f"has {fewer_tests} {'test' if fewer_tests == 1 else 'tests'} fewer in {', '.join(where)}")
    if _fell(changes, "skips") < 0:
        where = [change.new for change in changes if change.after.skips > change.before.skips]
        found.append(f"skips tests in {', '.join(where)}")
    return found


def _fell(changes: List[Change], what: str) -> int:
    return sum(getattr(change.before, what) - getattr(change.after, what) for change in changes)


def _changes(git: Git, start: str, candidate: str) -> Iterator[Change]:
    fields = git.run("diff", "--name-status", "-M", "-z", start, candidate).split("\0")
    while len(fields) > 1:
        status = fields.pop(0)[0]
        old = fields.pop(0)
        new = fields.pop(0) if status in "RC" else old
        was_test, is_test_now = status != "A" and is_test(old), status != "D" and is_test(new)
        before = count(git.run("show", f"{start}:{old}")) if was_test else NOTHING
        after = count(git.run("show", f"{candidate}:{new}")) if is_test_now else NOTHING
        yield Change(old, new if is_test_now else "", before, after)


def count(text: str) -> Counts:
    return Counts(count_tests(text), count_checks(text), count_skips(text))


def is_test(path: str) -> bool:
    return bool(matching([path], TEST_FILES)) and not path.endswith(".md")


def count_tests(text: str) -> int:
    return len(TEST.findall(_code(text)))


def count_skips(text: str) -> int:
    return len(SKIP.findall(_code(text)))


def count_checks(text: str) -> int:
    return len(CHECK.findall(_code(text)))


def _code(text: str) -> str:
    return WHOLE_LINE_COMMENT.sub("", text)
