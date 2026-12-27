#!/usr/bin/env python3
"""Safely update CPI inflation or RBI Policy Repo Rate in data/market.json by hand.

Zero network calls. Reuses all schema, range, base-year (2024 only), host-allowlist,
secret-leak, ISO-date, and non-regression checks from scripts/update_data.py.

Examples:
  # Interactive mode (prompts for values):
  python3 scripts/set_manual.py --item cpi --dry-run
  python3 scripts/set_manual.py --item repo --dry-run

  # Non-interactive CPI entry (remove --dry-run to save):
  python3 scripts/set_manual.py --item cpi --value X.XX --period 2026-11 --status final --dry-run

  # Non-interactive RBI repo rate entry (remove --dry-run to save):
  python3 scripts/set_manual.py --item repo --value X.XX --period "December 2026 MPC" \\
    --effective-date 2026-12-05 --as-of 2026-12-05 --dry-run
"""

from __future__ import annotations

import argparse
import calendar
import datetime as dt
import math
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import update_data as ud  # noqa: E402


def _parse_float(raw: str, label: str) -> float:
    text = str(raw).strip().replace("%", "")
    if not text:
        raise ud.DataValidationError(f"{label}: value is required")
    try:
        val = float(text)
    except ValueError as exc:
        raise ud.DataValidationError(f"{label}: expected a number, got {raw!r}") from exc
    if not math.isfinite(val):
        raise ud.DataValidationError(f"{label}: value must be finite, got {raw!r}")
    return round(val, 2)


def _normalize_cpi_period_and_as_of(
    period_raw: str,
    base_year: str,
    status: str,
    explicit_as_of: Optional[str],
) -> Tuple[str, str]:
    base = re.sub(r"=100$", "", str(base_year).strip())
    if base in ud.LEGACY_CPI_BASE_YEARS:
        raise ud.DataValidationError(
            f"cpiInflation.baseYear: legacy series {base!r} rejected; only '2024' is accepted"
        )
    if base != ud.ACTIVE_CPI_BASE_YEAR:
        raise ud.DataValidationError(
            f"cpiInflation.baseYear: unsupported base year {base_year!r}; only '2024' is accepted"
        )

    period = period_raw.strip()
    if not period:
        raise ud.DataValidationError("cpiInflation.referencePeriod: reference month is required")
    if re.search(r"\b(2012|2010)\b", period):
        raise ud.DataValidationError(
            f"cpiInflation.referencePeriod: legacy series referenced in {period!r}; only 2024 is accepted"
        )

    month_end: Optional[dt.date] = None
    m_iso = re.fullmatch(r"(\d{4})-(\d{2})", period)
    if m_iso:
        year, month = int(m_iso.group(1)), int(m_iso.group(2))
        if not 1 <= month <= 12:
            raise ud.DataValidationError(f"cpiInflation.referencePeriod: invalid month in {period!r}")
        month_end = dt.date(year, month, calendar.monthrange(year, month)[1])
        month_label = month_end.strftime("%B %Y")
    else:
        month_end = ud.parse_reference_month_end(period, None)
        if month_end is None:
            raise ud.DataValidationError(
                f"cpiInflation.referencePeriod: expected YYYY-MM or '<Month> <YYYY>', got {period!r}"
            )
        month_label = month_end.strftime("%B %Y")

    status_clean = status.strip().lower()
    if status_clean not in ("final", "provisional"):
        raise ud.DataValidationError(
            f"cpiInflation.status: expected 'final' or 'provisional', got {status!r}"
        )

    suffix = ", provisional" if status_clean == "provisional" else ""
    ref_period = f"{month_label}{suffix} (Base 2024=100, All-India Combined)"

    if explicit_as_of:
        as_of_date = ud.parse_iso_date(explicit_as_of.strip(), "cpiInflation.asOf")
        as_of = as_of_date.isoformat()
    else:
        as_of = month_end.isoformat()

    return ref_period, as_of


def _normalize_repo_period(period_raw: str) -> str:
    text = period_raw.strip()
    if not text:
        raise ud.DataValidationError("rbiRepoRate.referencePeriod: period is required")
    if "manual" not in text.lower():
        return f"{text} (manual update)"
    return text


