#!/usr/bin/env python3
"""Validate data/market.json and refresh stale flags (zero network calls).

BOTH CPI inflation and the RBI Policy Repo Rate are entered manually from
official publications:
  - CPI inflation: monthly MoSPI/PIB press release (Base 2024=100, All-India Combined).
    The MoSPI API (swagger_user_cpi.yaml v1.0.11) is NOT called because it accepts
    only legacy base_year values "2012" and "2010" (ended December 2025).
  - RBI Policy Repo Rate: official RBI DBIE / MPC press release.
    A separate workflow (.github/workflows/check-rbi-mpc.yml) watches
    https://rbi.org.in/pressreleases_rss.xml and opens a GitHub issue for review.

Usage:
  python3 scripts/update_data.py                                   # validate & refresh stale flags
  python3 scripts/update_data.py --validate-only                   # validate existing file without writing
  python3 scripts/update_data.py --dry-run                         # print proposed diff, write nothing
  python3 scripts/update_data.py --dry-run --cpi-fixture PATH      # test offline parser on a saved JSON fixture
"""

from __future__ import annotations

import argparse
import calendar
import datetime as dt
import difflib
import json
import math
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

MOSPI_PUBLIC_SOURCE_URL = "https://esankhyiki.mospi.gov.in/"
MOSPI_SOURCE_NAME = "MoSPI (eSankhyiki)"
MOSPI_LICENCE = "GODL-India (verify exact wording on data.gov.in / mospi.gov.in)"
MOSPI_ATTRIBUTION = (
    "Source: Ministry of Statistics and Programme Implementation (MoSPI), "
    "All-India Combined CPI."
)

RBI_PUBLIC_SOURCE_URL = "https://data.rbi.org.in/DBIE/#/dbie/home"
RBI_SOURCE_NAME = "Reserve Bank of India (RBI)"
RBI_LICENCE = (
    "RBI Website Disclaimer — accurate reproduction without modification "
    "with appropriate acknowledgement."
)
RBI_ATTRIBUTION = (
    "Source: Reserve Bank of India (RBI). Reproduced without modification "
    "for informational context."
)

ACTIVE_CPI_BASE_YEAR = "2024"
LEGACY_CPI_BASE_YEARS = {"2012", "2010"}

CPI_MIN = -5.0
CPI_MAX = 20.0
CPI_STALE_DAYS = 75

REPO_MIN = 0.0
REPO_MAX = 15.0
REPO_STALE_DAYS = 10

DEFAULT_MARKET_PATH = Path(__file__).resolve().parent.parent / "data" / "market.json"

MONTH_NAMES = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

SECRET_PATTERNS = [
    re.compile(r"MOSPI_API_TOKEN", re.IGNORECASE),
    re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{10,}", re.IGNORECASE),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\."),
]

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ISO_UTC_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

REQUIRED_ITEM_KEYS = (
    "value",
    "unit",
    "referencePeriod",
    "asOf",
    "fetchedAt",
    "sourceName",
    "sourceUrl",
    "stale",
    "licence",
    "attributionText",
)

ALLOWED_HOSTS = {
    "cpiInflation": {"mospi.gov.in", "esankhyiki.mospi.gov.in", "pib.gov.in"},
    "rbiRepoRate": {"rbi.org.in", "www.rbi.org.in", "data.rbi.org.in"},
}


class DataValidationError(ValueError):
    """Raised when market.json data or an offline fixture payload fails validation."""


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def format_iso_utc(ts: dt.datetime) -> str:
    return ts.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso_date(raw: Any, field: str) -> dt.date:
    if not isinstance(raw, str) or not ISO_DATE_RE.match(raw):
        raise DataValidationError(f"{field}: expected ISO date YYYY-MM-DD, got {raw!r}")
    try:
        return dt.date.fromisoformat(raw)
    except ValueError as exc:
        raise DataValidationError(f"{field}: invalid calendar date {raw!r}") from exc


