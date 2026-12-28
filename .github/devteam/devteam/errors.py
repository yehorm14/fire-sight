from __future__ import annotations


class Refused(Exception):
    exit_code = 4


class Conflict(Refused):
    exit_code = 5


class ChecksFailed(Refused):
    exit_code = 6


class BaseMoved(Refused):
    exit_code = 7


class Busy(Refused):
    exit_code = 8
