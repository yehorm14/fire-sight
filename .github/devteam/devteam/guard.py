from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, List, Optional, Tuple

from devteam import autopilot, config, credit
from devteam.commandline import simple_commands
from devteam.errors import Refused
from devteam.git import Git, find_root
from devteam.store import Store

HOME_FOLDERS = re.compile(
    r"(/|~|~/|\$home/?|\$\{home\}/?|/users/?|/users/[^/]+/?|/home/?|/home/[^/]+/?|/root/?|/volumes/?)\*?", re.IGNORECASE
)
SYSTEM_FOLDERS = re.compile(
    r"/(system|library|usr|bin|sbin|etc|var|opt|private|applications|cores)(/.*)?", re.IGNORECASE
)
TEMP_FOLDERS = re.compile(r"(/private)?/(var/folders|var/tmp|tmp)/.+", re.IGNORECASE)
BECOME_ROOT = {"sudo", "su", "doas"}
MACHINE_TOOLS = {
    "diskutil", "fdisk", "gpt", "csrutil", "nvram", "bless", "systemsetup", "spctl", "tmutil", "launchctl", "shutdown",
    "reboot", "halt", "kextload", "kextunload", "chflags", "crontab", "chsh", "dscl", "pmset", "scutil",
}
SECRETS = re.compile(r"\.ssh/id_|\.aws/credentials|\.gnupg/|security\s+(find|dump|export)-", re.IGNORECASE)
PIPE_TO_SHELL = re.compile(r"(?:^|[;&(\n]\s*)(curl|wget)\s[^|;\n]*\|\s*(sudo\s+)?(ba|z|fi|da)?sh(\s|$)", re.IGNORECASE)
REPO_SETTINGS = re.compile(
    r"^/?repos/[^/]+/[^/]+/?$|/protection|/rulesets|/collaborators|/keys(/|$)|/hooks(/|$)|/actions/secrets|/environments"
)
RECORDS = re.compile(
    r"\.git/devteam/(tasks|verdicts|reviews|approvals|followups|ready|run)\b|devteam[. ]+(import +)?(approvals|hooks|store)\b"
)

ROLES = {
    "verdict": "dev-team:verifier",
    "review": "dev-team:reviewer",
    "merge": "dev-team:integrator",
    "release": "dev-team:integrator",
}
WRITES_HISTORY = {"commit", "merge", "cherry-pick", "rebase", "am", "revert", "reset"}
TEXT_FILE_FLAGS = ("-F", "--file", "--body-file", "--notes-file", "--input")


@dataclass(frozen=True)
class Call:
    folder: str
    command: str = ""
    file: str = ""
    agent: str = ""
    never_touch: Tuple[str, ...] = ()
    autopilot: bool = False


def reason_to_block(call: Call) -> Optional[str]:
    commands = simple_commands(call.command)
    return (
        _critical(call.command, commands)
        or _off_limits(call)
        or _in_repo(call, commands)
    )


def _critical(text: str, commands: List[List[str]]) -> Optional[str]:
    if PIPE_TO_SHELL.search(_unquoted(text)):
        return "Downloaded scripts are not piped into a shell. Download it, read it, then run it."
    if SECRETS.search(text):
        return "SSH keys, cloud credentials and the keychain are off limits."
    for words in commands:
        reason = _critical_command(words)
        if reason:
            return reason
    return None


def _unquoted(text: str) -> str:
    return re.sub(r"'[^']*'|\"[^\"]*\"", "''", text)


