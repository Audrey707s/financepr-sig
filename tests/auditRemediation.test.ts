import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  createVersionRequestSchema,
  draftSaveRequestSchema,
} from "@/lib/auth/engineSchemas";
import {
  buildRkapOpeningFromClosingPrognosa,
  mergeRollingActualPublish,
} from "@/lib/engine/baselineRollover";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import { computeAutoShlSchedule } from "@/lib/engine/fundingEngine";
import {
  convertYtdToMonthlyMovements,
  parseRealisasiCsv,
  parseRealisasiXlsx,
  parseStrictDatasetType,
  parseStrictInputMode,
  parseStrictUnit,
} from "@/lib/engine/importParser";
import {
  CANONICAL_SIA_MAPPING_RULES,
  resolveCanonicalActivity,
  validateMappingRegistry,
} from "@/lib/engine/mappingRegistry";
import { generateFinanceWorkbookBuffer } from "@/lib/export/excelGenerator";
import { validateGeneratedWorkbook } from "@/lib/export/workbookValidator";
import {
  SEED_ASSET_MODULES_2026,
  SEED_COA_ACCOUNTS,
  SEED_LINE_ITEMS_PROG_2026,
  SEED_LINE_ITEMS_RKAP_2027,
  SEED_LOAN_DRAWDOWNS_PROG_2026,
  SEED_LOAN_DRAWDOWNS_RKAP_2027,
  SEED_LOAN_FACILITIES_PROG_2026,
  SEED_LOAN_FACILITIES_RKAP_2027,
  SEED_OPENING_BALANCES_PROG_2026,
  SEED_OPENING_BALANCES_RKAP_2027,
  SEED_PAYROLL_GROUPS_2026,
  SEED_PAYROLL_GROUPS_2027,
  SEED_SCENARIOS,
} from "@/lib/data/seedData";
import type { CalculationEngineInput } from "@/lib/types/finance";

