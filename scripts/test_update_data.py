#!/usr/bin/env python3
"""Fixture-based tests for scripts/update_data.py (Python stdlib unittest only)."""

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
    repo_val: float = 6.0,
    repo_as_of: str = "2026-12-05",
    repo_fetched: str = "2026-12-20T04:00:00Z",
) -> dict:
    return {
        "schemaVersion": 1,
        "cpiInflation": {
            "value": cpi_val,
            "unit": "% YoY",
            "referencePeriod": "October 2026 (Base 2024=100, All-India Combined)",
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

    def test_normal_fixture_updates_cpi_and_preserves_manual_repo(self) -> None:
        raw = (FIXTURES_DIR / "normal.json").read_text(encoding="utf-8")
        calls = []

        def fake_fetch(url: str) -> str:
            calls.append(url)
            return raw

        updated, _ = ud.run_update(self.market_path, cpi_fetcher=fake_fetch, now=FIXED_NOW)
        self.assertEqual(calls, [ud.MOSPI_CPI_URL])  # strictly 1 request, MoSPI only
        self.assertEqual(updated["cpiInflation"]["value"], 4.92)
        self.assertNotIn("twelveMonthAvg", updated["cpiInflation"])
        self.assertEqual(updated["cpiInflation"]["asOf"], "2026-11-30")
        self.assertFalse(updated["cpiInflation"]["stale"])
        # Repo rate preserved verbatim from human-maintained entry
        self.assertEqual(updated["rbiRepoRate"]["value"], 6.0)
        self.assertEqual(updated["rbiRepoRate"]["referencePeriod"], "December 2026 MPC (manual update)")
        self.assertEqual(updated["rbiRepoRate"]["asOf"], "2026-12-05")
        self.assertFalse(updated["rbiRepoRate"]["stale"])

    def test_dry_run_prints_diff_and_writes_nothing(self) -> None:
        proc = self._run_cli("normal.json", extra_args=["--dry-run"])
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        self.assertIn("DRY RUN: proposed changes (nothing written):", proc.stdout)
        self.assertIn("4.92", proc.stdout)
        self.assertIn("2026-11-30", proc.stdout)
        # File on disk must be byte-for-byte unchanged
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_missing_field_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("missing_field.json")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_renamed_field_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("renamed_field.json")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_empty_response_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("empty_response.json")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("ERROR:", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_out_of_range_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("out_of_range.json")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("outside allowed range", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_stale_date_marks_stale_when_no_previous_and_rejects_regression(self) -> None:
        # 1) Older than previous asOf (2026-08-31 < 2026-10-31) -> exits non-zero, preserves good data
        proc = self._run_cli("stale_date.json")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("older than previous date", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

        # 2) Without a newer previous file, Aug 2026 is > 75 days before Dec 26, 2026 -> stale=True
        fresh_path = Path(self.tmpdir.name) / "fresh_market.json"
        raw = (FIXTURES_DIR / "stale_date.json").read_text(encoding="utf-8")
        updated, _ = ud.run_update(fresh_path, cpi_fetcher=lambda _u: raw, now=FIXED_NOW)
        self.assertTrue(updated["cpiInflation"]["stale"])
        self.assertEqual(updated["cpiInflation"]["asOf"], "2026-08-31")
        # Repo rate placeholder also stale=True when unset
        self.assertTrue(updated["rbiRepoRate"]["stale"])

    def test_repo_stale_after_10_days(self) -> None:
        old_repo = make_previous_good(repo_fetched="2026-12-15T04:59:59Z")
        self.market_path.write_text(json.dumps(old_repo, indent=2) + "\n", encoding="utf-8")
        raw = (FIXTURES_DIR / "normal.json").read_text(encoding="utf-8")
        updated, _ = ud.run_update(self.market_path, cpi_fetcher=lambda _u: raw, now=FIXED_NOW)
        self.assertTrue(updated["rbiRepoRate"]["stale"])

    def test_dry_run_failure_exits_nonzero_and_preserves_file(self) -> None:
        proc = self._run_cli("out_of_range.json", extra_args=["--dry-run"])
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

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

    def test_no_rbi_html_parser_remains(self) -> None:
        self.assertFalse(hasattr(ud, "parse_rbi_repo_html"))
        self.assertFalse(hasattr(ud, "RBI_HOME_URL"))

    def test_cpi_url_requires_dry_run(self) -> None:
        proc = subprocess.run(
            [
                sys.executable,
                str(UPDATE_SCRIPT),
                "--path",
                str(self.market_path),
                "--cpi-url",
                "https://api.mospi.gov.in/nonexistent",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("--dry-run", proc.stderr)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_dry_run_output_requires_dry_run(self) -> None:
        out_path = Path(self.tmpdir.name) / "out.json"
        proc = subprocess.run(
            [
                sys.executable,
                str(UPDATE_SCRIPT),
                "--path",
                str(self.market_path),
                "--dry-run-output",
                str(out_path),
            ],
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
        artifact_data = json.loads(artifact_path.read_text(encoding="utf-8"))
        self.assertEqual(artifact_data["cpiInflation"]["value"], 4.92)
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_cpi_url_override_called_in_dry_run(self) -> None:
        seen = []
        raw = (FIXTURES_DIR / "normal.json").read_text(encoding="utf-8")

        def fake_fetch(url: str) -> str:
            seen.append(url)
            return raw

        ud.run_update(
            self.market_path,
            cpi_fetcher=fake_fetch,
            cpi_url="https://api.mospi.gov.in/test-override",
            now=FIXED_NOW,
            dry_run=True,
        )
        self.assertEqual(seen, ["https://api.mospi.gov.in/test-override"])
        self.assertEqual(self.market_path.read_text(encoding="utf-8"), self.prev_text)

    def test_mospi_token_host_check_and_redaction(self) -> None:
        import os
        from unittest.mock import MagicMock, patch

        self.assertTrue(ud._is_mospi_api_url("https://api.mospi.gov.in/api/cpi/getCPIIndex"))
        self.assertFalse(ud._is_mospi_api_url("https://example.com/bad"))

        captured_headers = {}

        class FakeResp:
            status = 200
            headers = MagicMock(get_content_charset=lambda: "utf-8")
            def read(self):
                return b'{"data":[]}'
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=15):
            captured_headers.clear()
            captured_headers.update(dict(req.header_items()))
            return FakeResp()

        secret = "dummy-test-token-value-12345"
        with patch.dict(os.environ, {"MOSPI_API_TOKEN": secret}, clear=False), patch("urllib.request.urlopen", side_effect=fake_urlopen):
            ud._http_get_text("https://api.mospi.gov.in/api/cpi/getCPIIndex")
            self.assertEqual(captured_headers.get("Authorization"), f"Bearer {secret}")
            ud._http_get_text("https://example.com/bad")
            self.assertNotIn("Authorization", captured_headers)
            self.assertEqual(ud._redact_secret(f"error echoing {secret}"), "error echoing [REDACTED]")

        with patch.dict(os.environ, {"MOSPI_API_TOKEN": ""}, clear=False), patch("urllib.request.urlopen", side_effect=fake_urlopen):
            ud._http_get_text("https://api.mospi.gov.in/api/cpi/getCPIIndex")
            self.assertNotIn("Authorization", captured_headers)

    def test_repo_rate_out_of_range_rejected(self) -> None:
        for bad_val in (-0.1, 15.1):
            bad_repo = make_previous_good(repo_val=bad_val)
            with self.assertRaises(ud.DataValidationError) as ctx:
                ud.validate_market_data(bad_repo, previous=self.prev_data, now=FIXED_NOW)
            self.assertIn(str(bad_val), str(ctx.exception))
            self.assertIn("[0.0, 15.0]", str(ctx.exception))

    def test_repo_effective_date_validation(self) -> None:
        # Valid ISO effectiveDate equal to or newer than previous passes
        ok_data = make_previous_good()
        ok_data["rbiRepoRate"]["effectiveDate"] = "2026-12-06"
        ud.validate_market_data(ok_data, previous=self.prev_data, now=FIXED_NOW)

        # Missing effectiveDate key fails
        missing_eff = make_previous_good()
        del missing_eff["rbiRepoRate"]["effectiveDate"]
        with self.assertRaises(ud.DataValidationError) as ctx:
            ud.validate_market_data(missing_eff, previous=self.prev_data, now=FIXED_NOW)
        self.assertIn("effectiveDate", str(ctx.exception))

        # Invalid calendar date fails
        invalid_eff = make_previous_good()
        invalid_eff["rbiRepoRate"]["effectiveDate"] = "2026-02-30"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(invalid_eff, previous=self.prev_data, now=FIXED_NOW)

        # Future effectiveDate fails
        future_eff = make_previous_good()
        future_eff["rbiRepoRate"]["effectiveDate"] = "2027-01-15"
        with self.assertRaises(ud.DataValidationError):
            ud.validate_market_data(future_eff, previous=self.prev_data, now=FIXED_NOW)

        # Older than previous effectiveDate fails
        older_eff = make_previous_good()
        older_eff["rbiRepoRate"]["effectiveDate"] = "2026-12-01"
        with self.assertRaises(ud.DataValidationError) as ctx:
            ud.validate_market_data(older_eff, previous=self.prev_data, now=FIXED_NOW)
        self.assertIn("older than previous", str(ctx.exception))


if __name__ == "__main__":
    unittest.main(verbosity=2)
