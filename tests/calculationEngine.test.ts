import { describe, expect, it } from "vitest";
import {
  calculateSupportModules,
  getDaysInMonth,
  roundExcel,
  runCalculationEngine,
} from "@/lib/engine/calculationEngine";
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

describe("FinancePR Calculation Engine (Blueprint R.02)", () => {
  it("rounds to kelipatan 10.000 using roundExcel(val, -4)", () => {
    expect(roundExcel(871_500, -4)).toBe(870_000);
    expect(roundExcel(875_000, -4)).toBe(880_000);
    expect(roundExcel(621_000, -4)).toBe(620_000);
  });

  it("uses actual calendar days per month (basis 360 hari)", () => {
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getDaysInMonth(2028, 2)).toBe(29);
    expect(getDaysInMonth(2026, 1)).toBe(31);
    expect(getDaysInMonth(2026, 4)).toBe(30);
  });

  it("calculates support modules accurately (Amortisasi, Quarry 50thn, Jamrek 12%, Dampak SHL)", () => {
    const mods = calculateSupportModules(
      SEED_PAYROLL_GROUPS_2026,
      SEED_ASSET_MODULES_2026,
      false
    );

    // Amortisasi: 8.458.626.795 / 240 + 10.541.667 = 45.785.945,3125
    expect(mods.amortisasi.totalMonthly).toBeCloseTo(45_785_945.3125, 2);

    // Quarry Infra: 25 Miliar / 50 tahun / 12 bulan = 41.666.666,67
    expect(mods.quarryInfra.monthlyDepreciation).toBeCloseTo(41_666_666.67, 1);

    // Jamrek 2027 (12%): (4.424.515.817 + 2.450.835.130) * 12% = 825.042.113,64 Rp
    expect(mods.jamrek.totalAnnual).toBeCloseTo(825_042_113.64, 1);

    // Dampak SHL Tanpa SHL: 381.877.366.000 + 16.776.852.000 = 398.654.218.000
    expect(mods.dampakShl.totalEconomicImpact).toBe(398_654_218_000);
    expect(mods.dampakShl.decemberImpairmentImpact).toBe(398_804_218_000);
  });

  it("calculates Prognosa 2026 (Cut-off Agustus, Tanpa SHL) with dynamic (12 - n), 360-day interest, and Balance Diff = 0", () => {
    const scenario = SEED_SCENARIOS[0]; // Prognosa 2026, cutoff = 8, with_shl = false
    const result = runCalculationEngine({
      scenario,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });

    // Biaya Internet ACTUAL_PLUS_SPLIT: (6.540.000 - 3.057.954) / (12 - 8) = 870.511,5 -> ROUND(..., -4) = 870.000
    const internet = result.calculatedLineItems.find((i) => i.item_name === "Biaya Internet");
    expect(internet?.monthly[8]).toBe(870_000);
    expect(internet?.monthly[11]).toBe(870_000);

    // Interest loop converged < Rp 1
    expect(result.interest.converged).toBe(true);
    expect(result.interest.lastDiffRupiah).toBeLessThan(1);

    // PL key figures (Jutaan Rupiah)
    expect(result.pl.penjualanNetto).toBeCloseTo(270, 1);
    expect(result.pl.hpp).toBeCloseTo(250, 1);
    expect(result.pl.labaKotor).toBeCloseTo(20, 1);
    expect(result.pl.bebanBunga).toBeGreaterThan(8000);
    expect(result.pl.bebanBunga).toBeLessThan(8300);

    // Balance Sheet must be strictly balanced (Selisih = 0)
    expect(result.isBalanced).toBe(true);
    expect(Math.abs(result.balanceDiffRupiah)).toBeLessThan(1);
  });

  it("recalculates dynamically when cut-off shifts from Agustus (8) to Juni (6)", () => {
    const scenarioJun = { ...SEED_SCENARIOS[0], cutoff_month: 6 };
    const result = runCalculationEngine({
      scenario: scenarioJun,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
    });

    // With cutoff = 6, remainingMonths = 12 - 6 = 6 (NOT fixed 4!)
    // Biaya Internet actual Jan..Jun = 3.057.954 -> (6.540.000 - 3.057.954) / 6 = 580.341 -> ROUND(..., -4) = 580.000
    const internet = result.calculatedLineItems.find((i) => i.item_name === "Biaya Internet");
    expect(internet?.monthly[6]).toBe(580_000);
    expect(internet?.monthly[11]).toBe(580_000);
    expect(internet?.monthly_types?.[5]).toBe("ACTUAL");
    expect(internet?.monthly_types?.[6]).toBe("PROJECTION");
  });

  it("calculates RKAP 2027 (Beban Bunga ~10.007,8 jt, Laba Setelah Pajak ~-13.598,6 jt, Cash Lag 3 bln, Balance Diff = 0)", () => {
    const scenario = SEED_SCENARIOS[1]; // RKAP 2027, with_shl = true
    const result = runCalculationEngine({
      scenario,
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });

    // Interest RKAP 2027 = 10.007,8 juta
    expect(result.interest.totalInterestMillions).toBeCloseTo(10007.82, 1);
    expect(result.pl.bebanBunga).toBeCloseTo(10007.82, 1);
    expect(result.pl.penjualanNetto).toBeCloseTo(7800, 1);
    expect(result.pl.hpp).toBeCloseTo(5849.32, 1);
    expect(result.pl.labaKotor).toBeCloseTo(1950.68, 1);
    expect(result.pl.labaSetelahPajak).toBeCloseTo(-13598.58, 0);

    // Cash lag 3 months: Jul sales (1.300 jt) received in Oct (index 9)
    const cashSales = result.calculatedLineItems.find((i) => i.id === "r-co-1");
    expect(cashSales?.monthly[6]).toBe(0);
    expect(cashSales?.monthly[9]).toBe(1_300_000_000);

    // Balance sheet strictly balanced (Selisih = 0)
    expect(result.isBalanced).toBe(true);
    expect(Math.abs(result.balanceDiffRupiah)).toBeLessThan(1);
  });

  it("cascades interest rate change, SHL VII deletion, and full SHL deletion across PL, CF, and Neraca with Balance Diff = 0", () => {
    const scenario = SEED_SCENARIOS[1]; // RKAP 2027
    const baseInput = {
      scenario,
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

    const base = runCalculationEngine(baseInput);
    const getUtangShl = (r: ReturnType<typeof runCalculationEngine>) =>
      r.neraca.liabilitasLancar.find((l) => l.key === "utang_shl")?.amountMillions ?? 0;
    const getUtangBunga = (r: ReturnType<typeof runCalculationEngine>) =>
      r.neraca.liabilitasLancar.find((l) => l.key === "utang_bunga_shl")?.amountMillions ?? 0;

    // 1. Changing SHL I rate from 6.44% to 8.44% increases Beban Bunga & Utang bunga SHL equally, EAT drops equally
    const higherRate = runCalculationEngine({
      ...baseInput,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027.map((f) =>
        f.id === "fac-r-1" ? { ...f, annual_rate: 0.0844 } : f
      ),
    });
    const bungaDiff = higherRate.pl.bebanBunga - base.pl.bebanBunga;
    expect(bungaDiff).toBeGreaterThan(1900); // ~97.5M * 2% * 365/360 = ~1,977 jt
    expect(getUtangBunga(higherRate) - getUtangBunga(base)).toBeCloseTo(bungaDiff, 1);
    expect(base.pl.labaSetelahPajak - higherRate.pl.labaSetelahPajak).toBeCloseTo(bungaDiff, 1);
    expect(higherRate.isBalanced).toBe(true);

    // 2. Deleting SHL VII removes 32.000 jt Drawdown from CF, reduces Utang SHL by 32.000 jt, and removes SHL VII interest
    const withoutShl7 = runCalculationEngine({
      ...baseInput,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027.filter((f) => f.id !== "fac-r-8"),
      loanDrawdowns: [],
    });
    expect(withoutShl7.cf.annualFinancing).toBeCloseTo(0, 1);
    expect(getUtangShl(base) - getUtangShl(withoutShl7)).toBeCloseTo(32000, 1);
    expect(withoutShl7.pl.bebanBunga).toBeLessThan(base.pl.bebanBunga);
    expect(withoutShl7.isBalanced).toBe(true);

    // 3. Deleting ALL SHL facilities zeroes Beban Bunga AND Utang SHL on Neraca while keeping Balance Diff = 0
    const noShlAtAll = runCalculationEngine({
      ...baseInput,
      loanFacilities: [],
      loanDrawdowns: [],
    });
    expect(noShlAtAll.pl.bebanBunga).toBeCloseTo(0, 4);
    expect(getUtangShl(noShlAtAll)).toBeCloseTo(0, 4);
    expect(noShlAtAll.cf.annualFinancing).toBeCloseTo(0, 4);
    expect(noShlAtAll.isBalanced).toBe(true);
  });

  it("cascades Prognosa 2026 NP deletion and RKAP 2027 Payroll, Quarry Capex, & Jamrek edits with Balance Diff = 0", () => {
    // 1. Prognosa 2026: Deleting NP (6.600 jt) zeroes Drawdown (NP), zeroes Utang NP, and drops interest by ~107 jt
    const progBase = runCalculationEngine({
      scenario: SEED_SCENARIOS[0],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026,
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
      baselineExistingShlPrincipal: 123_865_000_000,
    });
    const progNoNp = runCalculationEngine({
      scenario: SEED_SCENARIOS[0],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_PROG_2026,
      lineItems: SEED_LINE_ITEMS_PROG_2026,
      loanFacilities: SEED_LOAN_FACILITIES_PROG_2026.filter((f) => f.id !== "fac-p-8"),
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_PROG_2026.filter((d) => d.facility_id !== "fac-p-8"),
      payrollGroups: SEED_PAYROLL_GROUPS_2026,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 301_000_000,
      baselineExistingShlPrincipal: 123_865_000_000,
    });
    const getUtangNp = (r: ReturnType<typeof runCalculationEngine>) =>
      r.neraca.liabilitasLancar.find((l) => l.key === "utang_np")?.amountMillions ?? 0;
    expect(progBase.pl.bebanBunga).toBeCloseTo(8128.36, 1); // Exact match with Excel Prog!E76
    expect(getUtangNp(progBase)).toBeCloseTo(6600, 1);
    expect(getUtangNp(progNoNp)).toBeCloseTo(0, 4);
    expect(progBase.pl.bebanBunga - progNoNp.pl.bebanBunga).toBeCloseTo(106.98, 1);
    expect(progNoNp.isBalanced).toBe(true);

    // 2. RKAP 2027: Doubling Quarry Capex (25M -> 50M) doubles Quarry Depreciation (250 jt -> 500 jt) & Capex Cash Out (+25.000 jt)
    const rkapBase = runCalculationEngine({
      scenario: SEED_SCENARIOS[1],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026,
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });
    const rkapDoubleQuarry = runCalculationEngine({
      scenario: SEED_SCENARIOS[1],
      coaAccounts: SEED_COA_ACCOUNTS,
      openingBalances: SEED_OPENING_BALANCES_RKAP_2027,
      lineItems: SEED_LINE_ITEMS_RKAP_2027,
      loanFacilities: SEED_LOAN_FACILITIES_RKAP_2027,
      loanDrawdowns: SEED_LOAN_DRAWDOWNS_RKAP_2027,
      payrollGroups: SEED_PAYROLL_GROUPS_2027,
      assetModules: SEED_ASSET_MODULES_2026.map((m) =>
        m.module_type === "QUARRY_INFRA" ? { ...m, amount: 50_000_000_000 } : m
      ),
      beginningCashRupiah: 12_194_555,
      baselineExistingShlPrincipal: 131_865_000_000,
    });
    expect(rkapDoubleQuarry.pl.hpp - rkapBase.pl.hpp).toBeCloseTo(250, 1);
    expect(rkapBase.cf.annualInvesting - rkapDoubleQuarry.cf.annualInvesting).toBeCloseTo(25000, 1);
    expect(rkapDoubleQuarry.isBalanced).toBe(true);
  });
});
