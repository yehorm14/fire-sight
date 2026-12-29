"""Does learn.py do exactly what Learn.tla says? Compares every step both can take.

    python -m uk_risk.rules.compare GRAPH.dot     GRAPH.dot from TLC, see check.sh

The code is walked by brute force: from every state, every function is called
with every possible answer, and a refusal means that there is no such step.

STEPS_SHA256 is the hash of all steps in Learn.tla, as found by TLC with
learn-good.cfg. The unit test compares the code with it.
"""

import hashlib
import re
import sys
from pathlib import Path

from .. import learn

PERIODS = 7
STEPS_SHA256 = "00560a4544cbf6ce31cde7884a57cf5cc76eec5a7614fccf04129cd754b66e67"


def from_code():
    """Every step the real functions allow, as pairs (state, state)."""
    def seen_as(state, new):
        group = {state["file"]} - {None}
        return (state["period"], state["phase"], state["live"], state["previous"], state["rival"] or 0, state["wins"],
                tuple(sorted(state["frozen"])), *(group or {"none"}), tuple(sorted(state["approved"])),
                tuple(sorted(set(state["learned_from"]))), new)

    def moves(state, new):
        models = [m for m in (state["live"], state["rival"]) if m]
        yield lambda: learn.freeze(state, {m: "hash" for m in models}), new
        for answer in (True, False):
            yield lambda a=answer: learn.arrive(state, a), new
            yield lambda a=answer: learn.score(state, a), new
            yield lambda a=answer: learn.switch(state, a), new
        yield lambda: learn.keep(state), new
        yield lambda: learn.undo(state), new
        if state["period"] < PERIODS:
            fresh = state["rival"] is None
            yield lambda: learn.next_period(state, state["period"] + 1, new if fresh else None), new + fresh

    first = learn.start(1, 1, 2), 3
    steps, queue, known = set(), [first], {seen_as(*first)}
    while queue:
        state, new = queue.pop()
        for move, then in moves(state, new):
            try:
                result = move()
            except learn.Refused:
                continue
            steps.add((seen_as(state, new), seen_as(result, then)))
            if seen_as(result, then) not in known:
                known.add(seen_as(result, then))
                queue.append((result, then))
    return steps


def from_tlc(path: Path):
    """The same pairs from TLC's graph of the rules."""
    def read(label):
        v = dict(re.findall(r"/\\+ (\w+) = (.*?)(?=\\n|$)", label))
        group = {k: tuple(sorted(re.findall(r"[\w]+", v[k]))) for k in ("frozen", "okd", "learned")}
        numbers = {k: tuple(sorted(int(x) for x in group[k])) for k in ("frozen", "okd")}
        text = {k: re.findall(r"\w+", v[k])[0] for k in ("phase", "data")}
        return (int(v["t"]), text["phase"], int(v["live"]), int(v["prev"]), int(v["rival"]), int(v["wins"]),
                numbers["frozen"], text["data"], numbers["okd"], group["learned"], int(v["new"]))
    text = path.read_text()
    nodes = {name: read(label) for name, label in re.findall(r'^(-?\d+) \[label="(.*?)"(?:,|\])', text, re.M)}
    return {(nodes[a], nodes[b]) for a, b, name in re.findall(r'^(-?\d+) -> (-?\d+) \[label="(\w+)"', text, re.M)
            if name != "Done"}


def fingerprint(steps):
    return hashlib.sha256("\n".join(sorted(map(repr, steps))).encode()).hexdigest()


def main() -> int:
    code, rules = from_code(), from_tlc(Path(sys.argv[1]))
    print(f"steps in the rules {len(rules)}, in the code {len(code)}, only in one of them {len(code ^ rules)}")
    for pair in sorted(code ^ rules, key=repr)[:3]:
        print("only in the", "code" if pair in code else "rules", pair)
    print("SHA-256", fingerprint(rules))
    return int(code != rules or fingerprint(rules) != STEPS_SHA256)


if __name__ == "__main__":
    sys.exit(main())