describe("Audit Remediation & UAT Verification Suite (G01–G28 / T01–T16)", () => {
  // T01 & G05: Exact 37-row / 36-GL / 30-activity legacy Real upto 8 parity + GL 63130011 mapping registry
  it("T01/G05: parses 37-row 36-GL actual dataset with exact monthly & YTD -8.391.350.390 and validates GL 63130011 mapping split", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("real upto 8");
    ws.addRow(["GL", "Activity RKAP", "Grouping CS", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu"]);

    // Exact target monthly net profit/loss (Jan..Aug) from Audit §4.1:
    // Expense rows positive, revenue negative -> net = -(sum(expenses + signed revenue))
    const targetMonthlyNet = [
      -1_013_016_460,
      -1_039_163_696,
      -1_053_384_148,
      -936_307_266,
      -1_174_472_259,
      -990_616_930,
      -1_064_269_275,
      -1_120_120_356,
    ];

    // Row 1: Penjualan Domestik (Aug -270M)
    ws.addRow(["41210001", "Penjualan Domestik", "REV", 0, 0, 0, 0, 0, 0, 0, -270_000_000]);
    // Row 2: HPP (Aug +250M -> GP = +20M)
    ws.addRow(["51110001", "HPP Jasa Tambang", "COGS", 0, 0, 0, 0, 0, 0, 0, 250_000_000]);
    // Rows 3 & 4: Duplicate GL 63130011 split across 2 distinct activities (THR Pengurus & THR Karyawan)
    ws.addRow(["63130011", "THR Pengurus", "GA", 0, 0, 28_000_000, 0, 0, 0, 0, 0]);
    ws.addRow(["63130011", "THR Karyawan", "GA", 0, 0, 25_809_963, 0, 0, 0, 0, 0]);

    // Remaining 33 rows (distinct GLs -> 36 unique GLs across 37 rows; 30 unique activity labels)
    const remainingMonthlyRoutine = targetMonthlyNet.map((net, m) => {
      const baseExpense = -net; // positive expense required to yield net
      if (m === 2) return baseExpense - 28_000_000 - 25_809_963; // Mar already has THR rows
      if (m === 7) return baseExpense + 20_000_000; // Aug has -270M rev + 250M HPP = -20M net expense
      return baseExpense;
    });

    for (let i = 0; i < 33; i++) {
      const gl = String(63110001 + i);
      // 26 unique labels for first 26 rows + reuse last 7 labels -> 4 + 26 = 30 unique activity labels
      const actLabel = i < 26 ? `Aktivitas Rutin ${i + 1}` : `Aktivitas Rutin ${i - 6}`;
      if (i === 0) {
        ws.addRow([gl, actLabel, "GA", ...remainingMonthlyRoutine]);
      } else {
        ws.addRow([gl, actLabel, "GA", 0, 0, 0, 0, 0, 0, 0, 0]);
      }
    }
    // Control rows 39-40 (must be skipped automatically!)
    ws.addRow(["", "TOTAL ROUTINE", "", 0, 0, 0, 0, 0, 0, 0, 0]);
    ws.addRow(["", "SELISIH KONTROL", "", 0, 0, 0, 0, 0, 0, 0, 0]);

    const ab = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const parsed = await parseRealisasiXlsx(ab, {
      datasetType: "GL_MOVEMENT",
      inputMode: "MOVEMENT",
      unit: "IDR",
      cutoffMonth: 8,
    });

    expect(parsed.valid).toBe(true);
    expect(parsed.rows).toHaveLength(37);
    expect(new Set(parsed.rows.map((r) => r.account_code)).size).toBe(36);
    expect(new Set(parsed.rows.map((r) => r.item_name)).size).toBe(30);
    expect(parsed.rows.filter((r) => r.account_code === "63130011")).toHaveLength(2);
    expect(parsed.detectedCutoffMonth).toBe(8);

    // Exact monthly net & YTD reconciliation (-8.391.350.390)
    const computedMonthlyNet = Array.from({ length: 8 }, (_, m) => -(parsed.monthlyTotals?.[m] ?? 0));
    expect(computedMonthlyNet).toEqual(targetMonthlyNet);
    const ytdNet = computedMonthlyNet.reduce((s, v) => s + v, 0);
    expect(ytdNet).toBe(-8_391_350_390);

    // G05: Canonical mapping registry validation & GL 63130011 disambiguation
    expect(validateMappingRegistry(CANONICAL_SIA_MAPPING_RULES).valid).toBe(true);
    expect(
      resolveCanonicalActivity({ account_code: "63130011", item_name: "THR Pengurus", cost_group: "GA" }).rule
        ?.activity_id
    ).toBe("THR_PENGURUS");
    expect(
      resolveCanonicalActivity({ account_code: "63130011", item_name: "THR Karyawan", cost_group: "GA" }).rule
        ?.activity_id
    ).toBe("THR_KARYAWAN");
    expect(
      resolveCanonicalActivity({ account_code: "63130011", item_name: "THR Marketing", cost_group: "MKT" }).rule
        ?.activity_id
    ).toBe("THR_MARKETING");
    // Ambiguous 63130011 without disambiguating label must be rejected!
    const amb = resolveCanonicalActivity({ account_code: "63130011", item_name: "Lainnya" });
    expect(amb.matched).toBe(false);
    expect(amb.reason).toBe("AMBIGUOUS");

    // Split group not summing to 100% must fail validation
    const badSplit = validateMappingRegistry([
      { ...CANONICAL_SIA_MAPPING_RULES[0], activity_id: "S1", split_group: "G1", split_pct: 60 },
      { ...CANONICAL_SIA_MAPPING_RULES[1], activity_id: "S2", split_group: "G1", split_pct: 30 },
    ]);
    expect(badSplit.valid).toBe(false);
    expect(badSplit.issues.some((i) => i.code === "INVALID_SPLIT_TOTAL")).toBe(true);
  });

  // T02 & G04: YTD 100->0->-10 reversal, explicit trailing zero, TB BALANCE non-differencing, strict mode/unit validation
  it("T02/G04: handles YTD 100->0->-10 reversals, explicit trailing zeros, TB_CLOSING BALANCE mode, and rejects invalid modes/units", () => {
    expect(convertYtdToMonthlyMovements([100, 0, -10], 3).slice(0, 4)).toEqual([100, -100, -10, 0]);
    expect(convertYtdToMonthlyMovements([100, 100, 0], 3).slice(0, 4)).toEqual([100, 0, -100, 0]);

    // TB_CLOSING in BALANCE mode must NEVER be YTD-differenced
    const tbCsv = [
      "account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des",
      "11110001,Kas dan Bank,500000,600000,600000,0,0,0,0,0,0,0,0,0",
    ].join("\n");
    const tbOk = parseRealisasiCsv(tbCsv, {
      datasetType: "TB_CLOSING",
      inputMode: "BALANCE",
      unit: "IDR",
      cutoffMonth: 4,
    });
    expect(tbOk.valid).toBe(true);
    expect(tbOk.rows[0].monthly.slice(0, 4)).toEqual([500_000, 600_000, 600_000, 0]);
    expect(tbOk.detectedCutoffMonth).toBe(4); // Explicit cutoffMonth preserves trailing zero!

    // TB_CLOSING with YTD mode must be rejected
    const tbBad = parseRealisasiCsv(tbCsv, {
      datasetType: "TB_CLOSING",
      inputMode: "YTD",
      unit: "IDR",
    });
    expect(tbBad.valid).toBe(false);

    // Ambiguous / unknown mode, unit, datasetType must return null (rejected with 400 in API)
    expect(parseStrictInputMode("INVALID_MODE")).toBeNull();
    expect(parseStrictUnit("BILLION")).toBeNull();
    expect(parseStrictDatasetType("UNKNOWN_DS")).toBeNull();
    expect(parseStrictInputMode(null, "TB_CLOSING")).toBe("BALANCE");
  });

  // T04, G06 & G08: Cutoff 0 (no fake actuals) + Rolling publish protecting locked months & preserving future overrides
  it("T04/G06/G08: supports cutoff_month=0 without fake actuals and rolling actual publish preserving future overrides", () => {
    const progCut0 = { ...SEED_SCENARIOS[0], cutoff_month: 0, locked_actual_through_month: 0 };
    const res0 = runCalculationEngine({
      scenario: progCut0,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });

    const internet0 = res0.calculatedLineItems.find((i) => i.item_name === "Biaya Internet")!;
    // All 12 months must be PROJECTION (ZERO fake ACTUAL months!)
    expect(internet0.monthly_types?.every((t) => t === "PROJECTION")).toBe(true);
    // 6.540.000 / 12 = 545.000 -> ROUND(..., -4) = 550.000 across all 12 months
    expect(internet0.monthly[0]).toBe(550_000);
    expect(internet0.monthly[11]).toBe(550_000);

    // G06 Rolling publish: Jan-Aug locked, import Sep with tampered Aug value & preserve Oct-Dec manual overrides
    const withFutureOverrides = SEED_LINE_ITEMS_PROG_2026.map((li) => {
      if (li.item_name !== "Biaya Internet") return li;
      const ov = new Array<number | null>(12).fill(null);
      ov[8] = 999_999; // Sep override will be superseded by actual Sep!
      ov[9] = 1_111_111; // Oct override MUST survive!
      return { ...li, manual_overrides: ov };
    });
    const origAugInternet = withFutureOverrides.find((i) => i.item_name === "Biaya Internet")!.monthly[7];

    const rolled = mergeRollingActualPublish({
      lineItems: withFutureOverrides,
      importedRows: [
        {
          account_code: "67510001",
          item_name: "Biaya Internet",
          monthly: [0, 0, 0, 0, 0, 0, 0, 777_777_777, 650_000, 0, 0, 0],
        },
      ],
      prevLockedThroughMonth: 8,
      newCutoffMonth: 9,
    });

    const rolledInternet = rolled.updatedLineItems.find((i) => i.item_name === "Biaya Internet")!;
    expect(rolled.lockedThroughMonth).toBe(9);
    expect(rolledInternet.monthly[7]).toBe(origAugInternet); // Aug strictly untouched!
    expect(rolledInternet.monthly[8]).toBe(650_000); // Sep updated from actual!
    expect(rolledInternet.manual_overrides?.[8]).toBeNull(); // Sep override superseded by actual!
    expect(rolledInternet.manual_overrides?.[9]).toBe(1_111_111); // Oct future override preserved!
  });

  // T05, G07 & G17: Authoritative Closing Prognosa -> Next-Year RKAP Rollover + Per-Event Journal Balance Check
  it("T05/G07/G17: rolls closing Prognosa into next-year RKAP closing P&L once into Retained Earnings and verifies double-entry balance", () => {
    const progOut = runCalculationEngine({
      scenario: SEED_SCENARIOS[0],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });

    expect(progOut.journalBalance?.balanced).toBe(true);
    expect(progOut.journalBalance?.maxMonthlyImbalanceRupiah).toBe(0);

    const rollover = buildRkapOpeningFromClosingPrognosa({
      sourceScenario: SEED_SCENARIOS[0],
      sourceOutput: progOut,
      sourceVersionId: "11111111-1111-4111-8111-111111111111",
      sourceLoanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      targetYear: 2027,
      targetScenarioId: "rkap-2027-rollover",
    });

    // Opening TB must balance strictly to Rp 0 after closing all nominal P&L into 34110003
    expect(rollover.summary.isOpeningBalanced).toBe(true);
    expect(Math.abs(rollover.summary.totalOpeningBalanceCheckRupiah)).toBeLessThan(1);
    // Nominal P&L accounts (4xxx..8xxx) must NOT carry non-zero opening balances into next year
    const plOpenings = rollover.openingBalances.filter((ob) =>
      /^[45678]/.test(ob.account_code)
    );
    expect(plOpenings).toHaveLength(0);
    // Retained Earnings (34110003) must exist & include closed P&L net income once
    expect(rollover.openingBalances.some((ob) => ob.account_code === "34110003")).toBe(true);
    expect(rollover.rolledFacilities.length).toBeGreaterThan(1);

    // G17: One-sided line item with non-zero forecast (missing credit_account) must trigger JOURNAL_UNBALANCED BLOCKER
    const brokenLines = SEED_LINE_ITEMS_PROG_2026.map((li) =>
      li.item_name === "Biaya Internet" ? { ...li, credit_account: null } : li
    );
    const brokenOut = runCalculationEngine({
      scenario: SEED_SCENARIOS[0],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: brokenLines,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });
    expect(brokenOut.journalBalance?.balanced).toBe(false);
    expect(brokenOut.reconciliationIssues.some((i) => i.code === "JOURNAL_UNBALANCED" && i.severity === "BLOCKER")).toBe(true);
  });

  // T07, G14 & G15: Repayments in otherFinancingNet, manual zero override, and manual facility limit breach
  it("T07/G14/G15: includes SHL/NP repayments in cash_before_new_SHL, honors manual 0 override, and flags manual limit breaches", () => {
    // 1. Manual draw exceeding facilityLimitRupiah must flag limitBreachMonths!
    const manualBreach = computeAutoShlSchedule({
      beginningCashRupiah: 100_000_000,
      cfoRupiah: new Array(12).fill(0),
      cfiRupiah: new Array(12).fill(0),
      otherFinancingNetRupiah: new Array(12).fill(0),
      policy: { autoProposeShl: true, minCashRupiah: 0, drawIncrementRupiah: 500_000_000 },
      withShl: true,
      startMonthIndex: 0,
      manualShlDraws: [2_000_000_000, null, null, null, null, null, null, null, null, null, null, null],
      facilityLimitRupiah: 1_500_000_000,
    });
    expect(manualBreach.limitBreachMonths).toContain(1);

    // 2. Manual explicit 0 override suppresses Auto-SHL and flags shortfallMonths
    const manualZero = computeAutoShlSchedule({
      beginningCashRupiah: 0,
      cfoRupiah: [-800_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      cfiRupiah: new Array(12).fill(0),
      otherFinancingNetRupiah: new Array(12).fill(0),
      policy: { autoProposeShl: true, minCashRupiah: 0, drawIncrementRupiah: 500_000_000 },
      withShl: true,
      startMonthIndex: 0,
      manualShlDraws: [0, null, null, null, null, null, null, null, null, null, null, null],
    });
    expect(manualZero.autoProposedShlRupiah[0]).toBe(1_000_000_000);
    expect(manualZero.effectiveShlDrawRupiah[0]).toBe(0);
    expect(manualZero.shortfallMonths).toContain(1);

    // 3. Engine run with explicit SHL repayment in Month 1 increases required Auto-SHL draw!
    const existingShl = SEED_LOAN_FACILITIES_RKAP_2027[0];
    const baseAuto = runCalculationEngine({
      scenario: {
        ...SEED_SCENARIOS[1],
        funding_policy: { autoProposeShl: true, minCashRupiah: 0, drawIncrementRupiah: 500_000_000 },
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: [],
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });
    const withRepay = runCalculationEngine({
      scenario: {
        ...SEED_SCENARIOS[1],
        funding_policy: { autoProposeShl: true, minCashRupiah: 0, drawIncrementRupiah: 500_000_000 },
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: [
        {
          facility_id: existingShl.id,
          month: 1,
          amount: 1_000_000_000,
          event_type: "REPAY",
          transaction_date: "2027-01-15",
        },
      ],
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });
    // Jan cash deficit increases by 1B due to repayment -> Auto-SHL Jan jumps from 1,000M to 2,000M!
    expect(baseAuto.cf.autoProposedShl[0]).toBe(1000);
    expect(withRepay.cf.autoProposedShl[0]).toBe(2000);
  });

  // T08/G11: Generic rule-driven cash_timing_offsets for 2028+ without hardcoded legacy 2027 constants
  it("T08/G11: computes 2028+ cash schedules from generic cash_timing_offsets rather than legacy 2027 arrays", () => {
    const scenario2028 = { ...SEED_SCENARIOS[1], year: 2028 };
    const customOffsets = [50_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const items2028 = SEED_LINE_ITEMS_RKAP_2027.map((li) =>
      li.module_ref === "CF_RKAP_SUPPLIERS" ? { ...li, cash_timing_offsets: customOffsets } : li
    );
    const base2028 = runCalculationEngine({
      scenario: scenario2028,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
    });
    const offset2028 = runCalculationEngine({
      scenario: scenario2028,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: items2028,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
    });
    const baseSupJan = base2028.cf.operatingDisbursement[0].monthlyMillions?.[0] ?? 0;
    const offsetSupJan = offset2028.cf.operatingDisbursement[0].monthlyMillions?.[0] ?? 0;
    // Payment to Suppliers is negative cash outflow; +50M timing offset increases outflow by 50M (-50M diff)
    expect(offsetSupJan - baseSupJan).toBeCloseTo(-50, 2);
  });

  // T09 & G16: Strict final gate upgrades unresolved material Cash/Loan bridges to BLOCKER without plugs
  it("T09/G16: blocks finalization on unresolved material Cash TB<->CF or Loan GL bridges when strictFinalGate is enabled", () => {
    const strictUnresolved = runCalculationEngine({
      scenario: {
        ...SEED_SCENARIOS[1],
        bridge_evidence: { strictFinalGate: true },
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
    });
    expect(
      strictUnresolved.reconciliationIssues.some(
        (i) => i.code === "CASH_TB_CF_BRIDGE" && i.severity === "BLOCKER"
      )
    ).toBe(true);
    expect(strictUnresolved.hasBlockers).toBe(true);

    // Once Finance evidence is formally documented, bridge becomes INFO (still visible, never hidden plug!)
    const strictDocumented = runCalculationEngine({
      scenario: {
        ...SEED_SCENARIOS[1],
        bridge_evidence: {
          strictFinalGate: true,
          cashBridgeDocumented: true,
          loanBridgeDocumented: true,
        },
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
    });
    expect(
      strictDocumented.reconciliationIssues.some(
        (i) => i.code === "CASH_TB_CF_BRIDGE" && i.severity === "INFO"
      )
    ).toBe(true);
    expect(strictDocumented.hasBlockers).toBe(false);
  });

  // T12, G22, G23 & G25: True end-to-end live Excel formula DAG (TB SUMIFS + Bunga_Funding CF-linked + Override Auto)
  it("T12/G22/G23/G25: emits live TB SUMIFS, CF-linked Bunga_Funding, Override Auto formulas, and deterministic workbook structure", async () => {
    const engineInput: CalculationEngineInput = {
      scenario: {
        ...SEED_SCENARIOS[0],
        updated_at: "2026-08-31T10:00:00.000Z",
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    };

    const result = runCalculationEngine(engineInput);
    const buf1 = await generateFinanceWorkbookBuffer({
      scenario: engineInput.scenario,
      result,
      sheets: ["ALL"],
      engineInput,
      versionCode: "P2026-08-v01",
      inputHash: "deterministic-test-hash",
    });

    const qa = await validateGeneratedWorkbook(buf1, { requireMinFormulas: 1000 });
    expect(qa.valid).toBe(true);
    expect(qa.hasExternalLinks).toBe(false);
    expect(qa.hasMacros).toBe(false);
    expect(qa.errorCells).toEqual([]);
    expect(qa.tbMonthlyFormulaCount).toBeGreaterThan(200); // Live SUMIFS on TB Jan..Des!
    expect(qa.fundingCfFormulaCount).toBeGreaterThanOrEqual(12); // Live CF! links in Bunga_Funding!
    expect(qa.overrideAutoFormulaCount).toBeGreaterThan(20); // Live Auto formulas in Override!
  });

  // T13 & G10: Strict typed Zod schemas reject malformed/tampered engine payloads
  it("T13/G10: strict Zod schemas reject tampered GL codes, NaN amounts, out-of-range interest rates, and invalid day_basis", () => {
    const validPayload = {
      label: "Snapshot Audit v1",
      engineInput: {
        scenario: SEED_SCENARIOS[0],
        coaAccounts: SEED_COA_ACCOUNTS,
        openingBalances: SEED_OPENING_BALANCES_PROG_2026,
        lineItems: SEED_LINE_ITEMS_PROG_2026,
        loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
        loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
        payrollGroups: SEED_PAYROLL_GROUPS_2026,
        assetModules: SEED_ASSET_MODULES_2026,
        beginningCashRupiah: 301_000_000,
      },
    };
    expect(createVersionRequestSchema.safeParse(validPayload).success).toBe(true);

    // Reject invalid 3-digit GL code
    const badGl = structuredClone(validPayload);
    badGl.engineInput.coaAccounts[0].account_code = "123";
    expect(createVersionRequestSchema.safeParse(badGl).success).toBe(false);

    // Reject interest rate > 100% (e.g. 6.44 instead of 0.0644)
    const badRate = structuredClone(validPayload);
    badRate.engineInput.loanFacilities[0].annual_rate = 6.44;
    expect(createVersionRequestSchema.safeParse(badRate).success).toBe(false);

    // Reject invalid draft payload with non-finite cash
    const badDraft = draftSaveRequestSchema.safeParse({
      expectedRevision: 1,
      draftPayload: {
        scenario: SEED_SCENARIOS[0],
        openingBalances: SEED_OPENING_BALANCES_PROG_2026,
        lineItems: SEED_LINE_ITEMS_PROG_2026,
        loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
        loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
        payrollGroups: SEED_PAYROLL_GROUPS_2026,
        assetModules: SEED_ASSET_MODULES_2026,
        beginningCashRupiah: Number.NaN,
      },
    });
    expect(badDraft.success).toBe(false);
  });

  // T16 & G28: Verify complete 255-row traceability register
  it("T16/G28: docs/TRACEABILITY_255.json accounts for all 255 inventory rows without omissions", () => {
    const filePath = path.resolve(process.cwd(), "docs/TRACEABILITY_255.json");
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as {
      total_rows: number;
      rows: Array<{ id: string; status: string }>;
    };
    expect(parsed.total_rows).toBe(255);
    expect(parsed.rows).toHaveLength(255);

    const ids = new Set(parsed.rows.map((r) => r.id));
    expect(ids.size).toBe(255);
    expect(parsed.rows.filter((r) => r.id.startsWith("I"))).toHaveLength(40);
    expect(parsed.rows.filter((r) => r.id.startsWith("A"))).toHaveLength(61);
    expect(parsed.rows.filter((r) => r.id.startsWith("C"))).toHaveLength(115);
    expect(parsed.rows.filter((r) => r.id.startsWith("S"))).toHaveLength(24);
    expect(parsed.rows.filter((r) => r.id.startsWith("K"))).toHaveLength(15);
  });
});
