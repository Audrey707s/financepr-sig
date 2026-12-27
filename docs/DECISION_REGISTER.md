# SIA Financial Planning — Decision Register & Release Notes

**Document Reference:** SIA-FP-BP-001 V1.0 (23 Desember 2026)  
**Engine Version:** `2.0.0-sia-blueprint`  
**Target Environment:** Standalone Next.js App Router on Vercel (`financepr-sig.vercel.app`) + Dedicated Supabase PostgreSQL (`financepr-sig`)

## Approved Decisions (D01–D08)
- **D01:** Standalone SIA Planning project (`financepr-sig`), completely isolated from SIG Activa (`aems-sig`).
- **D02:** Actual import supports both monthly `MOVEMENT` and cumulative `YTD` differencing (`m = YTD_m - YTD_{m-1}`), explicit unit normalization (`IDR`/`THOUSAND`/`MILLION`), SHA-256 duplicate detection, locked realized months, and `FULL` vs `PARTIAL_LR_ONLY` finalization gate.
- **D03:** Auto-SHL proposal from cash deficit (`need = max(0, minCash - cashBeforeNewSHL)`, rounded up to `Rp 500.000.000` increments, respecting facility `limit_amount`); NP is strictly user-entered.
- **D04:** `ACT/360` half-open date-segmented interest calculation supporting planned Day-1 defaults, actual mid-month draw/repayment dates, mid-month rate segments, and leap years.
- **D05:** Canonical EBITDA (`Laba Usaha Sebelum Bunga + D&A` exactly once across PL & Detil LR), weighted ASP (`Revenue / Volume`), correct margins (`EBITDA / Revenue`, `"N/A"` when zero), and consistent Rupiah-to-Million scaling for Tax & FX.
- **D06:** Explicit per-month override grid (`actual_locked > manual_override [0 valid] > auto`), reset to auto, and annual target distribution (`EVEN`, `PROPORTIONAL`, `EVENT_MONTHS`) preserving locked actual months.
- **D07:** Immutable processed snapshots (`public.scenario_versions` protected by `trg_guard_immutable_version_snapshot`), multi-version RKAP fork & comparison (`/versions`), and atomic single active Final pointer (`public.final_scenario_pointers`).
- **D08:** Every processed version produces a self-contained 14-sheet live-formula Office 2016 Excel workbook (`INDEX_Metadata`, `Input_Asumsi`, `Mapping`, `Override`, `Prog`/`RKAP`, `Gaji`, `Capex_DA_Jamrek`, `Detil_LR`, `PL`, `CF`, `Bunga_Funding`, `TB`, `Neraca`, `Kontrol`) validated for zero `#REF!`, zero `externalLinks`, zero macros, and archived privately with SHA-256 verification.

## Supabase Migrations Applied
1. `0001_initial_schema.sql` — Core schema & RLS
2. `0002_storage_buckets.sql` — Private `exports` & `imports` buckets
3. `0003_seed_financepr_data.sql` — Baseline SIA COA & seed data
4. `0004_grant_table_privileges.sql` — Authenticated/service grants
5. `0005_aems_auth_role_notifications.sql` — AEMS-style registration, pending approval, Last Active Admin Guard, hardened financial RLS, and SMTP notification outbox
6. `0006_sia_versioning_and_artifacts.sql` — `fiscal_scenarios.funding_policy`, `actual_imports`, `scenario_versions` (+ immutability trigger), and atomic `final_scenario_pointers`
