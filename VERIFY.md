# Manual Verification Guide (`VERIFY.md`)

Use this checklist to verify every field in [data/market.json](data/market.json) by hand against official Indian government and central bank publications before enabling automated schedules. **No real market values are filled in here.** (Outputs pasted in Section 4 come only from running [scripts/update_data.py](scripts/update_data.py) against synthetic test fixtures in `scripts/fixtures/`.)

**Manual-only data sourcing (MoSPI API NOT used):**
* **CPI inflation (`cpiInflation`) is entered manually** from the official monthly MoSPI/PIB press release (`Base 2024=100`, All-India Combined, General/Headline YoY %).
* **Why `getCPIIndex` was removed:** the official Swagger spec (`swagger_user_cpi.yaml` v1.0.11) accepts only `base_year` **`2012`** and **`2010`** — the legacy series that ended in December 2025. Neither [scripts/update_data.py](scripts/update_data.py) nor [.github/workflows/update-data.yml](.github/workflows/update-data.yml) calls `api.mospi.gov.in`.
* **Future API reference (if MoSPI adds `2024=100` later):** the documented query parameter names in `swagger_user_cpi.yaml` are **`year`**, **`month_code`**, **`state_code`**, **`group_code`**, **`subgroup_code`**, and **`sector_code`** *(not `Sector` or `State_code`)*.
* **RBI Policy Repo Rate (`rbiRepoRate`) is also entered manually** from RBI DBIE / the latest MPC Monetary Policy Statement. Only [.github/workflows/check-rbi-mpc.yml](.github/workflows/check-rbi-mpc.yml) contacts RBI (`https://rbi.org.in/pressreleases_rss.xml`) and it only opens GitHub issues.

**Schema comparison vs. real [data/market.json](data/market.json) and [scripts/update_data.py](scripts/update_data.py):**
* **Root keys (3):** `schemaVersion`, `cpiInflation`, `rbiRepoRate`.
* **`cpiInflation` keys (10):** `value`, `unit`, `referencePeriod`, `asOf`, `fetchedAt`, `sourceName`, `sourceUrl`, `stale`, `licence`, `attributionText`.
* **`rbiRepoRate` keys (11):** `value`, `unit`, `referencePeriod`, `effectiveDate`, `asOf`, `fetchedAt`, `sourceName`, `sourceUrl`, `stale`, `licence`, `attributionText`.
* **Fields confirmed NOT to exist in `data/market.json`:** `repoRate` (real key is `rbiRepoRate`), `cpiInflation.effectiveDate` (`effectiveDate` exists on `rbiRepoRate` only), and `cpiInflation.twelveMonthAvg` (removed).
* **Real CLI flags in [scripts/update_data.py](scripts/update_data.py):** `--path`, `--validate-only`, `--dry-run`, `--dry-run-output`, `--cpi-fixture` *(zero network calls; `--cpi-url` removed with the HTTP fetcher)*.

---

## 1. Official Pages

| Source | Start here | What to find |
| --- | --- | --- |
| MoSPI eSankhyiki (data portal) | `https://esankhyiki.mospi.gov.in/` | The CPI section: All-India Combined headline inflation, **base year `2024=100`**, reference month |
| MoSPI main site & PIB | `https://www.mospi.gov.in/` and `https://pib.gov.in/` | Monthly *"All-India Consumer Price Index (General)"* press release (around the 12th of each month) — **primary manual CPI source** |
| RBI Press Releases RSS feed | `https://rbi.org.in/pressreleases_rss.xml` | Alert-only feed watched by [.github/workflows/check-rbi-mpc.yml](.github/workflows/check-rbi-mpc.yml); never modifies `data/market.json` |
| RBI data portal (DBIE) | `https://data.rbi.org.in/DBIE/#/dbie/home` | *Financial Market → Interest Rates* / Policy Rates table for **Policy Repo Rate** (% p.a.) |
| RBI Disclaimer / reuse terms | `https://www.rbi.org.in/Scripts/Disclaimer.aspx` | Exact wording for reproduction and attribution |
| data.gov.in (GODL-India) | `https://data.gov.in/` | Exact Government Open Data License - India (GODL) wording |

---

## 2. Field-by-Field Check (Matches Real `data/market.json`)

### Root Field