def apply_manual_entry(
    path: Path,
    *,
    item: str,
    value_raw: str,
    period_raw: str,
    base_year: str = "2024",
    status: str = "final",
    as_of_raw: Optional[str] = None,
    effective_date_raw: Optional[str] = None,
    source_url: Optional[str] = None,
    now: Optional[dt.datetime] = None,
    dry_run: bool = False,
) -> Tuple[Dict[str, Any], str]:
    current_now = (now or ud.utc_now()).astimezone(dt.timezone.utc)
    previous, previous_text = ud.load_json_file(path)

    cpi_entry = (
        dict(previous["cpiInflation"])
        if previous and isinstance(previous.get("cpiInflation"), dict)
        else ud.build_default_cpi_entry()
    )
    repo_entry = (
        dict(previous["rbiRepoRate"])
        if previous and isinstance(previous.get("rbiRepoRate"), dict)
        else ud.build_default_repo_entry()
    )

    fetched_at = ud.format_iso_utc(current_now)
    item_key = item.strip().lower()
    if item_key == "cpi":
        val = _parse_float(value_raw, "cpiInflation.value")
        ref_period, as_of = _normalize_cpi_period_and_as_of(period_raw, base_year, status, as_of_raw)
        cpi_entry.update(
            {
                "value": val,
                "unit": "% YoY",
                "referencePeriod": ref_period,
                "asOf": as_of,
                "fetchedAt": fetched_at,
                "sourceName": ud.MOSPI_SOURCE_NAME,
                "sourceUrl": source_url.strip() if source_url else cpi_entry.get("sourceUrl") or ud.MOSPI_PUBLIC_SOURCE_URL,
                "stale": ud.compute_cpi_stale(ref_period, as_of, current_now),
            }
        )
        repo_entry["stale"] = ud.compute_repo_stale(repo_entry.get("fetchedAt"), current_now)
        allow_null_cpi = False
        allow_null_repo = True
    elif item_key == "repo":
        val = _parse_float(value_raw, "rbiRepoRate.value")
        ref_period = _normalize_repo_period(period_raw)
        if not as_of_raw or not as_of_raw.strip():
            raise ud.DataValidationError("rbiRepoRate.asOf: YYYY-MM-DD date is required")
        as_of = ud.parse_iso_date(as_of_raw.strip(), "rbiRepoRate.asOf").isoformat()
        eff_date: Optional[str] = None
        if effective_date_raw and effective_date_raw.strip():
            eff_date = ud.parse_iso_date(
                effective_date_raw.strip(), "rbiRepoRate.effectiveDate"
            ).isoformat()
        repo_entry.update(
            {
                "value": val,
                "unit": "% p.a.",
                "referencePeriod": ref_period,
                "effectiveDate": eff_date,
                "asOf": as_of,
                "fetchedAt": fetched_at,
                "sourceName": ud.RBI_SOURCE_NAME,
                "sourceUrl": source_url.strip() if source_url else repo_entry.get("sourceUrl") or ud.RBI_PUBLIC_SOURCE_URL,
                "stale": ud.compute_repo_stale(fetched_at, current_now),
            }
        )
        cpi_entry["stale"] = ud.compute_cpi_stale(
            cpi_entry.get("referencePeriod"), cpi_entry.get("asOf"), current_now
        )
        allow_null_cpi = True
        allow_null_repo = False
    else:
        raise ud.DataValidationError(f"item: expected 'cpi' or 'repo', got {item!r}")

    candidate: Dict[str, Any] = {
        "schemaVersion": 1,
        "cpiInflation": cpi_entry,
        "rbiRepoRate": repo_entry,
    }
    ud.validate_market_data(
        candidate,
        previous=previous,
        now=current_now,
        allow_null_cpi=allow_null_cpi,
        allow_null_repo=allow_null_repo,
    )
    candidate_text = ud.serialize_market_json(candidate)

    if dry_run:
        return candidate, ud.format_dry_run_diff(previous_text, candidate_text, path)

    ud.atomic_write_json(path, candidate)
    return candidate, ""