def _critical_command(words: List[str]) -> Optional[str]:
    name, rest = words[0].rsplit("/", 1)[-1].lower(), words[1:]
    targets = [word for word in rest if not word.startswith("-")]
    if name in BECOME_ROOT:
        return f"{name} is not allowed."
    if name in MACHINE_TOOLS or name.startswith(("mkfs", "newfs")):
        return f"{name} changes the machine itself."
    if name == "defaults" and rest[:1] and rest[0] in ("write", "delete"):
        return "System settings are off limits."
    if name in ("rm", "chmod", "chown") and any(_is_protected_folder(target) for target in targets):
        return f"{name} on a home or system folder is not allowed."
    if name == "dd" and any(re.match(r"of=/dev/(?!null)", word) for word in rest):
        return "Writing to a raw device is not allowed."
    if name == "osascript" and not (len(rest) == 2 and rest[1].startswith("display notification")):
        return "AppleScript can control real apps. Only a notification is allowed."
    if name == "gh":
        return _critical_github(rest)
    return None


def _is_protected_folder(target: str) -> bool:
    if HOME_FOLDERS.fullmatch(target):
        return True
    return SYSTEM_FOLDERS.fullmatch(target) is not None and TEMP_FOLDERS.fullmatch(target) is None


def _critical_github(words: List[str]) -> Optional[str]:
    area, action = (words + ["", ""])[:2]
    if area == "repo" and (action in ("delete", "archive", "rename") or "--visibility" in words):
        return "Deleting, archiving, renaming or publishing a repository is not allowed."
    if (area, action) in {("auth", "token"), ("auth", "logout"), ("auth", "refresh"), ("secret", "set"),
                          ("secret", "delete"), ("secret", "remove")} or area in ("ssh-key", "gpg-key"):
        return "GitHub credentials, secrets and keys are off limits."
    if area == "api" and _writes(words) and any(REPO_SETTINGS.search(word) for word in words[1:]):
        return "Changing a repository's settings, protection, access, keys or webhooks is not allowed."
    return None


def _writes(words: List[str]) -> bool:
    method = re.search(r"(?:-X|--method)[ =]?(\w+)", " ".join(words))
    if method:
        return method.group(1).upper() != "GET"
    return any(word in ("-f", "-F", "--field", "--raw-field", "--input") for word in words)


def _off_limits(call: Call) -> Optional[str]:
    if not call.autopilot or not call.never_touch:
        return None
    root = find_root(call.folder)
    here = autopilot.name_of(Git(root)) if root else ""
    for name in call.never_touch:
        if here == name or name in f"{call.command} {call.file}".lower():
            return f"{name} is on the never_touch list."
    return None


def _in_repo(call: Call, commands: List[List[str]]) -> Optional[str]:
    root = find_root(call.folder)
    if root is None or not (config.is_enabled(root) or Store(root).is_in_use()):
        return None
    if RECORDS.search(call.command) or "/.git/devteam/" in call.file:
        return "dev-team records are written by the devteam command, never by hand."
    folder = Path(call.folder)
    for words in commands:
        if words[0] == "cd" and len(words) > 1:
            folder = (folder / Path(words[1]).expanduser()).resolve()
            continue
        reason = (
            _devteam(words, call.agent)
            or _git(words, folder, root)
            or _merge_on_github(words, root)
            or _credit(words, call.command, folder, root)
        )
        if reason:
            return reason
    return None


def _devteam(words: List[str], agent: str) -> Optional[str]:
    position = next((index for index, word in enumerate(words[:3]) if word.rsplit("/", 1)[-1] == "devteam"), None)
    if position is None or len(words) <= position + 1:
        return None
    action = words[position + 1]
    if action in ("approve", "hook"):
        return "Only the person can approve. They type /dev-team:approve and the name of the task."
    role = ROLES.get(action)
    if role and agent != role:
        return f"devteam {action} belongs to the {role.split(':')[1]}. Start that agent for it."
    return None


def _settings(root: Path) -> config.Config:
    try:
        return config.load_or_default(root)
    except Refused:
        return config.Config()


def _git_action(words: List[str], folder: Path) -> Tuple[Path, List[str]]:
    rest = words[1:]
    while rest and rest[0].startswith("-"):
        if rest[0] == "-C" and len(rest) > 1:
            folder = folder / rest[1]
        rest = rest[2:] if rest[0] in ("-C", "-c", "--git-dir", "--work-tree") else rest[1:]
    return folder, rest


