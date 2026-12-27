#!/usr/bin/env python3
"""Unit tests for scripts/set_manual.py (Python stdlib unittest only)."""

from __future__ import annotations

import datetime as dt
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
SET_MANUAL = SCRIPTS_DIR / "set_manual.py"
sys.path.insert(0, str(SCRIPTS_DIR))

import set_manual as sm  # noqa: E402
import update_data as ud  # noqa: E402

FIXED_NOW = dt.datetime(2026, 12, 26, 5, 0, 0, tzinfo=dt.timezone.utc)


class SetManualTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.market_path = Path(self.tmpdir.name) / "market.json"
        initial = {
            "schemaVersion": 1,
            "cpiInflation": ud.build_default_cpi_entry(),
            "rbiRepoRate": ud.build_default_repo_entry(),
        }
        self.initial_text = ud.serialize_market_json(initial)
        self.market_path.write_text(self.initial_text, encoding="utf-8")

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def _run_cli(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(SET_MANUAL), "--path", str(self.market_path), *args],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )

    def test_cpi_dry_run_and_write(self) -> None:
        proc = self._run_cli(
            "--item", "cpi", "--value", "4.85", "--period", "2026-11",
            "--status", "provisional", "--dry-run",
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        self.assertIn("DRY RUN: proposed changes (nothing written):", proc.stdout)
        self.assertIn("provisional", proc.stdout)
        self.assertIn("Base 2024=100", proc.stdout)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.initial_text)

        updated, _ = sm.apply_manual_entry(
            self.market_path,
            item="cpi",
            value_raw="4.85",
            period_raw="2026-11",
            status="final",
            now=FIXED_NOW,
        )
        self.assertEqual(updated["cpiInflation"]["value"], 4.85)
        self.assertEqual(updated["cpiInflation"]["asOf"], "2026-11-30")
        self.assertFalse(updated["cpiInflation"]["stale"])
        self.assertIsNone(updated["rbiRepoRate"]["value"])

    def test_cpi_rejects_legacy_base_year_and_out_of_range(self) -> None:
        for extra in (
            ("--base-year", "2012"),
            ("--base-year", "2010"),
            ("--base-year", "2018"),
            ("--value", "25"),
            ("--value", "-6"),
            ("--value", "not-a-number"),
            ("--source-url", "https://third-party.example/cpi"),
        ):
            args = ["--item", "cpi", "--period", "2026-11", "--status", "final", "--dry-run"]
            if "--value" not in extra:
                args.extend(["--value", "4.5"])
            args.extend(extra)
            proc = self._run_cli(*args)
            self.assertNotEqual(proc.returncode, 0, msg=f"Should fail for {extra}")
            self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.initial_text)

    def test_cpi_rejects_older_as_of_than_saved(self) -> None:
        sm.apply_manual_entry(
            self.market_path,
            item="cpi",
            value_raw="4.8",
            period_raw="2026-11",
            now=FIXED_NOW,
        )
        saved = self.market_path.read_text(encoding="utf-8")
        proc = self._run_cli(
            "--item", "cpi", "--value", "4.2", "--period", "2026-10", "--status", "final", "--dry-run"
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("older than previous date", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), saved)

    def test_repo_valid_and_invalid(self) -> None:
        # First set CPI to verify repo update preserves it verbatim.
        sm.apply_manual_entry(
            self.market_path, item="cpi", value_raw="4.8", period_raw="2026-11", now=FIXED_NOW
        )
        updated, _ = sm.apply_manual_entry(
            self.market_path,
            item="repo",
            value_raw="6.0",
            period_raw="December 2026 MPC",
            as_of_raw="2026-12-05",
            effective_date_raw="2026-12-05",
            source_url="https://www.rbi.org.in/",
            now=FIXED_NOW,
        )
        self.assertEqual(updated["cpiInflation"]["value"], 4.8)
        self.assertEqual(updated["rbiRepoRate"]["value"], 6.0)
        self.assertEqual(updated["rbiRepoRate"]["effectiveDate"], "2026-12-05")
        self.assertFalse(updated["rbiRepoRate"]["stale"])
        saved = self.market_path.read_text(encoding="utf-8")

        for extra in (
            ("--value", "16"),
            ("--value", "-1"),
            ("--effective-date", "2026-12-01"),
            ("--effective-date", "2027-02-01"),
            ("--source-url", "https://aggregator.example/rbi"),
        ):
            args = ["--item", "repo", "--period", "December 2026 MPC", "--as-of", "2026-12-05", "--dry-run"]
            if "--effective-date" not in extra:
                args.extend(["--effective-date", "2026-12-05"])
            if "--value" not in extra:
                args.extend(["--value", "6.0"])
            args.extend(extra)
            proc = self._run_cli(*args)
            self.assertNotEqual(proc.returncode, 0, msg=f"Should fail for {extra}")
            self.assertEqual(self.market_path.read_text(encoding="utf-8"), saved)


if __name__ == "__main__":
    unittest.main(verbosity=2)