def _prompt_if_missing(current: Optional[str], prompt_text: str, default: Optional[str] = None) -> str:
    if current is not None:
        return current
    suffix = f" [{default}]" if default is not None else ""
    entered = input(f"{prompt_text}{suffix}: ").strip()
    if not entered and default is not None:
        return default
    return entered


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Manually update CPI inflation or RBI Policy Repo Rate in data/market.json"
    )
    parser.add_argument("--path", type=Path, default=ud.DEFAULT_MARKET_PATH, help="Path to market.json")
    parser.add_argument("--item", choices=("cpi", "repo"), default=None, help="Metric to update")
    parser.add_argument("--value", type=str, default=None, help="Published rate percentage (e.g., 4.92)")
    parser.add_argument(
        "--period",
        type=str,
        default=None,
        help="CPI: YYYY-MM or '<Month> <YYYY>'; Repo: e.g. 'December 2026 MPC'",
    )
    parser.add_argument(
        "--base-year",
        type=str,
        default="2024",
        help="CPI base year (only '2024' is accepted; default: 2024)",
    )
    parser.add_argument(
        "--status",
        choices=("final", "provisional"),
        default=None,
        help="CPI release status (final or provisional)",
    )
    parser.add_argument(
        "--as-of",
        type=str,
        default=None,
        help="ISO date YYYY-MM-DD (CPI defaults to month end; required for repo)",
    )
    parser.add_argument(
        "--effective-date",
        type=str,
        default=None,
        help="RBI repo rate effective date YYYY-MM-DD (repo only)",
    )
    parser.add_argument(
        "--source-url",
        type=str,
        default=None,
        help="Official https:// release URL on an allowlisted host",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and print proposed diff without writing to --path",
    )
    args = parser.parse_args(argv)

    try:
        item = _prompt_if_missing(args.item, "Item to update (cpi/repo)").lower()
        if item == "cpi":
            value = _prompt_if_missing(args.value, "Published All-India Combined headline CPI (% YoY)")
            period = _prompt_if_missing(args.period, "Reference month (YYYY-MM or Month YYYY)")
            status = _prompt_if_missing(args.status, "Release status (final/provisional)", default="final")
            as_of = args.as_of
            eff_date = None
        elif item == "repo":
            value = _prompt_if_missing(args.value, "Official RBI Policy Repo Rate (% p.a.)")
            period = _prompt_if_missing(args.period, "MPC period (e.g. December 2026 MPC)")
            as_of = _prompt_if_missing(args.as_of, "Statement date asOf (YYYY-MM-DD)")
            eff_in = _prompt_if_missing(args.effective_date, "Effective date (YYYY-MM-DD, optional)", default="")
            eff_date = eff_in or None
            status = "final"
        else:
            raise ud.DataValidationError(f"item: expected 'cpi' or 'repo', got {item!r}")

        updated, diff_out = apply_manual_entry(
            args.path,
            item=item,
            value_raw=value,
            period_raw=period,
            base_year=args.base_year,
            status=status,
            as_of_raw=as_of,
            effective_date_raw=eff_date,
            source_url=args.source_url,
            dry_run=args.dry_run,
        )
        if args.dry_run:
            print(diff_out)
            return 0

        if item == "cpi":
            c = updated["cpiInflation"]
            print(
                f"OK: updated CPI in {args.path} -> {c['value']}% YoY | "
                f"{c['referencePeriod']} | asOf={c['asOf']} | stale={c['stale']}"
            )
        else:
            r = updated["rbiRepoRate"]
            print(
                f"OK: updated rbiRepoRate in {args.path} -> {r['value']}% p.a. | "
                f"{r['referencePeriod']} | effectiveDate={r['effectiveDate']} | "
                f"asOf={r['asOf']} | stale={r['stale']}"
            )
        return 0
    except (EOFError, OSError, ud.DataValidationError, ValueError) as exc:
        print(
            f"ERROR: set_manual failed — previous {args.path} kept unchanged: {exc}",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