def _git(words: List[str], folder: Path, root: Path) -> Optional[str]:
    if words[0].rsplit("/", 1)[-1] != "git":
        return None
    folder, rest = _git_action(words, folder)
    if not rest:
        return None
    settings = _settings(root)
    shared = {settings.base_branch, settings.release_branch, "main", "master"}
    branch = Git(folder).run("branch", "--show-current") if find_root(folder) else ""
    action, arguments = rest[0], rest[1:]
    if action == "push":
        return _push(arguments, branch, shared)
    if action in WRITES_HISTORY and branch in shared and not {"--abort", "--ff-only"} & set(arguments):
        return f"{branch} only moves through the integrator. Work on a task branch: devteam task new"
    if action == "branch" and re.search(r"(^| )(-[a-zA-Z]*[dDfMm]|--delete|--force|--move)", " ".join(arguments)):
        if shared & set(arguments):
            return "Shared branches are not deleted, renamed or moved by hand."
    if action == "update-ref" and any(_branch_name(word) in shared for word in arguments):
        return "Shared branches are not moved by hand."
    return None


def _branch_name(ref: str) -> str:
    return re.sub(r"^refs/heads/", "", ref)


def _push(arguments: List[str], branch: str, shared: set) -> Optional[str]:
    flags = [word for word in arguments if word.startswith("-")]
    names = [word for word in arguments if not word.startswith("-")]
    refs = names[1:]
    if any(flag in ("-f", "--force", "--mirror", "--all", "--branches") for flag in flags):
        return "Force pushes and pushing every branch at once are not allowed."
    if any(ref.startswith("+") for ref in refs):
        return "Force pushes are not allowed."
    targets = {_branch_name(ref.rsplit(":", 1)[-1]) for ref in refs} or {branch}
    if "HEAD" in targets:
        targets.add(branch)
    if targets & shared:
        return f"{', '.join(sorted(targets & shared))} only moves through the integrator or a release."
    return None


def _merge_on_github(words: List[str], root: Path) -> Optional[str]:
    text = " ".join(words)
    if not (re.match(r"gh pr merge\b", text) or re.search(r"^gh api .*pulls/\d+/merge", text) and _writes(words)):
        return None
    commit = re.search(r"(?:--match-head-commit[ =]|sha=)([0-9a-f]{40})", text)
    if commit and "--admin" not in words and Store(root).load("ready", commit.group(1)):
        return None
    return ("Only a tested release may be merged: let the integrator run devteam release, then merge with "
            "--match-head-commit and the commit it names.")


def _credit(words: List[str], text: str, folder: Path, root: Path) -> Optional[str]:
    name = words[0].rsplit("/", 1)[-1]
    if name not in ("git", "gh") or _settings(root).credit_claude:
        return None
    if name == "git":
        folder, rest = _git_action(words, folder)
        action = rest[0] if rest else ""
        if action == "commit" and credit.signs_as_claude(Git(folder)):
            return credit.SET_A_PERSON
        if action not in WRITES_HISTORY | {"tag"}:
            return None
    elif words[1:2] == ["api"] and not _writes(words):
        return None
    if credit.found_in(text) or any(credit.found_in(content) for content in _text_files(words, folder)):
        return ("Work here carries no credit to Claude. Leave out the co-author line, the session link and the "
                "\"Generated with\" line, then run it again.")
    return None


def _text_files(words: List[str], folder: Path) -> Iterator[str]:
    """The files a commit message or a pull request text is read from."""
    for flag, value in zip(words, words[1:] + [""]):
        name, _, joined = flag.partition("=")
        if name not in TEXT_FILE_FLAGS:
            continue
        try:
            yield (folder / (joined or value).rsplit("@", 1)[-1]).read_text(errors="replace")
        except (OSError, ValueError):
            continue
