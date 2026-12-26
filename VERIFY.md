# Manual Verification Guide (`VERIFY.md`)

Use this checklist to verify every field in [data/market.json](data/market.json) by hand against official Indian government and central bank publications before enabling automated schedules. **No real market values are filled in here.** (Outputs pasted in Section 4 come only from running [scripts/update_data.py](scripts/update_data.py) against synthetic test fixtures in `scripts/fixtures/`.)

**Schema comparison vs. real [data/market.json](data/market.json) and [scripts/update_data.py](scripts/update_data.py):**
* **Root keys (3):** `schemaVersion`, `cpiInflation`, `rbiRepoRate`.
* **`cpiInflation` keys (10):** `value`, `unit`, `referencePeriod`, `asOf`, `fetchedAt`, `sourceName`, `sourceUrl`, `stale`, `licence`, `attributionText`.
* **`rbiRepoRate` keys (11):** `value`, `unit`, `referencePeriod`, `effectiveDate`, `asOf`, `fetchedAt`, `sourceName`, `sourceUrl`, `stale`, `licence`, `attributionText`.
* **Fields checked and confirmed NOT to exist in `data/market.json`:**
  * `repoRate` — does **not** exist (real key name is **`rbiRepoRate`**).
  * `cpiInflation.effectiveDate` — does **not** exist (`effectiveDate` exists on **`rbiRepoRate` only**).
  * `cpiInflation.twelveMonthAvg` — does **not** exist (removed).
* **Real CLI flags in [scripts/update_data.py](scripts/update_data.py):** `--path`, `--validate-only`, `--dry-run`, `--dry-run-output`, `--cpi-url`, `--cpi-fixture`.

---

## 1. Official Pages

| Source | Start here | What to find |
| --- | --- | --- |
| MoSPI eSankhyiki (data portal) | `https://esankhyiki.mospi.gov.in/` | The CPI section: All-India Combined headline inflation, base year, reference month |
| MoSPI API (Swagger docs) | `https://api.mospi.gov.in/` | `GET /api/cpi/getCPIIndex?Sector=3&State_code=0&Format=JSON` (unauthenticated Swagger/API calls capped at 10 records) |
| MoSPI main site & PIB | `https://www.mospi.gov.in/` and `https://pib.gov.in/` | Monthly *"All-India Consumer Price Index (General)"* press release (around the 12th of each month) |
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

### `cpiInflation` (All-India Combined Headline CPI, YoY — 10 real keys)