| Field | Where to confirm | What a correct value looks like | What a wrong value looks like |
| --- | --- | --- | --- |
| `schemaVersion` | Local schema in [scripts/update_data.py](scripts/update_data.py) (`validate_market_data`) | Integer `1` | Any other number, string, or missing key (fails validation). |

### `cpiInflation` (Manual Entry — Base `2024=100`, All-India Combined Headline CPI, YoY — 10 real keys)

| Field | Official page name & exact URL | Where on the page to look | What a correct value looks like | What a stale or wrong value looks like |
| --- | --- | --- | --- | --- |
| `value` | **MoSPI** (`https://www.mospi.gov.in/`), **eSankhyiki** (`https://esankhyiki.mospi.gov.in/`), or **PIB** (`https://pib.gov.in/`) | All-India → **Combined** → **General / Headline** → published year-on-year **Inflation (%)** | Finite number in `[-5, 20]`, matching published YoY % (rounded to 2 decimals) | `null` (not yet entered), outside `[-5, 20]`, index points (`> 100`), Rural/Urban/Food-only figure, or derived across `2012=100` → `2024=100` |
| `unit` | Schema contract ([scripts/update_data.py](scripts/update_data.py)) | `validate_market_data` | Exact string `"% YoY"` | `"%"`, `"% p.a."`, `"index"`, or empty (fails validation) |
| `referencePeriod` | Official monthly **MoSPI/PIB press release** | Release headline showing month, year, and **Base `2024=100`** | `"<Month> <YYYY> (Base 2024=100, All-India Combined)"` | Contains `2012` or `2010` (`legacy series` — **rejected**), missing `2024` when `value` is set (**rejected**), or older than latest release |
| `asOf` | Official monthly **MoSPI/PIB press release** | Last calendar day of the reference month | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `asOf` | `null` (once set), non-ISO format, invalid date (`2026-02-30`), future date, or older than previous `asOf` (rejected) |
| `fetchedAt` | Human verification timestamp (UTC) | UTC timestamp when you verified the release and updated `data/market.json` | Strict ISO-8601 UTC timestamp `YYYY-MM-DDTHH:MM:SSZ`, not in the future, `>=` previous `fetchedAt` | `null` (once set), missing `Z`, non-UTC offset, or older than previous `fetchedAt` (rejected) |
| `sourceName` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) | Official publisher title | Non-empty string: `"MoSPI (eSankhyiki)"` | Blog, news site, aggregator, or blank |
| `sourceUrl` | **MoSPI / PIB** | Address bar (allowed hosts: `mospi.gov.in`, `esankhyiki.mospi.gov.in`, `pib.gov.in` over `https://`) | `"https://esankhyiki.mospi.gov.in/"` (or the official `mospi.gov.in` / `pib.gov.in` release URL) | `http://`, 404, `api.mospi.gov.in` (no longer allowlisted), or any non-official domain (rejected) |
| `stale` | Computed by `compute_cpi_stale` in [scripts/update_data.py](scripts/update_data.py) | Compare `today (UTC)` minus last day of `referencePeriod` (falls back to `asOf`) | Boolean `false` when `age <= 75` days; `true` when `age > 75` days or `asOf` is `null` | Non-boolean, or `false` when reference month ended `> 75` days ago or `asOf` is `null` |
| `licence` | **data.gov.in** (`https://data.gov.in/`) & **MoSPI** (`https://www.mospi.gov.in/`) | Footer links: *GODL-India* and *Copyright Policy* | Non-empty string matching verified licence wording | Blank, claims no attribution needed, or implies MoSPI endorsement |
| `attributionText` | **MoSPI** (`https://www.mospi.gov.in/`) & **data.gov.in** (`https://data.gov.in/`) | Required source credit displayed beside the figure | Non-empty string crediting MoSPI and All-India Combined CPI, no endorsement implied | Blank, missing publisher name, or containing any token/secret pattern (rejected) |

### `rbiRepoRate` (Manual Entry — 11 real keys; real key is `rbiRepoRate`, not `repoRate`)

