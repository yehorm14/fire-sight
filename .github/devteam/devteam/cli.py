from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import List, Optional

from devteam import (
    autopilot, checks, ci, config, credit, docs, doctor, findings, hooks, merge, models, release, reports, rules, tasks,
    verdicts,
)
from devteam.errors import Refused
from devteam.git import Git, find_root
from devteam.integration import base_tip
from devteam.store import Store

HELD = 3
PROBLEMS = 6


class Repo:
    def __init__(self):
        root = find_root(os.getcwd())
        if root is None:
            raise Refused("This is not a git repository.")
        self.root = root
        self.git = Git(root)
        self.store = Store(root)

    @property
    def config(self) -> config.Config:
        return config.load_or_default(self.root)


def main(arguments: List[str]) -> int:
    options = _parser().parse_args(arguments)
    try:
        return options.action(options) or 0
    except Refused as refusal:
        print(f"devteam: {refusal}", file=sys.stderr)
        return refusal.exit_code


def _doctor(options) -> int:
    lines = doctor.examine(Repo().root)
    for fine, text in lines:
        print(f"{'ok ' if fine else '-> '} {text}")
    return 0 if all(fine for fine, _ in lines) else PROBLEMS


def _task_new(options) -> None:
    repo = Repo()
    task = findings.follow_up(
        repo.git, repo.store, repo.config, options.title, options.criterion, options.issue, options.risk, options.why,
    ) if options.findings else tasks.create(
        repo.git, repo.store, repo.config, options.title, options.risk, options.criterion, options.kind, options.why,
        options.issue,
    )
    print(f"{task.id}: branch {task.branch} starts from the newest {repo.config.base_branch}")


def _task_list(options) -> None:
    for task in tasks.everything(Repo().store):
        print(reports.task_line(task))


def _task_show(options) -> None:
    repo = Repo()
    task = tasks.load(repo.store, options.id)
    commit, base = tasks.head(repo.git, task), base_tip(repo.git, repo.config)
    verdict = verdicts.verdict_of(repo.git, repo.store, base, commit)
    review = verdicts.review_of(repo.git, repo.store, base, commit)
    print(json.dumps({
        "task": vars(task), "commit": commit, "verdict": verdict.record or None, "verdict_given_for": verdict.commit if verdict.record else None,
        "review": review.record or None, "review_given_for": review.commit if review.record else None,
    }, indent=2))


def _task_park(options) -> None:
    repo = Repo()
    task = tasks.load(repo.store, options.id)
    task.status, task.note = "parked", options.why
    tasks.save(repo.store, task)
    print(reports.task_line(task))


def _check(options) -> int:
    repo = Repo()
    if not repo.git.is_clean():
        raise Refused("Commit first. The checks look at what is committed, because that is what gets merged.")
    base = _base(repo, options.against)
    settings = config.load(repo.root)
    results = checks.run_all(repo.root, settings, base)
    if not options.against:
        results.insert(0, checks.Result("credit", credit.problems(repo.git, settings, base, "HEAD")))
    print(checks.report(results))
    for line in docs.to_reread(repo.root, repo.git.changed_files(base, "HEAD")):
        print(f"read again: {line}")
    return 0 if checks.all_ok(results) else PROBLEMS


def _base(repo: Repo, against: str) -> str:
    if not against:
        if repo.git.has_remote():
            repo.git.ok("fetch", "--quiet", "origin")
        return base_tip(repo.git, repo.config)
    commit = repo.git.commit(against)
    if commit is None:
        raise Refused(f"There is no commit called {against}.")
    return commit


def _verdict(options) -> None:
    repo = Repo()
    path = Path(options.file).resolve()
    try:
        verdict = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise Refused(f"Could not read the verdict: {error}")
    print(verdicts.record(repo.git, repo.store, tasks.load(repo.store, options.id), verdict, path.parent))


def _review(options) -> None:
    repo = Repo()
    if options.id == "release":
        print(verdicts.record_release_review(repo.git, repo.store, repo.config, options.decision, options.notes))
        return
    task = tasks.load(repo.store, options.id)
    print(verdicts.record_review(repo.git, repo.store, task, options.decision, options.notes))


def _merge(options) -> int:
    repo = Repo()
    outcome = merge.integrate(repo.git, repo.store, tasks.load(repo.store, options.id))
    print(checks.report(outcome.results))
    if outcome.status == "held":
        print("Tested and ready, but it waits for the person. Carry on with other work.\n")
        print(reports.waiting(repo.git, repo.store))
        return HELD
    print(f"merged as {outcome.commit[:10]}")
    return 0


def _findings(options) -> None:
    repo = Repo()
    print(findings.listed(findings.waiting(repo.git, repo.store, base_tip(repo.git, repo.config))))


def _held(options) -> None:
    repo = Repo()
    print(reports.waiting(repo.git, repo.store))


def _release(options) -> None:
    repo = Repo()
    ready = release.prepare(repo.git, repo.store, repo.config)
    print(f"ready {ready.commit}\n\n{ready.body}")


def _rule_prove(options) -> None:
    repo = Repo()
    print(rules.prove(repo.git, repo.config, options.id))


def _model_list(options) -> None:
    root = Repo().root
    problems = models.problems(root)
    for name in models.names(root):
        print(f"{name}: {models.load(root, name).get('rule', '')}")
    print("\n".join(problems) if problems else "All models are up to date.")


def _model_run(options) -> None:
    print(models.run(Repo().root, options.name, options.still_true))


def _ci(options) -> None:
    repo = Repo()
    print(ci.install(repo.root, repo.config))