| Field | Official page name & exact URL | Where on the page to look | What a correct value looks like | What a stale or wrong value looks like |
| --- | --- | --- | --- | --- |
| `value` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) or **PIB** (`https://pib.gov.in/`) | All-India → **Combined** → **General / Headline** → published year-on-year **Inflation (%)** | Finite number in `[-5, 20]`, matching published YoY % (rounded to 2 decimals) | `null` (not yet fetched), outside `[-5, 20]`, index points (`> 100`), Rural/Urban/Food-only figure, or computed across the `2012=100` → `2024=100` series revision |
| `unit` | Schema contract ([scripts/update_data.py](scripts/update_data.py)) | `validate_market_data` | Exact string `"% YoY"` | `"%"`, `"% p.a."`, `"index"`, or empty (fails validation) |
| `referencePeriod` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) or **PIB** (`https://pib.gov.in/`) | Release headline / table header showing month, year, and base year | `"<Month> <YYYY> (Base 2024=100, All-India Combined)"` | `"Not yet fetched..."`, older month than latest release, missing base year, or `Base 2012=100` for Jan 2026+ data |
| `asOf` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) / [scripts/update_data.py](scripts/update_data.py) | Last calendar day of the reference month (set automatically by `parse_mospi_cpi_payload`) | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `asOf` | `null`, non-ISO format, invalid date (`2026-02-30`), future date, or older than previous `asOf` (rejected by validator) |
| `fetchedAt` | Script runtime clock (UTC) | Generated automatically by `scripts/update_data.py` | Strict ISO-8601 UTC timestamp `YYYY-MM-DDTHH:MM:SSZ`, not in the future, `>=` previous `fetchedAt` | `null`, missing `Z`, non-UTC offset, or older than previous `fetchedAt` (rejected by validator) |
| `sourceName` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) | Official publisher title | Non-empty string: `"MoSPI (eSankhyiki)"` | Blog, news site, aggregator, or blank |
| `sourceUrl` | **MoSPI eSankhyiki** (`https://esankhyiki.mospi.gov.in/`) | Address bar (allowed hosts: `mospi.gov.in`, `esankhyiki.mospi.gov.in`, `api.mospi.gov.in`, `pib.gov.in` over `https://`) | `"https://esankhyiki.mospi.gov.in/"` | `http://`, 404, redirect to another site, or non-allowlisted domain (rejected by validator) |
| `stale` | Computed by `compute_cpi_stale` in [scripts/update_data.py](scripts/update_data.py) | Compare `today (UTC)` minus last day of `referencePeriod` (falls back to `asOf`) | Boolean `false` when `age <= 75` days; `true` when `age > 75` days or `asOf` is `null` | Non-boolean, or `false` when reference month ended `> 75` days ago or `asOf` is `null` |
| `licence` | **data.gov.in** (`https://data.gov.in/`) & **MoSPI** (`https://www.mospi.gov.in/`) | Footer links: *Government Open Data License - India (GODL)* and *Copyright Policy* | Non-empty string matching verified licence wording | Blank, claims no attribution needed, or implies MoSPI endorsement |
| `attributionText` | **MoSPI** (`https://www.mospi.gov.in/`) & **data.gov.in** (`https://data.gov.in/`) | Required source credit displayed beside the figure | Non-empty string crediting MoSPI and All-India Combined CPI, no endorsement implied | Blank, missing publisher name, or containing any token/secret pattern (rejected by validator) |

### `rbiRepoRate` (Manual-Only — 11 real keys; note real key is `rbiRepoRate`, not `repoRate`)

`scripts/update_data.py` **never fetches or parses RBI**. It preserves `rbiRepoRate` as edited by a person, recomputes `stale`, and validates every field below.

| Field | Official page name & exact URL | Where on the page to look | What a correct value looks like | What a stale or wrong value looks like |
| --- | --- | --- | --- | --- |
| `value` | **RBI DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) or linked **MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml`) | Row/line labelled **Policy Repo Rate** (not Reverse Repo, SDF, MSF, Bank Rate, CRR, or SLR) | Finite number in `[0, 15]` (% p.a.), matching latest MPC resolution | `null` (not yet entered), outside `[0, 15]`, wrong policy rate, or taken from a news/aggregator site |
| `unit` | Schema contract ([scripts/update_data.py](scripts/update_data.py)) | `validate_market_data` | Exact string `"% p.a."` | `"%"`, `"% YoY"`, `"bps"`, or empty (fails validation) |
| `referencePeriod` | Linked **RBI MPC Press Release** / **DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Statement date / meeting month in heading | Non-empty string, e.g., `"<Month> <YYYY> MPC (manual update)"` | `"Not yet entered..."`, blank, or referencing an older MPC meeting |
| `effectiveDate` | Linked **RBI MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml` → item `<link>`) | Phrase *"with immediate effect"* or stated effective date | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `effectiveDate` (currently nullable if unset) | Missing key, invalid calendar date, future date, or older than previous `effectiveDate` (rejected by validator) |
| `asOf` | Linked **RBI MPC Press Release** (`https://rbi.org.in/pressreleases_rss.xml` → item `<link>`) | Press release publication / statement date | Strict ISO date `YYYY-MM-DD`, valid calendar date, not in the future, `>=` previous `asOf` | `null` (once set), non-ISO format, future date, or older than previous `asOf` (rejected by validator) |
| `fetchedAt` | Human verification timestamp (UTC) | Entered by the person when verifying against RBI | Strict ISO-8601 UTC timestamp `YYYY-MM-DDTHH:MM:SSZ`, not in the future, `>=` previous `fetchedAt` | `null` (once set), missing `Z`, non-UTC offset, or older than previous `fetchedAt` (rejected by validator) |
| `sourceName` | **Reserve Bank of India** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Official institution title | `"Reserve Bank of India (RBI)"` | Third-party aggregator name or blank |
| `sourceUrl` | **RBI DBIE** (`https://data.rbi.org.in/DBIE/#/dbie/home`) | Address bar (allowed hosts: `rbi.org.in`, `www.rbi.org.in`, `data.rbi.org.in` over `https://`) | `"https://data.rbi.org.in/DBIE/#/dbie/home"` (or exact `https://www.rbi.org.in/...` release URL) | `http://`, 404, or any non-RBI domain (rejected by validator) |
| `stale` | Computed by `compute_repo_stale` in [scripts/update_data.py](scripts/update_data.py) | Compare `now (UTC)` minus `fetchedAt` | Boolean `false` when `fetchedAt` is `<= 10` days old; `true` when `> 10` days old or `null` (an unchanged repo rate stays current as long as `fetchedAt` is fresh) | Non-boolean, or `false` when `fetchedAt` is `> 10` days old or `null` |
| `licence` | **RBI Website Disclaimer** (`https://www.rbi.org.in/Scripts/Disclaimer.aspx`) | Copyright / reproduction paragraph | Non-empty string matching verified disclaimer terms | Blank or implying RBI endorsement |
| `attributionText` | **RBI Website Disclaimer** (`https://www.rbi.org.in/Scripts/Disclaimer.aspx`) | Shown directly beside the rate on the site | Non-empty string attributing Reserve Bank of India (RBI), accurate and unmodified | Blank, missing RBI name, or containing any token/secret pattern (rejected by validator) |