| Field | Official page name & exact URL | Where on the page to look | What a correct value looks like | What a stale or wrong value looks like |
| --- | --- | --- | --- | --- |
| `value` | **RBI DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) or linked **MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml`) | Row/line labelled **Policy Repo Rate** (not Reverse Repo, SDF, MSF, Bank Rate, CRR, or SLR) | Finite number in `[0, 15]` (% p.a.), matching latest MPC resolution | `null` (not yet entered), outside `[0, 15]`, wrong policy rate, or taken from a news/aggregator site |
| `unit` | Schema contract ([scripts/update_data.py](scripts/update_data.py)) | `validate_market_data` | Exact string `"% p.a."` | `"%"`, `"% YoY"`, `"bps"`, or empty (fails validation) |
| `referencePeriod` | Linked **RBI MPC Press Release** / **DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Statement date / meeting month in heading | Non-empty string, e.g., `"<Month> <YYYY> MPC (manual update)"` | `"Not yet entered..."`, blank, or referencing an older MPC meeting |
| `effectiveDate` | Linked **RBI MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml` → item `<link>`) | Phrase *"with immediate effect"* or stated effective date | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `effectiveDate` (nullable if unset) | Missing key, invalid calendar date, future date, or older than previous `effectiveDate` (rejected) |
| `asOf` | Linked **RBI MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml` → item `<link>`) | Press release publication / statement date | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `asOf` | `null` (once set), non-ISO format, future date, or older than previous `asOf` (rejected) |
| `fetchedAt` | Human verification timestamp (UTC) | UTC timestamp when verifying against RBI | Strict ISO-8601 UTC timestamp `YYYY-MM-DDTHH:MM:SSZ`, not in the future, `>=` previous `fetchedAt` | `null` (once set), missing `Z`, non-UTC offset, or older than previous `fetchedAt` (rejected) |
| `sourceName` | **Reserve Bank of India** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Official institution title | `"Reserve Bank of India (RBI)"` | Third-party aggregator name or blank |
| `sourceUrl` | **RBI DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Address bar (allowed hosts: `rbi.org.in`, `www.rbi.org.in`, `data.rbi.org.in` over `https://`) | `"https://data.rbi.org.in/DBIE/#/dbie/home"` (or exact `https://www.rbi.org.in/...` release URL) | `http://`, 404, or any non-RBI domain (rejected) |
| `stale` | Computed by `compute_repo_stale` in [scripts/update_data.py](scripts/update_data.py) | Compare `now (UTC)` minus `fetchedAt` | Boolean `false` when `fetchedAt` is `<= 10` days old; `true` when `> 10` days old or `null` | Non-boolean, or `false` when `fetchedAt` is `> 10` days old or `null` |
| `licence` | **RBI Website Disclaimer** (`https://www.rbi.org.in/Scripts/Disclaimer.aspx`) | Copyright / reproduction paragraph | Non-empty string matching verified disclaimer terms | Blank or implying RBI endorsement |
| `attributionText` | **RBI Website Disclaimer** (`https://www.rbi.org.in/Scripts/Disclaimer.aspx`) | Shown directly beside the rate on the site | Non-empty string attributing Reserve Bank of India (RBI), accurate and unmodified | Blank, missing RBI name, or containing any token/secret pattern (rejected) |

If two RBI pages ever disagree on the Policy Repo Rate, stop and do not update `data/market.json`; treat the latest official Monetary Policy Statement as the reference and investigate why the other page differs.

---

## 3. Page Checks (`futurebuddy-landing.html`)

* [ ] Card shows the same `value`, `asOf` (plus `effectiveDate` for `rbiRepoRate` when set), and `sourceName` as `data/market.json`.
* [ ] `attributionText` appears beside each figure.
* [ ] With no file (e.g., `file://`), `null` values, or stale data, `#inflationSourceNote` shows `"default assumption (6%)"`.
* [ ] `#goalInflation` stays editable (`4–8%`), and the **"Use latest CPI"** button appears **only** when `cpiInflation.stale === false` and `cpiInflation.value` is a finite number, updating the field only when clicked.
* [ ] No named funds, share prices, or scheme-level data appear anywhere.
* [ ] Layout has no horizontal overflow at `320px` width (Chrome DevTools device toolbar).

---

## 4. Failure Tests & Exact Actual Outputs