def _run_start(options) -> None:
    repo = Repo()
    config.load(repo.root)
    autopilot.start(
        repo.git, repo.store, options.goal, options.never_touch, os.environ.get("CLAUDE_CODE_SESSION_ID", ""),
        autopilot.usage_snapshot(), time.time(), options.pause_at or 90, options.weekly_stop_at or 95,
    )
    print("The run has started.")


def _run_resume(options) -> None:
    run = autopilot.resume(Repo().store, os.environ.get("CLAUDE_CODE_SESSION_ID", ""))
    print(f"This session now leads the run. Phase {run['phase']}: {run['goal']}")


def _run_next(options) -> None:
    store = Repo().store
    run = autopilot.current(store)
    if run is None:
        raise Refused("There is no autopilot run in this repo.")
    advice = autopilot.advice(run, autopilot.usage_snapshot(), time.time())
    print(f"{advice.word}: {advice.text}")


def _run_phase(options) -> None:
    autopilot.set_phase(Repo().store, options.phase)
    print(f"phase: {options.phase}")


def _run_note(options) -> None:
    autopilot.note(Repo().store, options.text)


def _run_stop(options) -> None:
    autopilot.request_stop(Repo().store)
    print("The run will wrap up at its next step.")


def _run_show(options) -> None:
    print(json.dumps(autopilot.current(Repo().store), indent=2))


def _run_wait(options) -> None:
    seconds = autopilot.seconds_to_wait(autopilot.usage_snapshot(), time.time())
    print(f"Waiting {seconds // 60} minutes.", flush=True)
    time.sleep(seconds)
    _run_next(options)


def _percent(text: str) -> Optional[int]:
    """Claude Code leaves ${user_config.x} as it is when the person never set it."""
    return None if not text or text.startswith("${") else int(float(text))


def _hook(options) -> int:
    return hooks.main(options.name)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="devteam", description="The checks and records behind the dev-team plugin.")
    commands = parser.add_subparsers(required=True, metavar="command")

    def command(where, name, action, text):
        added = where.add_parser(name, help=text, description=text)
        added.set_defaults(action=action)
        return added

    def group(name, text):
        return commands.add_parser(name, help=text).add_subparsers(required=True, metavar="action")

    command(commands, "doctor", _doctor, "say what works here and how to fix the rest")

    task = group("task", "make, list, show and park tasks")
    new = command(task, "new", _task_new, "make a task and its branch from the newest base branch")
    new.add_argument("title")
    new.add_argument("--criterion", action="append", default=[], help="something that can pass or fail; repeat it")
    new.add_argument("--risk", choices=tasks.RISKS, default="normal")
    new.add_argument("--why", default="", help="why it is high risk")
    new.add_argument("--kind", choices=tasks.KINDS, default="code")
    new.add_argument("--issue", type=int)
    new.add_argument("--findings", action="store_true", help="a follow-up for every finding that passed and waits")
    command(task, "list", _task_list, "every task and where it stands")
    command(task, "show", _task_show, "one task with its verdict and review").add_argument("id")
    park = command(task, "park", _task_park, "set a task aside")
    park.add_argument("id")
    park.add_argument("--why", required=True)

    check = command(commands, "check", _check, "run every check on what is committed here")
    check.add_argument("--against", default="", help="compare with this commit instead of the base branch")

    verdict = command(commands, "verdict", _verdict, "verifier: record a verdict and its proof")
    verdict.add_argument("id")
    verdict.add_argument("file", help="the verdict as JSON, with its proof files beside it")
    review = command(commands, "review", _review, "reviewer: record a second review")
    review.add_argument("id", help='a task, or "release"')
    review.add_argument("--decision", choices=("approve", "reject"), required=True)
    review.add_argument("--notes", required=True)

    command(commands, "merge", _merge, "integrator: test with the newest base branch, then land").add_argument("id")
    command(commands, "held", _held, "what waits for the person")
    command(commands, "findings", _findings, "what verifiers found and let pass, and nobody was asked to fix yet")
    command(commands, "release", _release, "integrator: decide whether the base branch may be released")

    rule = group("rule", "rules that came from past mistakes")
    command(rule, "prove", _rule_prove, "break the code on purpose and see the check fail").add_argument("id")

    model = group("model", "TLA+ models")
    command(model, "list", _model_list, "every model and whether it is up to date")
    run_model = command(model, "run", _model_run, "check a model and its broken versions")
    run_model.add_argument("name")
    run_model.add_argument("--still-true", default="", help="after a code change: why the model still matches")

    command(commands, "ci", _ci, "copy the checks into the repo for GitHub")

    run = group("run", "autopilot runs")
    start = command(run, "start", _run_start, "start a run")
    start.add_argument("--goal", required=True)
    start.add_argument("--never-touch", required=True)
    start.add_argument("--pause-at", type=_percent, default=None)
    start.add_argument("--weekly-stop-at", type=_percent, default=None)
    command(run, "resume", _run_resume, "lead a run that another session started")
    command(run, "next", _run_next, "what usage allows now")
    command(run, "wait", _run_wait, "sleep until the usage window resets, at most an hour")
    command(run, "phase", _run_phase, "move the run on").add_argument("phase", choices=autopilot.PHASES)
    command(run, "note", _run_note, "write something down for the summary").add_argument("text")
    command(run, "stop", _run_stop, "ask the run to wrap up")
    command(run, "show", _run_show, "the run as recorded")

    command(commands, "hook", _hook, "called by Claude Code").add_argument("name", choices=("guard", "approve", "stop"))
    return parser