If two RBI pages ever disagree on the Policy Repo Rate, stop and do not update `data/market.json`; treat the latest official Monetary Policy Statement as the reference and investigate why the other page differs.

---

## 3. Page Checks (`futurebuddy-landing.html`)

* [ ] Card shows the same `value`, `asOf` (plus `effectiveDate` for `rbiRepoRate` when set), and `sourceName` as `data/market.json`.
* [ ] `attributionText` appears beside each figure.
* [ ] With no file (e.g., `file://`), `null` values, or stale data, `#inflationSourceNote` shows `"default assumption (6%)"`.
* [ ] `#goalInflation` stays editable (`4–8%`), and the **"Use latest CPI"** button appears **only** when `cpiInflation.stale === false` and `cpiInflation.value` is a finite number, updating the field only when clicked.
* [ ] No named funds, share prices, or scheme-level data appear anywhere.
* [ ] Layout has no horizontal overflow at `320px` width (check via Chrome DevTools device toolbar).

---

## 4. Failure Tests & Exact Actual Outputs

**Record the file fingerprint before and after running commands:**
```bash
shasum -a 256 data/market.json
```
Current baseline fingerprint before running the checks below:
```text
e5f2b3150c0fc8e4b84295f390c6b3be3eaffc58c9d1121de19df2c0aed18526  data/market.json
```
Fingerprint after running every command below was **identical** (`e5f2b3150c0fc8e4b84295f390c6b3be3eaffc58c9d1121de19df2c0aed18526`).

