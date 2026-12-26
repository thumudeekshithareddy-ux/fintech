#!/usr/bin/env python3
"""Fixture-based offline tests for scripts/update_data.py (Python stdlib unittest only)."""

from __future__ import annotations

import datetime as dt
import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
FIXTURES_DIR = SCRIPTS_DIR / "fixtures"
UPDATE_SCRIPT = SCRIPTS_DIR / "update_data.py"

sys.path.insert(0, str(SCRIPTS_DIR))
import update_data as ud  # noqa: E402

FIXED_NOW = dt.datetime(2026, 12, 26, 5, 0, 0, tzinfo=dt.timezone.utc)


def make_previous_good(
    cpi_val: float = 4.6,
    cpi_as_of: str = "2026-10-31",
    cpi_fetched: str = "2026-11-15T04:00:00Z",
    cpi_ref: str = "October 2026 (Base 2024=100, All-India Combined)",
    repo_val: float = 6.0,
    repo_as_of: str = "2026-12-05",
    repo_fetched: str = "2026-12-20T04:00:00Z",
) -> dict:
    return {
        "schemaVersion": 1,
        "cpiInflation": {
            "value": cpi_val,
            "unit": "% YoY",
            "referencePeriod": cpi_ref,
            "asOf": cpi_as_of,
            "fetchedAt": cpi_fetched,
            "sourceName": "MoSPI (eSankhyiki)",
            "sourceUrl": "https://esankhyiki.mospi.gov.in/",
            "stale": False,
            "licence": "GODL-India (verify exact wording on data.gov.in / mospi.gov.in)",
            "attributionText": "Source: Ministry of Statistics and Programme Implementation (MoSPI), All-India Combined CPI.",
        },
        "rbiRepoRate": {
            "value": repo_val,
            "unit": "% p.a.",
            "referencePeriod": "December 2026 MPC (manual update)",
            "effectiveDate": repo_as_of,
            "asOf": repo_as_of,
            "fetchedAt": repo_fetched,
            "sourceName": "Reserve Bank of India (RBI)",
            "sourceUrl": "https://data.rbi.org.in/DBIE/#/dbie/home",
            "stale": False,
            "licence": "RBI Website Disclaimer — accurate reproduction without modification with appropriate acknowledgement.",
            "attributionText": "Source: Reserve Bank of India (RBI). Reproduced without modification for informational context.",
        },
    }


class UpdateDataFixtureTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.market_path = Path(self.tmpdir.name) / "market.json"
        self.prev_data = make_previous_good()
        self.prev_text = json.dumps(self.prev_data, indent=2) + "\n"
        self.market_path.write_text(self.prev_text, encoding="utf-8")

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def _run_cli(self, fixture_name: str, extra_args: list[str] | None = None) -> subprocess.CompletedProcess:
        cmd = [
            sys.executable,
            str(UPDATE_SCRIPT),
            "--path",
            str(self.market_path),
            "--cpi-fixture",
            str(FIXTURES_DIR / fixture_name),
        ]
        if extra_args:
            cmd.extend(extra_args)
        return subprocess.run(cmd, capture_output=True, text=True, check=False)

    def test_no_network_api_call_or_rbi_parser_remains(self) -> None:
        self.assertFalse(hasattr(ud, "MOSPI_CPI_URL"))
        self.assertFalse(hasattr(ud, "_http_get_text"))
        self.assertFalse(hasattr(ud, "parse_rbi_repo_html"))
        self.assertFalse(hasattr(ud, "RBI_HOME_URL"))
        src = UPDATE_SCRIPT.read_text(encoding="utf-8")
        self.assertNotIn("getCPIIndex", src)
        self.assertNotIn("urllib", src)

    def test_normal_fixture_accepts_2024_and_preserves_manual_repo(self) -> None:
        raw = (FIXTURES_DIR / "normal.json").read_text(encoding="utf-8")
        updated, _ = ud.run_update(self.market_path, cpi_fixture_text=raw, now=FIXED_NOW)
        self.assertEqual(updated["cpiInflation"]["value"], 4.92)
        self.assertNotIn("twelveMonthAvg", updated["cpiInflation"])
        self.assertIn("2024=100", updated["cpiInflation"]["referencePeriod"])
        self.assertEqual(updated["cpiInflation"]["asOf"], "2026-11-30")
        self.assertFalse(updated["cpiInflation"]["stale"])
        self.assertEqual(updated["rbiRepoRate"]["value"], 6.0)
        self.assertEqual(updated["rbiRepoRate"]["effectiveDate"], "2026-12-05")
        self.assertFalse(updated["rbiRepoRate"]["stale"])

    def test_dry_run_prints_diff_and_writes_nothing(self) -> None:
        proc = self._run_cli("normal.json", extra_args=["--dry-run"])
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        self.assertIn("DRY RUN: proposed changes (nothing written):", proc.stdout)
        self.assertIn("4.92", proc.stdout)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_dry_run_output_requires_dry_run(self) -> None:
        out_path = Path(self.tmpdir.name) / "out.json"
        proc = subprocess.run(
            [sys.executable, str(UPDATE_SCRIPT), "--path", str(self.market_path), "--dry-run-output", str(out_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("--dry-run", proc.stderr)
        self.assertFalse(out_path.exists())
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_dry_run_output_writes_artifact_and_leaves_market_untouched(self) -> None:
        artifact_path = Path(self.tmpdir.name) / "artifact" / "market.json"
        proc = self._run_cli("normal.json", extra_args=["--dry-run", "--dry-run-output", str(artifact_path)])
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        self.assertTrue(artifact_path.exists())
        self.assertEqual(json.loads(artifact_path.read_text(encoding="utf-8"))["cpiInflation"]["value"], 4.92)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_legacy_unfiltered_fixture_rejected(self) -> None:
        proc = self._run_cli("cpi_legacy_unfiltered.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("No All-India Combined headline CPI rows with published Inflation (%) found", proc.stderr)
        self.assertIn("legacy series", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_no_data_found_fixture_rejected(self) -> None:
        proc = self._run_cli("cpi_no_data_found.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("No Data Found", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_non_2024_baseyear_rows_always_rejected(self) -> None:
        for bad_base in ("2012", "2010", "2012=100", "2018", None):
            row = {
                "baseyear": bad_base,
                "state": "All India",
                "sector": "Combined",
                "group": "General",
                "year": 2026,
                "month": "November",
                "inflation": "4.50",
            }
            payload = json.dumps({"data": [row]})
            with self.assertRaises(ud.DataValidationError):
                ud.parse_mospi_cpi_payload(payload, FIXED_NOW)

    def test_market_json_rejects_legacy_or_missing_2024_base_year(self) -> None:
        for bad_ref in (
            "December 2025 (Base 2012=100, All-India Combined)",
            "December 2015 (Base 2010=100, All-India Combined)",
            "November 2026 (All-India Combined)",
        ):
            bad = make_previous_good(cpi_ref=bad_ref)
            with self.assertRaises(ud.DataValidationError) as ctx:
                ud.validate_market_data(bad, now=FIXED_NOW)
            self.assertIn("2024", str(ctx.exception))

    def test_missing_field_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("missing_field.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_renamed_field_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("renamed_field.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_empty_response_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("empty_response.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_out_of_range_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("out_of_range.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("outside allowed range", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_stale_date_marks_stale_and_rejects_regression(self) -> None:
        proc = self._run_cli("stale_date.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("older than previous date", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

        fresh_path = Path(self.tmpdir.name) / "fresh_market.json"
        raw = (FIXTURES_DIR / "stale_date.json").read_text(encoding="utf-8")
        updated, _ = ud.run_update(fresh_path, cpi_fixture_text=raw, now=FIXED_NOW)
        self.assertTrue(updated["cpiInflation"]["stale"])
        self.assertEqual(updated["cpiInflation"]["asOf"], "2026-08-31")
        self.assertTrue(updated["rbiRepoRate"]["stale"])

    def test_refresh_stale_flags_without_fixture(self) -> None:
        old = make_previous_good(
            cpi_as_of="2026-08-31",
            cpi_ref="August 2026 (Base 2024=100, All-India Combined)",
            repo_fetched="2026-12-15T04:59:59Z",
        )
        self.market_path.write_text(json.dumps(old, indent=2) + "\n", encoding="utf-8")
        updated, _ = ud.run_update(self.market_path, now=FIXED_NOW)
        self.assertTrue(updated["cpiInflation"]["stale"])
        self.assertTrue(updated["rbiRepoRate"]["stale"])

    def test_repo_rate_out_of_range_rejected(self) -> None:
        for bad_val in (-0.1, 15.1):
            bad_repo = make_previous_good(repo_val=bad_val)
            with self.assertRaises(ud.DataValidationError) as ctx:
                ud.validate_market_data(bad_repo, previous=self.prev_data, now=FIXED_NOW)
            self.assertIn(str(bad_val), str(ctx.exception))
            self.assertIn("[0.0, 15.0]", str(ctx.exception))

    def test_repo_effective_date_validation(self) -> None:
        ok_data = make_previous_good()
        ok_data["rbiRepoRate"]["effectiveDate"] = "2026-12-06"
        ud.validate_market_data(ok_data, previous=self.prev_data, now=FIXED_NOW)

        missing_eff = make_previous_good()
        del missing_eff["rbiRepoRate"]["effectiveDate"]
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(missing_eff, previous=self.prev_data, now=FIXED_NOW)

        invalid_eff = make_previous_good()
        invalid_eff["rbiRepoRate"]["effectiveDate"] = "2026-02-30"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(invalid_eff, previous=self.prev_data, now=FIXED_NOW)

        future_eff = make_previous_good()
        future_eff["rbiRepoRate"]["effectiveDate"] = "2027-01-15"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(future_eff, previous=self.prev_data, now=FIXED_NOW)

        older_eff = make_previous_good()
        older_eff["rbiRepoRate"]["effectiveDate"] = "2026-12-01"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(older_eff, previous=self.prev_data, now=FIXED_NOW)

    def test_secret_and_disallowed_host_rejected(self) -> None:
        bad_secret = make_previous_good()
        bad_secret["cpiInflation"]["attributionText"] = "Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.sig"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(bad_secret, now=FIXED_NOW)

        bad_host = make_previous_good()
        bad_host["rbiRepoRate"]["sourceUrl"] = "https://third-party-example.com/repo"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(bad_host, now=FIXED_NOW)

    def test_no_secret_in_output_or_validate_only(self) -> None:
        buf_out, buf_err = io.StringIO(), io.StringIO()
        with redirect_stdout(buf_out), redirect_stderr(buf_err):
            rc = ud.main(["--path", str(self.market_path), "--validate-only"])
        self.assertEqual(rc, 0)
        combined = buf_out.getvalue() + buf_err.getvalue()
        for banned in ("MOSPI_API_TOKEN", "Bearer ", "eyJ"):
            self.assertNotIn(banned, combined)


if __name__ == "__main__":
    unittest.main(verbosity=2)
