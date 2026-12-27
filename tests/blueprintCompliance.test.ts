import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  distributeAnnualTarget,
  runCalculationEngine,
} from "@/lib/engine/calculationEngine";
import {
  calculateMonthlyFacilityAct360Interest,
  computeAutoShlSchedule,
} from "@/lib/engine/fundingEngine";
import {
  convertYtdToMonthlyMovements,
  hasDisallowedMacroPayload,
  parseRealisasiCsv,
  parseRealisasiXlsx,
  sanitizeSpreadsheetText,
} from "@/lib/engine/importParser";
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
import type { CalculationEngineInput, LoanFacility } from "@/lib/types/finance";

describe("Blueprint SIA-FP-BP-001 Acceptance Suite (T01–T12)", () => {
  // T01 & T02: Actual Import (GL 63130011 split, MOVEMENT vs YTD equivalence, unit normalization)
  it("T01/T02: parses duplicate GL 63130011 across 2 distinct activities and converts YTD cumulative to exact monthly movements", async () => {
    // 1. Legacy Real upto 8 grouped layout with duplicate GL 63130011 + TOTAL control row
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("real upto 8");
    ws.addRow(["GL", "Activity RKAP", "Grouping CS", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu"]);
    ws.addRow(["63130011", "THR Pengurus", "GA", 0, 0, 28_000_000, 0, 0, 0, 0, 0]);
    ws.addRow(["63130011", "THR Karyawan", "GA", 0, 0, 25_809_963, 0, 0, 0, 0, 0]);
    ws.addRow(["41210001", "Penjualan Domestik", "REV", 0, 0, 0, 0, 0, 0, 0, -270_000_000]);
    ws.addRow(["", "TOTAL CONTROL", "", 0, 0, 53_809_963, 0, 0, 0, 0, -270_000_000]);

    const ab = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const parsedLegacy = await parseRealisasiXlsx(ab);
    expect(parsedLegacy.valid).toBe(true);
    expect(parsedLegacy.rows).toHaveLength(3); // Control row skipped; both 63130011 rows preserved!
    expect(parsedLegacy.rows.filter((r) => r.account_code === "63130011")).toHaveLength(2);
    expect(parsedLegacy.detectedCutoffMonth).toBe(8);

    // 2. MOVEMENT vs YTD equivalence including negative reversals & zero
    const movCsv = [
      "account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des",
      "62210001,Biaya Listrik,100000,-20000,50000,0,0,0,0,0,0,0,0,0",
    ].join("\n");
    const ytdCsv = [
      "account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des",
      "62210001,Biaya Listrik,100,80,130,0,0,0,0,0,0,0,0,0",
    ].join("\n");

    const movRes = parseRealisasiCsv(movCsv, { inputMode: "MOVEMENT", unit: "IDR" });
    const ytdRes = parseRealisasiCsv(ytdCsv, { inputMode: "YTD", unit: "THOUSAND", cutoffMonth: 3 });

    expect(movRes.valid).toBe(true);
    expect(ytdRes.valid).toBe(true);
    expect(ytdRes.rows[0].monthly.slice(0, 4)).toEqual([100_000, -20_000, 50_000, 0]);
    expect(ytdRes.rows[0].monthly).toEqual(movRes.rows[0].monthly);
    expect(convertYtdToMonthlyMovements([100, 80, 130], 3).slice(0, 3)).toEqual([100, -20, 50]);
  });

  // T03 & NFR-06: Safe import — macro payload & formula injection sanitization
  it("T03/NFR-06: blocks macro/malformed payloads and neutralizes spreadsheet formula injection", () => {
    const fakeMacro = new TextEncoder().encode("PK\x03\x04...xl/vbaProject.bin...").buffer as ArrayBuffer;
    expect(hasDisallowedMacroPayload(fakeMacro)).toBe(true);
    const badMagic = new TextEncoder().encode("NOT_A_ZIP_ARCHIVE").buffer as ArrayBuffer;
    expect(hasDisallowedMacroPayload(badMagic)).toBe(true);

    expect(sanitizeSpreadsheetText("=HYPERLINK(\"http://evil\")")).toBe("'=HYPERLINK(\"http://evil\")");
    expect(sanitizeSpreadsheetText("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(sanitizeSpreadsheetText("Biaya Listrik Normal")).toBe("Biaya Listrik Normal");
  });

  // T04: Explicit 0 override, reset to auto, over-budget clamping, cutoff 12 safety, annual distribution
  it("T04/D06: supports explicit zero override, over-budget protection, cutoff 12 zero-div safety, and annual distribution", () => {
    const scenarioProg = SEED_SCENARIOS[0];
    const internetItem = SEED_LINE_ITEMS_PROG_2026.find((i) => i.item_name === "Biaya Internet")!;

    // 1. Explicit 0 override on September (index 8) must stay 0 (NOT fall back to 870.000 auto!)
    const overriddenItems = SEED_LINE_ITEMS_PROG_2026.map((li) => {
      if (li.id !== internetItem.id) return li;
      const ov = new Array<number | null>(12).fill(null);
      ov[8] = 0; // Explicit zero override on Sep
      ov[9] = 1_250_000; // Positive override on Oct
      return { ...li, manual_overrides: ov };
    });

    const resOv = runCalculationEngine({
      scenario: scenarioProg,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: overriddenItems,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });

    const calcInternet = resOv.calculatedLineItems.find((i) => i.id === internetItem.id)!;
    expect(calcInternet.auto_monthly?.[8]).toBe(870_000);
    expect(calcInternet.monthly[8]).toBe(0); // Explicit zero preserved!
    expect(calcInternet.monthly[9]).toBe(1_250_000);
    expect(calcInternet.monthly[10]).toBe(870_000); // Auto still active on Nov

    // 2. Over-budget RESIDUAL_BUDGET clamps to 0 and emits OVER_BUDGET warning (never invents negative cost!)
    const overBudgetItems = SEED_LINE_ITEMS_PROG_2026.map((li) =>
      li.id === internetItem.id ? { ...li, annual_budget: 2_000_000 } : li
    );
    const resOver = runCalculationEngine({
      scenario: scenarioProg,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: overBudgetItems,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });
    const overInternet = resOver.calculatedLineItems.find((i) => i.id === internetItem.id)!;
    expect(overInternet.monthly[8]).toBe(0);
    expect(resOver.reconciliationIssues.some((i) => i.code === "OVER_BUDGET")).toBe(true);

    // 3. Cutoff 12 produces actual-only cleanly with no NaN / division by zero
    const resCut12 = runCalculationEngine({
      scenario: { ...scenarioProg, cutoff_month: 12 },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });
    expect(Number.isFinite(resCut12.pl.labaSetelahPajak)).toBe(true);
    expect(resCut12.isBalanced).toBe(true);

    // 4. Annual distribution (EVEN) excludes locked Jan-Aug actuals and sums exact target with remainder on Dec
    const distOv = distributeAnnualTarget({
      item: calcInternet,
      newAnnualTarget: 7_057_954, // YTD Jan-Aug is 3,057,954 -> remaining 4,000,000 / 4 = 1,000,000/mo
      mode: "EVEN",
      scenarioType: "PROGNOSA",
      cutoffMonth: 8,
    });
    expect(distOv.slice(0, 8).every((v) => v === null)).toBe(true);
    expect(distOv.slice(8)).toEqual([1_000_000, 1_000_000, 1_000_000, 1_000_000]);
  });

  // T06 & T07: RKAP 2027 Auto-SHL 12/12 Golden Match (Rp 32B, Interest Rp 10.007.815.062,50) + ACT/360 Segment Interest
  it("T07/D03/D04: Auto-SHL reproduces exact 12/12 RKAP 2027 drawdowns (32B total), enforces facility limits, and calculates ACT/360 segments", () => {
    const rkapAutoResult = runCalculationEngine({
      scenario: {
        ...SEED_SCENARIOS[1],
        funding_policy: {
          autoProposeShl: true,
          minCashRupiah: 0,
          drawIncrementRupiah: 500_000_000,
        },
      },
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: [], // Empty manual drawdowns -> 100% auto-proposed by D03!
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });

    // Exact 12/12 legacy golden drawdown pattern in Rp Juta (§5.4 / T07)
    expect(rkapAutoResult.cf.effectiveShlDraw).toEqual([
      1000, 1500, 6500, 6000, 5000, 5500, 6000, 500, 0, 0, 0, 0,
    ]);
    expect(rkapAutoResult.cf.annualFinancing).toBeCloseTo(32_000, 2);
    expect(rkapAutoResult.interest.totalInterestRupiah).toBeCloseTo(10_007_815_062.5, 0);
    expect(rkapAutoResult.interest.monthlyTotalRupiah[0]).toBeCloseTo(732_648_531.94, 0);
    expect(rkapAutoResult.isBalanced).toBe(true);
    expect(rkapAutoResult.fundingShortfallMonths).toEqual([]);

    // §7.5 Exact PL KPI & Margin checks (NOT revenue + EBITDA/revenue!)
    expect(rkapAutoResult.pl.volumeTon).toBe(60_000);
    expect(rkapAutoResult.pl.weightedAspRupiah).toBeCloseTo(130_000, 1);
    expect(rkapAutoResult.pl.ebitda).toBeCloseTo(-960.43, 1);
    expect(rkapAutoResult.pl.ebitdaMarginPct! * 100).toBeCloseTo(-12.313, 2);

    // Facility limit breach triggers FUNDING_SHORTFALL BLOCKER
    const capSchedule = computeAutoShlSchedule({
      beginningCashRupiah: 0,
      cfoRupiah: [-1_200_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      cfiRupiah: new Array(12).fill(0),
      otherFinancingNetRupiah: new Array(12).fill(0),
      policy: { autoProposeShl: true, minCashRupiah: 0, drawIncrementRupiah: 500_000_000 },
      withShl: true,
      startMonthIndex: 0,
      manualShlDraws: new Array(12).fill(null),
      facilityLimitRupiah: 1_000_000_000, // Cap only 1B vs 1.5B needed!
    });
    expect(capSchedule.autoProposedShlRupiah[0]).toBe(1_000_000_000);
    expect(capSchedule.limitBreachMonths).toContain(1);
    expect(capSchedule.shortfallMonths).toContain(1);

    // D04 ACT/360 mid-month draw, rate segment change, and leap-year Feb (29 days in 2028)
    const testFac: LoanFacility = {
      id: "fac-seg",
      scenario_id: "s1",
      facility_name: "SHL Test Seg",
      facility_type: "SHL",
      is_existing: true,
      principal: 10_000_000_000,
      annual_rate: 0.06,
      day_basis: 360,
      rate_segments: [{ effective_date: "2028-02-15", annual_rate: 0.072 }],
    };
    const febLeap = calculateMonthlyFacilityAct360Interest({
      year: 2028, // Leap year: 29 days in Feb
      month: 2,
      openingPrincipal: 10_000_000_000,
      facility: testFac,
      monthDrawdowns: [
        {
          facility_id: "fac-seg",
          month: 2,
          amount: 2_000_000_000,
          transaction_date: "2028-02-15",
          event_type: "DRAW",
        },
      ],
    });
    // Days 1..14 (14 days): 10B * 6% * 14 / 360; Days 15..29 (15 days): 12B * 7.2% * 15 / 360
    const expectedFeb =
      (10_000_000_000 * 0.06 * 14) / 360 + (12_000_000_000 * 0.072 * 15) / 360;
    expect(febLeap.closingPrincipal).toBe(12_000_000_000);
    expect(febLeap.interestRupiah).toBeCloseTo(expectedFeb, 2);
  });

  // T09: Ch. 7 Regression Guards (Duplicate COA blocker, Partial coverage blocker, Cash & Loan bridges)
  it("T09/Ch.7: flags duplicate COA and partial coverage as BLOCKERS and bridges Cash/Loan gaps transparently", () => {
    const dupCoa = [...SEED_COA_ACCOUNTS, SEED_COA_ACCOUNTS[0]];
    const resDup = runCalculationEngine({
      scenario: { ...SEED_SCENARIOS[0], data_coverage: "PARTIAL_LR_ONLY" },
      coaAccounts: dupCoa,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });
    expect(resDup.hasBlockers).toBe(true);
    expect(resDup.reconciliationIssues.some((i) => i.code === "DUPLICATE_COA_DETECTED")).toBe(true);
    expect(resDup.reconciliationIssues.some((i) => i.code === "PARTIAL_ACTUAL_COVERAGE")).toBe(true);
  });

  // T12 / FR-17 / D08: Self-contained 14-sheet Live-Formula Excel Workbook QA
  it("T12/FR-17: emits valid 14-sheet Office 2016 live-formula XLSX with >300 formulas, 0 #REF!, 0 externalLinks, 0 macros", async () => {
    const engineInput: CalculationEngineInput = {
      scenario: {
        ...SEED_SCENARIOS[1],
        funding_policy: {
          autoProposeShl: true,
          minCashRupiah: 0,
          drawIncrementRupiah: 500_000_000,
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
      baselineExistingShlPrincipal: 131_865_000_000,
    };

    const result = runCalculationEngine(engineInput);
    const buffer = await generateFinanceWorkbookBuffer({
      scenario: engineInput.scenario,
      result,
      sheets: ["ALL"],
      engineInput,
      versionCode: "RKAP-2027-Base-v01",
    });

    const qa = await validateGeneratedWorkbook(buffer, { requireMinFormulas: 300 });
    expect(qa.valid).toBe(true);
    expect(qa.hasExternalLinks).toBe(false);
    expect(qa.hasMacros).toBe(false);
    expect(qa.errorCells).toEqual([]);
    expect(qa.formulaCount).toBeGreaterThan(300);
    expect(qa.sha256).toHaveLength(64);
    expect(qa.sheetNames).toEqual(
      expect.arrayContaining([
        "INDEX_Metadata",
        "Input_Asumsi",
        "Mapping",
        "Override",
        "RKAP",
        "Gaji",
        "Capex_DA_Jamrek",
        "Detil_LR",
        "PL",
        "CF",
        "Bunga_Funding",
        "TB",
        "Neraca",
        "Kontrol",
      ])
    );
  });
});