**Commands to run the test suite and offline validation:**
```bash
# Run all 19 unit & fixture tests (exit 0)
python3 scripts/test_update_data.py

# Validate current data/market.json without network (exit 0)
python3 scripts/update_data.py --validate-only
```
Actual outputs:
```text
Ran 19 tests in 0.489s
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
| F1 | Normal fixture (control) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/normal.json` | `0` | `DRY RUN: proposed changes (nothing written):` showing unified diff `value: null -> 4.92`, `referencePeriod -> "November 2026 (Base 2024=100, All-India Combined)"`, `asOf -> "2026-11-30"`, `fetchedAt -> "2026-12-26T12:35:39Z"`, `stale: true -> false`. File unchanged. |
| F2 | Missing inflation field | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/missing_field.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: No All-India Combined headline CPI rows with published Inflation (%) found in MoSPI payload` |
| F3 | Renamed inflation field (`headline_yoy_pct`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/renamed_field.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: No All-India Combined headline CPI rows with published Inflation (%) found in MoSPI payload` |
| F4 | Empty response (`{"data": []}`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/empty_response.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: MoSPI CPI response contains no data rows` |
| F5 | CPI out of range (`24.5`) | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/out_of_range.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: cpiInflation.value: value 24.5 is outside allowed range [-5.0, 20.0]` |
| F6a | Repo rate out of range (`-0.1`, temp copy) | `python3 scripts/update_data.py --path /tmp/bad_repo_-0.1.json --validate-only` | `1` | `ERROR: update_data failed — previous .../bad_repo_-0.1.json kept unchanged: rbiRepoRate.value: value -0.1 is outside allowed range [0.0, 15.0]` |
| F6b | Repo rate out of range (`15.1`, temp copy) | `python3 scripts/update_data.py --path /tmp/bad_repo_15.1.json --validate-only` | `1` | `ERROR: update_data failed — previous .../bad_repo_15.1.json kept unchanged: rbiRepoRate.value: value 15.1 is outside allowed range [0.0, 15.0]` |
| F7a | Stale date vs. current `asOf: null` | `python3 scripts/update_data.py --dry-run --cpi-fixture scripts/fixtures/stale_date.json` | `0` | `DRY RUN: proposed changes (nothing written):` showing diff `value: null -> 4.15`, `referencePeriod -> "August 2026 (Base 2024=100, All-India Combined)"`, `asOf -> "2026-08-31"`, `stale: true` (kept `true` because `> 75` days old). File unchanged. |
| F7b | Older date vs. stored `asOf: "2026-10-31"` (temp copy) | `python3 scripts/update_data.py --path /tmp/newer_market.json --dry-run --cpi-fixture scripts/fixtures/stale_date.json` | `1` | `ERROR: update_data failed — previous .../newer_market.json kept unchanged: cpiInflation.asOf: new date 2026-08-31 is older than previous date 2026-10-31` |
| F8 | Wrong URL with `--dry-run` | `python3 scripts/update_data.py --dry-run --cpi-url https://example.invalid/x` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: <urlopen error [Errno 8] nodename nor servname provided, or not known>` |
| F9a | `--cpi-url` without `--dry-run` | `python3 scripts/update_data.py --cpi-url https://api.mospi.gov.in/api/cpi/does-not-exist` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: --cpi-url can only be used together with --dry-run` |
| F9b | `--dry-run-output` without `--dry-run` | `python3 scripts/update_data.py --dry-run-output /tmp/out.json` | `1` | `ERROR: update_data failed — previous /Users/deekshithareddy/fintechr/data/market.json kept unchanged: --dry-run-output can only be used together with --dry-run` |
| F10 | Token omitted / redaction / secret safety | Covered by `test_mospi_token_host_check_and_redaction` and `test_no_secret_in_output_or_validate_only` in `python3 scripts/test_update_data.py` | `0` | Omits `Authorization` header when `MOSPI_API_TOKEN` is empty, sends it only to `*.mospi.gov.in` when set, redacts token as `[REDACTED]` in error text, and never prints secrets. |

---

## 5. Workflow Checks (GitHub Actions)

* [ ] First run uses **Run workflow** with `dry_run` ticked (`default: true`): no commit appears.
* [ ] The **`market-data-dry-run`** artifact (7-day retention) contains `market.json` and `update-data.log`.
* [ ] A run with `dry_run` unticked commits **only if `data/market.json` changed**, with message `data: update MoSPI CPI in data/market.json`.
* [ ] Every action is pinned to a full 40-char commit SHA.
* [ ] The `schedule:` block stays commented out until sign-off.
* [ ] Repository secrets contain only `MOSPI_API_TOKEN` (if used), and it is never printed.

---

## 6. Sign-Off

| Item | Checked value on official page | Page URL | Date and time I checked | Matches? |
| --- | --- | --- | --- | --- |
| CPI inflation | | | | |
| CPI reference month | | | | |
| Repo rate | | | | |
| Repo rate effective date | | | | |
| Licence and attribution wording | | | | |

Only turn on the schedule after every line above is checked and every "Matches?" cell says yes.
