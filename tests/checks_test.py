#!/usr/bin/env python3
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / ".github" / "scripts" / "checks.py"
JOBS = ["test", "wiki", "wiki-version", "wiki-list", "wikis", "checks"]
PR_ONLY = "push=wiki,wiki-version,wikis"


def needs(**results: str) -> dict[str, dict]:
    return {job.replace("_", "-"): {"result": result, "outputs": {}} for job, result in results.items()}


ALL_PASSED = needs(test="success", wiki="success", wiki_version="success", wiki_list="success", wikis="success")
PUSH_RUN = needs(test="success", wiki="skipped", wiki_version="skipped", wiki_list="success", wikis="skipped")


class ChecksGate(unittest.TestCase):
    def run_gate(self, needs: dict, event: str, jobs: list[str] = JOBS, allow_skip: list[str] = [PR_ONLY]):
        with tempfile.TemporaryDirectory() as tmp:
            jobs_file, needs_file = Path(tmp, "jobs.json"), Path(tmp, "needs.json")
            jobs_file.write_text(json.dumps(jobs))
            needs_file.write_text(json.dumps(needs))
            args = ["--jobs", str(jobs_file), "--needs", str(needs_file), "--event", event, "--self", "checks"]
            for value in allow_skip:
                args += ["--allow-skip", value]
            return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True)

    def assert_passes(self, proc: subprocess.CompletedProcess) -> None:
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertNotIn("::error", proc.stdout)

    def assert_fails(self, proc: subprocess.CompletedProcess, error: str) -> None:
        self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
        self.assertIn(f"::error title=checks::{error}", proc.stdout)

    def test_pull_request_with_every_job_passed(self):
        self.assert_passes(self.run_gate(ALL_PASSED, "pull_request"))

    def test_push_with_the_pull_request_jobs_skipped(self):
        self.assert_passes(self.run_gate(PUSH_RUN, "push"))

    def test_push_with_every_job_passed(self):
        self.assert_passes(self.run_gate(ALL_PASSED, "push"))

    def test_failure(self):
        proc = self.run_gate({**ALL_PASSED, **needs(wiki="failure", wiki_version="skipped")}, "pull_request")
        self.assert_fails(proc, "wiki: failure")
        self.assert_fails(proc, "wiki-version: skipped, but skipping it is not allowed on pull_request")

    def test_wiki_list_skipped_on_push(self):
        proc = self.run_gate({**PUSH_RUN, **needs(wiki_list="skipped")}, "push")
        self.assert_fails(proc, "wiki-list: skipped, but skipping it is not allowed on push")

    def test_cancelled(self):
        self.assert_fails(self.run_gate({**PUSH_RUN, **needs(test="cancelled")}, "push"), "test: cancelled")

    def test_pull_request_job_skipped_on_pull_request(self):
        proc = self.run_gate({**ALL_PASSED, **needs(wikis="skipped")}, "pull_request")
        self.assert_fails(proc, "wikis: skipped, but skipping it is not allowed on pull_request")

    def test_skipped_on_an_event_without_an_allow_list(self):
        proc = self.run_gate(PUSH_RUN, "merge_group")
        self.assert_fails(proc, "wiki: skipped, but skipping it is not allowed on merge_group")

    def test_new_job_skipped_on_push(self):
        jobs = [*JOBS, "docs"]
        proc = self.run_gate({**PUSH_RUN, **needs(docs="skipped")}, "push", jobs=jobs)
        self.assert_fails(proc, "docs: skipped, but skipping it is not allowed on push")

    def test_job_missing_from_needs(self):
        jobs = [*JOBS, "docs"]
        self.assert_fails(self.run_gate(ALL_PASSED, "pull_request", jobs=jobs), "docs is missing from the needs of checks")

    def test_allow_skip_names_an_unknown_job(self):
        proc = self.run_gate(PUSH_RUN, "push", allow_skip=[PR_ONLY + ",wiki-verison"])
        self.assert_fails(proc, "--allow-skip names wiki-verison, which is not a job of the workflow")

    def test_malformed_allow_skip_is_a_usage_error(self):
        proc = self.run_gate(PUSH_RUN, "push", allow_skip=["wiki,wikis"])
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)


if __name__ == "__main__":
    unittest.main()
