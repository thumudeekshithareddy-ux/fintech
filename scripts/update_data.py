#!/usr/bin/env python3
"""Fetch and validate official MoSPI CPI inflation into data/market.json.

Source (no API key, at most 1 HTTP request per run):
  - MoSPI CPI API: https://api.mospi.gov.in/api/cpi/getCPIIndex?Sector=3&State_code=0&Format=JSON

RBI Policy Repo Rate is NOT fetched or parsed by this script.
  - A separate workflow (.github/workflows/check-rbi-mpc.yml) watches
    https://rbi.org.in/pressreleases_rss.xml and opens a GitHub issue.
  - A person edits rbiRepoRate in data/market.json; this script preserves
    and validates it and updates its stale flag.

Usage:
  python3 scripts/update_data.py                 # fetch CPI, validate, atomically update
  python3 scripts/update_data.py --dry-run       # fetch CPI, validate, print diff, write nothing
  python3 scripts/update_data.py --dry-run --cpi-url https://... # test override (dry-run only)
  python3 scripts/update_data.py --dry-run --dry-run-output /tmp/market.json # save would-be JSON
  python3 scripts/update_data.py --validate-only # validate existing data/market.json only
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
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

USER_AGENT = (
    "FutureBuddy-Kairo-DataUpdater/1.0 "
    "(+https://github.com/thumudeekshithareddy-ux/fintech; static planning tool)"
)
REQUEST_TIMEOUT_SECONDS = 15

MOSPI_CPI_URL = (
    "https://api.mospi.gov.in/api/cpi/getCPIIndex"
    "?Sector=3&State_code=0&Format=JSON"
)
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
    "cpiInflation": {"mospi.gov.in", "esankhyiki.mospi.gov.in", "api.mospi.gov.in", "pib.gov.in"},
    "rbiRepoRate": {"rbi.org.in", "www.rbi.org.in", "data.rbi.org.in"},
}


class DataValidationError(ValueError):
    """Raised when fetched or existing market.json data fails validation."""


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


def _redact_secret(text: str) -> str:
    """Redact the runtime MOSPI_API_TOKEN value from logs or errors if present."""
    token = os.environ.get("MOSPI_API_TOKEN", "").strip()
    if token and token in text:
        return text.replace(token, "[REDACTED]")
    return text


def _is_mospi_api_url(url: str) -> bool:
    match = re.match(r"^https://([^/:?#]+)", url.lower())
    if not match:
        return False
    host = match.group(1)
    return host == "api.mospi.gov.in" or host.endswith(".mospi.gov.in")


def _http_get_text(url: str) -> str:
    """Perform exactly one HTTPS GET with timeout and descriptive User-Agent.

    Sends MOSPI_API_TOKEN as a Bearer header only if the env var is non-empty
    and the target host is *.mospi.gov.in. Never logs the token.
    """
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    token = os.environ.get("MOSPI_API_TOKEN", "").strip()
    if token and _is_mospi_api_url(url):
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, method="GET", headers=headers)
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
        status = getattr(resp, "status", 200)
        if status < 200 or status >= 300:
            raise RuntimeError(f"HTTP {status} from {url}")
        charset = resp.headers.get_content_charset() or "utf-8"
        raw = resp.read()
    return raw.decode(charset, errors="replace")


def _norm_key(key: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", key.lower())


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
    """Parse MoSPI getCPIIndex JSON and read published YoY Inflation (%) directly.

    Never computes year-on-year inflation from index values, and never mixes
    series across the February 2026 base-year revision (2012=100 -> 2024=100).
    """
    try:
        payload = json.loads(payload_text)
    except json.JSONDecodeError as exc:
        raise DataValidationError(f"MoSPI CPI response is not valid JSON: {exc}") from exc

    rows = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(rows, list) or not rows:
        raise DataValidationError("MoSPI CPI response contains no data rows")

    parsed_rows: List[Dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        norm = {_norm_key(str(k)): v for k, v in row.items()}

        # Filter to All-India Combined General Index when those fields exist.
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
        # Strict documented MoSPI field names only (fail loudly if renamed).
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

        base_year = str(_extract_field(norm, ("baseyear", "series")) or "unspecified").strip()
        parsed_rows.append(
            {
                "year": year,
                "month": month,
                "inflation": round(infl, 2),
                "base_year": base_year,
            }
        )

    if not parsed_rows:
        raise DataValidationError(
            "No All-India Combined headline CPI rows with published Inflation (%) found in MoSPI payload"
        )

    # Pick the latest month strictly by (year, month, base_year) without cross-series math.
    latest = max(parsed_rows, key=lambda r: (r["year"], r["month"], r["base_year"]))
    active_base = latest["base_year"]

    month_end = dt.date(
        latest["year"],
        latest["month"],
        calendar.monthrange(latest["year"], latest["month"])[1],
    )
    month_label = month_end.strftime("%B %Y")
    base_note = (
        f"Base {active_base}"
        if active_base and active_base != "unspecified"
        else "base year unspecified"
    )
    ref_period = f"{month_label} ({base_note}, All-India Combined)"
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


def build_preserved_repo_entry(previous: Optional[Dict[str, Any]], now: dt.datetime) -> Dict[str, Any]:
    """Preserve the human-maintained rbiRepoRate entry and recompute its stale flag."""
    if previous and isinstance(previous.get("rbiRepoRate"), dict):
        entry = dict(previous["rbiRepoRate"])
        entry["stale"] = compute_repo_stale(entry.get("fetchedAt"), now)
        return entry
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


def validate_market_data(
    candidate: Dict[str, Any],
    previous: Optional[Dict[str, Any]] = None,
    *,
    now: Optional[dt.datetime] = None,
    allow_null_cpi: bool = False,
    allow_null_repo: bool = True,
) -> None:
    """Validate structure, ranges, URLs, ISO dates, and non-regression vs previous."""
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

        if key == "rbiRepoRate":
            if "effectiveDate" not in item:
                raise DataValidationError("rbiRepoRate.effectiveDate: missing required key")
            eff_raw = item["effectiveDate"]
            new_eff: Optional[dt.date] = None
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
    cpi_fetcher: Callable[[str], str] = _http_get_text,
    cpi_url: str = MOSPI_CPI_URL,
    now: Optional[dt.datetime] = None,
    dry_run: bool = False,
    dry_run_output: Optional[Path] = None,
) -> Tuple[Dict[str, Any], str]:
    """Fetch MoSPI CPI (1 request), preserve manual RBI repo rate, validate, and optionally save."""
    if dry_run_output is not None and not dry_run:
        raise DataValidationError("--dry-run-output can only be used together with --dry-run")
    if cpi_url != MOSPI_CPI_URL and not dry_run:
        raise DataValidationError("--cpi-url can only be used together with --dry-run")
    if dry_run_output is not None and dry_run_output.resolve() == path.resolve():
        raise DataValidationError("--dry-run-output must be a different path than --path")

    current_now = (now or utc_now()).astimezone(dt.timezone.utc)
    previous, previous_text = load_json_file(path)

    # Exactly one HTTP request per run (MoSPI CPI only; RBI repo rate is manual).
    cpi_raw = cpi_fetcher(cpi_url)
    cpi_entry = parse_mospi_cpi_payload(cpi_raw, current_now)
    repo_entry = build_preserved_repo_entry(previous, current_now)

    candidate: Dict[str, Any] = {
        "schemaVersion": 1,
        "cpiInflation": cpi_entry,
        "rbiRepoRate": repo_entry,
    }

    validate_market_data(
        candidate,
        previous=previous,
        now=current_now,
        allow_null_cpi=False,
        allow_null_repo=True,
    )
    candidate_text = serialize_market_json(candidate)

    if dry_run:
        if dry_run_output is not None:
            atomic_write_json(dry_run_output, candidate)
        return candidate, _redact_secret(format_dry_run_diff(previous_text, candidate_text, path))

    atomic_write_json(path, candidate)
    return candidate, ""


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Update and validate data/market.json (MoSPI CPI only)")
    parser.add_argument(
        "--path",
        type=Path,
        default=DEFAULT_MARKET_PATH,
        help="Path to market.json (default: data/market.json)",
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate existing market.json without making network requests",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Fetch and validate, print what would change, and write nothing to --path",
    )
    parser.add_argument(
        "--dry-run-output",
        type=Path,
        default=None,
        help="Optional path to write the would-be JSON artifact (requires --dry-run)",
    )
    parser.add_argument(
        "--cpi-url",
        type=str,
        default=None,
        help="Test override URL for MoSPI CPI fetch (requires --dry-run)",
    )
    parser.add_argument(
        "--cpi-fixture",
        type=Path,
        default=None,
        help="Read MoSPI CPI payload from a local JSON file instead of HTTP (for testing)",
    )
    args = parser.parse_args(argv)

    try:
        if args.cpi_url is not None and not args.dry_run:
            raise DataValidationError("--cpi-url can only be used together with --dry-run")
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

        fetcher: Callable[[str], str] = _http_get_text
        if args.cpi_fixture is not None:
            fixture_path = args.cpi_fixture
            fetcher = lambda _url: fixture_path.read_text(encoding="utf-8")

        target_url = args.cpi_url if args.cpi_url is not None else MOSPI_CPI_URL
        updated, diff_out = run_update(
            args.path,
            cpi_fetcher=fetcher,
            cpi_url=target_url,
            dry_run=args.dry_run,
            dry_run_output=args.dry_run_output,
        )
        if args.dry_run:
            print(diff_out)
            if args.dry_run_output is not None:
                print(f"DRY RUN: wrote candidate JSON artifact to {args.dry_run_output} (did not touch {args.path}).")
            return 0

        print(
            f"OK: updated {args.path} | "
            f"CPI={updated['cpiInflation']['value']}% ({updated['cpiInflation']['asOf']}, stale={updated['cpiInflation']['stale']}) | "
            f"Repo={updated['rbiRepoRate']['value']} (manual, stale={updated['rbiRepoRate']['stale']})"
        )
        return 0
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        RuntimeError,
        DataValidationError,
        json.JSONDecodeError,
    ) as exc:
        safe_err = _redact_secret(str(exc))
        print(
            f"ERROR: update_data failed — previous {args.path} kept unchanged: {safe_err}",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