def parse_iso_utc(raw: Any, field: str) -> dt.datetime:
    if not isinstance(raw, str) or not ISO_UTC_TS_RE.match(raw):
        raise DataValidationError(
            f"{field}: expected ISO UTC timestamp YYYY-MM-DDTHH:MM:SSZ, got {raw!r}"
        )
    try:
        return dt.datetime.strptime(raw, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except ValueError as exc:
        raise DataValidationError(f"{field}: invalid timestamp {raw!r}") from exc


def parse_reference_month_end(reference_period: Any, fallback_as_of: Optional[str]) -> Optional[dt.date]:
    """Return the last calendar day of the reference month if parseable."""
    if isinstance(reference_period, str):
        text = reference_period.strip()
        m_iso = re.search(r"\b(\d{4})-(\d{2})\b", text)
        if m_iso:
            year, month = int(m_iso.group(1)), int(m_iso.group(2))
            if 1 <= month <= 12:
                return dt.date(year, month, calendar.monthrange(year, month)[1])
        m_name = re.search(
            r"\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|"
            r"Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
            r"[\s\-]+(\d{4})\b",
            text,
            re.IGNORECASE,
        )
        if m_name:
            month = MONTH_NAMES[m_name.group(1).lower()]
            year = int(m_name.group(2))
            return dt.date(year, month, calendar.monthrange(year, month)[1])
    if isinstance(fallback_as_of, str) and ISO_DATE_RE.match(fallback_as_of):
        try:
            d = dt.date.fromisoformat(fallback_as_of)
            return dt.date(d.year, d.month, calendar.monthrange(d.year, d.month)[1])
        except ValueError:
            return None
    return None


def compute_cpi_stale(reference_period: Any, as_of: Optional[str], now: dt.datetime) -> bool:
    if not as_of:
        return True
    month_end = parse_reference_month_end(reference_period, as_of)
    if month_end is None:
        return True
    age_days = (now.astimezone(dt.timezone.utc).date() - month_end).days
    return age_days > CPI_STALE_DAYS


def compute_repo_stale(fetched_at: Optional[str], now: dt.datetime) -> bool:
    if not fetched_at:
        return True
    try:
        ts = parse_iso_utc(fetched_at, "rbiRepoRate.fetchedAt")
    except DataValidationError:
        return True
    return (now.astimezone(dt.timezone.utc) - ts).total_seconds() > REPO_STALE_DAYS * 86400


def _norm_key(key: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", key.lower())


def _norm_base_year(raw: Any) -> str:
    text = str(raw or "").strip()
    return re.sub(r"=100$", "", text)


def _extract_field(norm_row: Dict[str, Any], candidates: Tuple[str, ...]) -> Any:
    for c in candidates:
        if c in norm_row and norm_row[c] not in (None, ""):
            return norm_row[c]
    return None


def _parse_month_num(raw: Any) -> Optional[int]:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        m = int(raw)
        return m if 1 <= m <= 12 else None
    text = str(raw).strip().lower()
    if text.isdigit():
        m = int(text)
        return m if 1 <= m <= 12 else None
    return MONTH_NAMES.get(text)


def parse_mospi_cpi_payload(payload_text: str, now: dt.datetime) -> Dict[str, Any]:
    """Offline parser for saved CPI JSON fixtures.

    Strictly rejects any payload containing a baseyear other than "2024"
    (including legacy "2012" and "2010" series) and never makes HTTP calls.
    """
    try:
        payload = json.loads(payload_text)
    except json.JSONDecodeError as exc:
        raise DataValidationError(f"CPI payload is not valid JSON: {exc}") from exc

    rows = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(rows, list) or not rows:
        msg = payload.get("msg") if isinstance(payload, dict) else None
        if msg:
            raise DataValidationError(f"CPI payload contains no data rows ({msg})")
        raise DataValidationError("CPI payload contains no data rows")

    parsed_rows: List[Dict[str, Any]] = []
    saw_legacy_series = False
    for row in rows:
        if not isinstance(row, dict):
            continue
        norm = {_norm_key(str(k)): v for k, v in row.items()}

        base_raw = _extract_field(norm, ("baseyear",))
        base_norm = _norm_base_year(base_raw)
        if base_norm in LEGACY_CPI_BASE_YEARS:
            saw_legacy_series = True
            continue
        if base_norm != ACTIVE_CPI_BASE_YEAR:
            raise DataValidationError(
                f"Rejected CPI row with unsupported baseyear {base_raw!r}; "
                f"only {ACTIVE_CPI_BASE_YEAR!r} is allowed"
            )

        # Filter strictly to All-India Combined General headline rows.
        state = str(_extract_field(norm, ("statename", "state")) or "").strip().lower()
        state_code = str(_extract_field(norm, ("statecode",)) or "").strip()
        if state and state not in ("all india", "all-india", "india") and state_code != "0":
            continue
        sector = str(_extract_field(norm, ("sector", "sectorname")) or "").strip().lower()
        sector_code = str(_extract_field(norm, ("sectorcode",)) or "").strip()
        if sector and "combined" not in sector and sector_code != "3":
            continue
        group = str(
            _extract_field(norm, ("groupname", "group", "division", "description")) or ""
        ).strip().lower()
        subgroup = _extract_field(norm, ("subgroup", "subgroupname", "subgroupcode"))
        if subgroup not in (None, "", "null"):
            continue
        if group and "general" not in group and "all items" not in group and "headline" not in group:
            continue

        year_raw = _extract_field(norm, ("year",))
        month_raw = _extract_field(norm, ("monthcode", "month"))
        infl_raw = _extract_field(norm, ("inflation", "inflationrate"))
        if year_raw is None or month_raw is None or infl_raw is None:
            continue
        try:
            year = int(str(year_raw).strip())
            month = _parse_month_num(month_raw)
            infl = float(str(infl_raw).replace("%", "").strip())
        except (TypeError, ValueError):
            continue
        if month is None or not math.isfinite(infl):
            continue

        parsed_rows.append(
            {
                "year": year,
                "month": month,
                "inflation": round(infl, 2),
                "base_year": ACTIVE_CPI_BASE_YEAR,
            }
        )

    if not parsed_rows:
        if saw_legacy_series:
            raise DataValidationError(
                "No All-India Combined headline CPI rows with published Inflation (%) found "
                "(legacy series baseyear 2012/2010 rejected)"
            )
        raise DataValidationError(
            "No All-India Combined headline CPI rows with published Inflation (%) found"
        )

    latest = max(parsed_rows, key=lambda r: (r["year"], r["month"]))
    month_end = dt.date(
        latest["year"],
        latest["month"],
        calendar.monthrange(latest["year"], latest["month"])[1],
    )
    month_label = month_end.strftime("%B %Y")
    ref_period = f"{month_label} (Base 2024=100, All-India Combined)"
    as_of = month_end.isoformat()
    fetched_at = format_iso_utc(now)

    return {
        "value": latest["inflation"],
        "unit": "% YoY",
        "referencePeriod": ref_period,
        "asOf": as_of,
        "fetchedAt": fetched_at,
        "sourceName": MOSPI_SOURCE_NAME,
        "sourceUrl": MOSPI_PUBLIC_SOURCE_URL,
        "stale": compute_cpi_stale(ref_period, as_of, now),
        "licence": MOSPI_LICENCE,
        "attributionText": MOSPI_ATTRIBUTION,
    }


def build_default_cpi_entry() -> Dict[str, Any]:
    return {
        "value": None,
        "unit": "% YoY",
        "referencePeriod": "Not yet entered (Base 2024=100, All-India Combined; manual from MoSPI release)",
        "asOf": None,
        "fetchedAt": None,
        "sourceName": MOSPI_SOURCE_NAME,
        "sourceUrl": MOSPI_PUBLIC_SOURCE_URL,
        "stale": True,
        "licence": MOSPI_LICENCE,
        "attributionText": MOSPI_ATTRIBUTION,
    }


def build_default_repo_entry() -> Dict[str, Any]:
    return {
        "value": None,
        "unit": "% p.a.",
        "referencePeriod": "Not yet entered (manual update from RBI)",
        "effectiveDate": None,
        "asOf": None,
        "fetchedAt": None,
        "sourceName": RBI_SOURCE_NAME,
        "sourceUrl": RBI_PUBLIC_SOURCE_URL,
        "stale": True,
        "licence": RBI_LICENCE,
        "attributionText": RBI_ATTRIBUTION,
    }


def _check_no_secrets(raw_text: str) -> None:
    for pat in SECRET_PATTERNS:
        if pat.search(raw_text):
            raise DataValidationError(
                f"Potential secret detected in market.json matching {pat.pattern!r}"
            )


def _validate_url(url: Any, field: str, allowed_hosts: set[str]) -> None:
    if not isinstance(url, str) or not url.startswith("https://"):
        raise DataValidationError(f"{field}: must be an https:// URL, got {url!r}")
    match = re.match(r"^https://([^/:?#]+)", url.lower())
    if not match:
        raise DataValidationError(f"{field}: malformed URL {url!r}")
    host = match.group(1)
    if not any(host == h or host.endswith("." + h) for h in allowed_hosts):
        raise DataValidationError(
            f"{field}: host {host!r} is not in approved allowlist {sorted(allowed_hosts)}"
        )


def _validate_number_range(
    val: Any, field: str, min_val: float, max_val: float, allow_null: bool
) -> None:
    if val is None:
        if allow_null:
            return
        raise DataValidationError(f"{field}: value is required and cannot be null")
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val):
        raise DataValidationError(f"{field}: expected finite number, got {val!r}")
    if val < min_val or val > max_val:
        raise DataValidationError(
            f"{field}: value {val} is outside allowed range [{min_val}, {max_val}]"
        )


def _validate_cpi_base_year(item: Dict[str, Any]) -> None:
    ref = str(item.get("referencePeriod") or "")
    # Never allow legacy 2012/2010 CPI series in market.json.
    if re.search(r"\b(?:base\s*)?(2012|2010)(?:=100)?\b", ref, re.IGNORECASE):
        raise DataValidationError(
            f"cpiInflation.referencePeriod: legacy series referenced in {ref!r}; "
            f"only base year {ACTIVE_CPI_BASE_YEAR} is accepted"
        )
    if item.get("value") is not None and not re.search(r"\b2024\b", ref):
        raise DataValidationError(
            f"cpiInflation.referencePeriod: must specify base year {ACTIVE_CPI_BASE_YEAR} "
            f"when value is set, got {ref!r}"
        )


def validate_market_data(
    candidate: Dict[str, Any],
    previous: Optional[Dict[str, Any]] = None,
    *,
    now: Optional[dt.datetime] = None,
    allow_null_cpi: bool = True,
    allow_null_repo: bool = True,
) -> None:
    """Validate structure, ranges, base year, URLs, ISO dates, and non-regression."""
    current_now = (now or utc_now()).astimezone(dt.timezone.utc)
    max_allowed_date = current_now.date() + dt.timedelta(days=1)

    if not isinstance(candidate, dict):
        raise DataValidationError("Root JSON must be an object")
    if candidate.get("schemaVersion") != 1:
        raise DataValidationError(f"schemaVersion must be 1, got {candidate.get('schemaVersion')!r}")

    _check_no_secrets(json.dumps(candidate))

    specs = (
        ("cpiInflation", CPI_MIN, CPI_MAX, "% YoY", allow_null_cpi),
        ("rbiRepoRate", REPO_MIN, REPO_MAX, "% p.a.", allow_null_repo),
    )
    for key, min_v, max_v, expected_unit, allow_null in specs:
        item = candidate.get(key)
        if not isinstance(item, dict):
            raise DataValidationError(f"{key}: must be an object")

        for req_key in REQUIRED_ITEM_KEYS:
            if req_key not in item:
                raise DataValidationError(f"{key}.{req_key}: missing required key")

        _validate_number_range(item["value"], f"{key}.value", min_v, max_v, allow_null=allow_null)

        if item["unit"] != expected_unit:
            raise DataValidationError(
                f"{key}.unit: expected {expected_unit!r}, got {item['unit']!r}"
            )

        for str_key in ("referencePeriod", "sourceName", "licence", "attributionText"):
            val = item[str_key]
            if not isinstance(val, str) or not val.strip():
                raise DataValidationError(f"{key}.{str_key}: must be a non-empty string")

        _validate_url(item["sourceUrl"], f"{key}.sourceUrl", ALLOWED_HOSTS[key])

        if not isinstance(item["stale"], bool):
            raise DataValidationError(f"{key}.stale: must be a boolean")

        if key == "cpiInflation":
            _validate_cpi_base_year(item)

        if key == "rbiRepoRate":
            if "effectiveDate" not in item:
                raise DataValidationError("rbiRepoRate.effectiveDate: missing required key")
            eff_raw = item["effectiveDate"]
            if eff_raw is not None:
                new_eff = parse_iso_date(eff_raw, "rbiRepoRate.effectiveDate")
                if new_eff > max_allowed_date:
                    raise DataValidationError(
                        f"rbiRepoRate.effectiveDate: date {new_eff.isoformat()} is in the future"
                    )
                if previous and isinstance(previous.get("rbiRepoRate"), dict):
                    prev_eff_raw = previous["rbiRepoRate"].get("effectiveDate")
                    if prev_eff_raw is not None:
                        prev_eff = parse_iso_date(prev_eff_raw, "previous.rbiRepoRate.effectiveDate")
                        if new_eff < prev_eff:
                            raise DataValidationError(
                                f"rbiRepoRate.effectiveDate: new date {new_eff.isoformat()} is older than "
                                f"previous date {prev_eff.isoformat()}"
                            )

        new_as_of: Optional[dt.date] = None
        if item["asOf"] is None:
            if not allow_null:
                raise DataValidationError(f"{key}.asOf: required ISO date cannot be null")
        else:
            new_as_of = parse_iso_date(item["asOf"], f"{key}.asOf")
            if new_as_of > max_allowed_date:
                raise DataValidationError(
                    f"{key}.asOf: date {new_as_of.isoformat()} is in the future"
                )

        new_fetched: Optional[dt.datetime] = None
        if item["fetchedAt"] is None:
            if not allow_null:
                raise DataValidationError(f"{key}.fetchedAt: required ISO timestamp cannot be null")
        else:
            new_fetched = parse_iso_utc(item["fetchedAt"], f"{key}.fetchedAt")
            if new_fetched > current_now + dt.timedelta(days=1):
                raise DataValidationError(
                    f"{key}.fetchedAt: timestamp {item['fetchedAt']} is in the future"
                )

        # Reject dates older than the previous saved file.
        if previous and isinstance(previous.get(key), dict):
            prev_item = previous[key]
            prev_as_of_raw = prev_item.get("asOf")
            if prev_as_of_raw is not None and new_as_of is not None:
                prev_as_of = parse_iso_date(prev_as_of_raw, f"previous.{key}.asOf")
                if new_as_of < prev_as_of:
                    raise DataValidationError(
                        f"{key}.asOf: new date {new_as_of.isoformat()} is older than "
                        f"previous date {prev_as_of.isoformat()}"
                    )
            prev_fetched_raw = prev_item.get("fetchedAt")
            if prev_fetched_raw is not None and new_fetched is not None:
                prev_fetched = parse_iso_utc(prev_fetched_raw, f"previous.{key}.fetchedAt")
                if new_fetched < prev_fetched:
                    raise DataValidationError(
                        f"{key}.fetchedAt: new timestamp {item['fetchedAt']} is older than "
                        f"previous timestamp {prev_fetched_raw}"
                    )


def serialize_market_json(data: Dict[str, Any]) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def format_dry_run_diff(previous_text: str, candidate_text: str, path: Path) -> str:
    if previous_text == candidate_text:
        return f"DRY RUN: no changes to {path}."
    diff_lines = list(
        difflib.unified_diff(
            previous_text.splitlines(keepends=True),
            candidate_text.splitlines(keepends=True),
            fromfile=f"{path} (current)",
            tofile=f"{path} (proposed)",
        )
    )
    return "DRY RUN: proposed changes (nothing written):\n" + "".join(diff_lines)


def load_json_file(path: Path) -> Tuple[Optional[Dict[str, Any]], str]:
    if not path.exists():
        return None, ""
    raw = path.read_text(encoding="utf-8")
    _check_no_secrets(raw)
    return json.loads(raw), raw


def atomic_write_json(path: Path, data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    serialized = serialize_market_json(data)
    _check_no_secrets(serialized)
    fd, tmp_name = tempfile.mkstemp(prefix=".market-", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as tmp_file:
            tmp_file.write(serialized)
            tmp_file.flush()
            os.fsync(tmp_file.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def run_update(
    path: Path = DEFAULT_MARKET_PATH,
    *,
    cpi_fixture_text: Optional[str] = None,
    now: Optional[dt.datetime] = None,
    dry_run: bool = False,
    dry_run_output: Optional[Path] = None,
) -> Tuple[Dict[str, Any], str]:
    """Validate market.json and refresh stale flags (zero HTTP requests)."""
    if dry_run_output is not None and not dry_run:
        raise DataValidationError("--dry-run-output can only be used together with --dry-run")
    if dry_run_output is not None and dry_run_output.resolve() == path.resolve():
        raise DataValidationError("--dry-run-output must be a different path than --path")

    current_now = (now or utc_now()).astimezone(dt.timezone.utc)
    previous, previous_text = load_json_file(path)

    if cpi_fixture_text is not None:
        cpi_entry = parse_mospi_cpi_payload(cpi_fixture_text, current_now)
        allow_null_cpi = False
    elif previous and isinstance(previous.get("cpiInflation"), dict):
        cpi_entry = dict(previous["cpiInflation"])
        cpi_entry["stale"] = compute_cpi_stale(
            cpi_entry.get("referencePeriod"), cpi_entry.get("asOf"), current_now
        )
        allow_null_cpi = True
    else:
        cpi_entry = build_default_cpi_entry()
        allow_null_cpi = True

    if previous and isinstance(previous.get("rbiRepoRate"), dict):
        repo_entry = dict(previous["rbiRepoRate"])
        repo_entry["stale"] = compute_repo_stale(repo_entry.get("fetchedAt"), current_now)
    else:
        repo_entry = build_default_repo_entry()

    candidate: Dict[str, Any] = {
        "schemaVersion": 1,
        "cpiInflation": cpi_entry,
        "rbiRepoRate": repo_entry,
    }

    validate_market_data(
        candidate,
        previous=previous,
        now=current_now,
        allow_null_cpi=allow_null_cpi,
        allow_null_repo=True,
    )
    candidate_text = serialize_market_json(candidate)

    if dry_run:
        if dry_run_output is not None:
            atomic_write_json(dry_run_output, candidate)
        return candidate, format_dry_run_diff(previous_text, candidate_text, path)

    atomic_write_json(path, candidate)
    return candidate, ""


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate data/market.json and refresh stale flags (offline, manual CPI & RBI)"
    )
    parser.add_argument(
        "--path",
        type=Path,
        default=DEFAULT_MARKET_PATH,
        help="Path to market.json (default: data/market.json)",
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate existing market.json without modifying it",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and refresh stale flags in memory, print diff, write nothing to --path",
    )
    parser.add_argument(
        "--dry-run-output",
        type=Path,
        default=None,
        help="Optional path to write the would-be JSON artifact (requires --dry-run)",
    )
    parser.add_argument(
        "--cpi-fixture",
        type=Path,
        default=None,
        help="Parse and validate a saved CPI JSON fixture offline (for testing)",
    )
    args = parser.parse_args(argv)

    try:
        if args.dry_run_output is not None and not args.dry_run:
            raise DataValidationError("--dry-run-output can only be used together with --dry-run")

        if args.validate_only:
            data, _ = load_json_file(args.path)
            if data is None:
                raise DataValidationError(f"File not found: {args.path}")
            validate_market_data(
                data,
                previous=None,
                allow_null_cpi=True,
                allow_null_repo=True,
            )
            print(f"OK: {args.path} passed validation.")
            return 0

        fixture_text: Optional[str] = None
        if args.cpi_fixture is not None:
            fixture_text = args.cpi_fixture.read_text(encoding="utf-8")

        updated, diff_out = run_update(
            args.path,
            cpi_fixture_text=fixture_text,
            dry_run=args.dry_run,
            dry_run_output=args.dry_run_output,
        )
        if args.dry_run:
            print(diff_out)
            if args.dry_run_output is not None:
                print(
                    f"DRY RUN: wrote candidate JSON artifact to {args.dry_run_output} "
                    f"(did not touch {args.path})."
                )
            return 0

        print(
            f"OK: validated {args.path} | "
            f"CPI={updated['cpiInflation']['value']} (stale={updated['cpiInflation']['stale']}) | "
            f"Repo={updated['rbiRepoRate']['value']} (stale={updated['rbiRepoRate']['stale']})"
        )
        return 0
    except (OSError, RuntimeError, DataValidationError, json.JSONDecodeError) as exc:
        print(
            f"ERROR: update_data failed — previous {args.path} kept unchanged: {exc}",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