**Commands to run the tests and offline validation:**
```bash
# Run all 19 offline unit & fixture tests (exit 0)
python3 scripts/test_update_data.py

# Validate current data/market.json without modifying it (exit 0)
python3 scripts/update_data.py --validate-only
```
Actual outputs:
```text
Ran 19 tests in 0.313s
OK
EXIT=0
```
```text
OK: /Users/deekshithareddy/fintechr/data/market.json passed validation.
EXIT=0
```

### Actual `--dry-run` / CLI Results Table

| # | Test | Exact command | Exit code | Actual output (verbatim) |
| --- | --- | --- | --- | --- |
| F1 | Normal `2024=100` fixture (control) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/normal.json` | `0` | `DRY RUN: proposed changes (nothing written):` showing diff `value: null -> 4.92`, `referencePeriod -> "November 2026 (Base 2024=100, All-India Combined)"`, `asOf -> "2026-11-30"`, `stale: true -> false`. File unchanged. |
| F2 | Unfiltered legacy `2012` payload | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/cpi_legacy_unfiltered.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: No All-India Combined headline CPI rows with published Inflation (%) found (legacy series baseyear 2012/2010 rejected)` |
| F3 | `"No Data Found"` API response | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/cpi_no_data_found.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: CPI payload contains no data rows (No Data Found)` |
| F4 | Missing inflation field | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/missing_field.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: No All-India Combined headline CPI rows with published Inflation (%) found` |
| F5 | Renamed inflation field (`headline_yoy_pct`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/renamed_field.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: No All-India Combined headline CPI rows with published Inflation (%) found` |
| F6 | Empty response (`{"data": []}`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/empty_response.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: CPI payload contains no data rows` |
| F7 | CPI out of range (`24.5`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/out_of_range.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: cpiInflation.value: value 24.5 is outside allowed range [-5.0, 20.0]` |
| F8 | Non-`2024` `baseyear` rows (`"2012"`, `"2010"`, `"2012=100"`, `"2018"`, `None`) and legacy `market.json` `referencePeriod` | Covered by `test_non_2024_baseyear_rows_always_rejected` and `test_market_json_rejects_legacy_or_missing_2024_base_year` in `python3 scripts/test_update_data.py` | `0` (suite) | Raises `DataValidationError` for every non-`"2024"` row and rejects legacy `2012`/`2010` or missing `2024` in `market.json`. |
| F9 | Repo rate out of range (`-0.1`, `15.1`), `effectiveDate`, stale dates, & zero network calls | Covered by `test_repo_rate_out_of_range_rejected`, `test_repo_effective_date_validation`, `test_stale_date_marks_stale_and_rejects_regression`, `test_refresh_stale_flags_without_fixture`, and `test_no_network_api_call_or_rbi_parser_remains` | `0` (suite) | Rejects out-of-range repo rates, invalid/missing/future/older `effectiveDate`, older `asOf`, and verifies zero `getCPIIndex`/`urllib` code remains. |
| F10 | Secret guard & disallowed host | Covered by `test_secret_and_disallowed_host_rejected` and `test_no_secret_in_output_or_validate_only` | `0` (suite) | Rejects JWT/`Bearer`/secret patterns and non-allowlisted hosts; prints no secrets. |

---

## 5. Workflow Checks (GitHub Actions)

* [ ] [.github/workflows/update-data.yml](.github/workflows/update-data.yml) makes **zero network API calls** and uses **zero secrets** (`MOSPI_API_TOKEN` removed).
* [ ] First run uses **Run workflow** with `dry_run` ticked (`default: true`): runs `test_update_data.py` + `--dry-run`, uploads **`market-data-dry-run`** artifact (7-day retention), makes no commit.
* [ ] A run with `dry_run` unticked commits **only if `data/market.json` changed** (e.g., stale flag flipped), with message `data: refresh stale flags in data/market.json`.
* [ ] Every action is pinned to a full 40-char commit SHA.
* [ ] The `schedule:` block stays commented out until manual entries are verified and signed off below.

---

## 6. Sign-Off

| Item | Checked value on official page | Page URL | Date and time I checked | Matches? |
| --- | --- | --- | --- | --- |
| CPI inflation (`Base 2024=100`) | | | | |
| CPI reference month | | | | |
| Repo rate | | | | |
| Repo rate effective date | | | | |
| Licence and attribution wording | | | | |

Only turn on the schedule after every line above is checked and every "Matches?" cell says yes.
