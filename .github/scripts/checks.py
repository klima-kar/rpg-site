#!/usr/bin/env python3
"""Gate for the aggregate `checks` job: every job of the workflow is needed and passed or was skipped on purpose.

    checks.py --jobs JOBS.json --needs NEEDS.json --event EVENT --self JOB [--allow-skip EVENT=JOB,JOB ...]

JOBS.json is the list of the workflow's job ids, NEEDS.json is `toJSON(needs)` of the gate job. A job may be
skipped only when --allow-skip names it for this event. Exit 0 when the run passed, 1 otherwise.
"""

from __future__ import annotations

import argparse
import json
import sys


def parse_allow_skip(values: list[str]) -> dict[str, set[str]]:
    allowed: dict[str, set[str]] = {}
    for value in values:
        event, sep, jobs = value.partition("=")
        names = {job.strip() for job in jobs.split(",") if job.strip()}
        if not sep or not event or not names:
            raise ValueError(f"--allow-skip {value!r}: expected EVENT=JOB[,JOB...]")
        allowed.setdefault(event, set()).update(names)
    return allowed


def gate_errors(
    jobs: list[str], needs: dict[str, dict], event: str, gate: str, allow_skip: dict[str, set[str]]
) -> list[str]:
    errors = []
    if gate not in jobs:
        errors.append(f"{gate} is not a job of the workflow")
    for job in sorted(set().union(*allow_skip.values()) - set(jobs)):
        errors.append(f"--allow-skip names {job}, which is not a job of the workflow")
    for job in sorted(set(jobs) - set(needs) - {gate}):
        errors.append(f"{job} is missing from the needs of {gate}")
    skippable = allow_skip.get(event, set())
    for job, outcome in sorted(needs.items()):
        result = outcome.get("result")
        if result == "success" or (result == "skipped" and job in skippable):
            continue
        if result == "skipped":
            errors.append(f"{job}: skipped, but skipping it is not allowed on {event}")
        else:
            errors.append(f"{job}: {result}")
    return errors


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Gate for the aggregate checks job.")
    parser.add_argument("--jobs", required=True, help="JSON list of the workflow's job ids")
    parser.add_argument("--needs", required=True, help="toJSON(needs) of the gate job")
    parser.add_argument("--event", required=True)
    parser.add_argument("--self", dest="gate", required=True, help="id of the gate job")
    parser.add_argument("--allow-skip", action="append", default=[], metavar="EVENT=JOB,JOB")
    args = parser.parse_args(argv)
    try:
        allow_skip = parse_allow_skip(args.allow_skip)
    except ValueError as e:
        parser.error(str(e))
    with open(args.jobs) as f:
        jobs = json.load(f)
    with open(args.needs) as f:
        needs = json.load(f)
    for job, outcome in sorted(needs.items()):
        print(f"{job}: {outcome.get('result')}")
    errors = gate_errors(jobs, needs, args.event, args.gate, allow_skip)
    for error in errors:
        print(f"::error title=checks::{error}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
