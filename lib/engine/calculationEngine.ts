import {
  DEFAULT_FUNDING_POLICY,
  ENGINE_VERSION,
  type AnnualDistributionMode,
  type AssetModule,
  type CalculationEngineInput,
  type CalculationEngineOutput,
  type CFStatement,
  type CoaAccount,
  type DetilLRRow,
  type FiscalScenario,
  type InterestFacilitySchedule,
  type IterativeInterestResult,
  type JournalBalanceSummary,
  type LineItem,
  type LoanDrawdown,
  type LoanFacility,
  type NeracaStatement,
  type OpeningBalance,
  type PayrollGroup,
  type PLStatement,
  type StatementLine,
  type SupportModulesResult,
  type TrialBalanceRow,
  type WhatIfAdjustments,
} from "@/lib/types/finance";
import {
  calculateMonthlyFacilityAct360Interest,
  computeAutoShlSchedule,
} from "@/lib/engine/fundingEngine";
import { evaluateReconciliation } from "@/lib/engine/reconciliation";

const MILLION = 1_000_000;
const DAY_BASIS = 360;
const MAX_ITERATIONS = 50;
const INTEREST_CONVERGENCE_TOLERANCE_RP = 1; // < Rp 1

/**
 * Pure helper: Excel-compatible ROUND(value, digits)
 * Example: roundExcel(871500, -4) -> 870000 (kelipatan 10.000)
 */
export function roundExcel(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/**
 * Pure helper: Actual calendar days in a given month (1..12) for a given year.
 */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Pure helper: Deterministic 2-decimal cent rounding (G17).
 */
export function roundCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Pure helper: Divide full Rupiah to Jutaan Rupiah ONLY for presentation/statements.
 */
export function toMillions(rupiah: number): number {
  return rupiah / MILLION;
}

/**
 * STEP 1: Calculate Support Modules
 * (Gaji & PPh, Amortisasi 240 bln, Penyusutan Quarry 50 thn, Jamrek, Capex, Dampak SHL)
 */
export function calculateSupportModules(
  payrollGroups: PayrollGroup[],
  assetModules: AssetModule[],
  withShl: boolean
): SupportModulesResult {
  let pengurusMonthlySalary = 0;
  let pengurusMonthlyTaxAllowance = 0;
  let pengurusThr = 0;
  let karyawanMonthlySalary = 0;
  let karyawanMonthlyTaxAllowance = 0;
  let karyawanMonthlyJamsostek = 0;
  let karyawanThr = 0;
  let marketingMonthlySalary = 0;
  let marketingMonthlyTaxAllowance = 0;
  let marketingMonthlyJamsostek = 0;
  let marketingThr = 0;
  let keamananMonthly = 0;

  const payrollRows = payrollGroups.map((pg) => {
    const monthlyIncome = pg.base_salary + pg.allowance;
    const annualIncome = pg.base_salary * pg.months_per_year;
    const pkp = Math.max(0, annualIncome - pg.ptkp);

    // Progressive PPh 21 matching Excel sheet 'Gaji' (5% up to Rp 60jt, 15% above Rp 60jt)
    let monthlyPph = 0;
    if (pkp > 60_000_000 && pg.tax_rate > 0.05) {
      monthlyPph = ((pkp - 60_000_000) * pg.tax_rate + 3_000_000) / 12;
    } else if (pkp > 0) {
      monthlyPph = (pkp * pg.tax_rate) / 12;
    } else if (pg.group_name === "KARYAWAN" && pg.tax_rate >= 0.15 && annualIncome > 0) {
      // Matches Excel Gaji!M30 (Keuangan: =M26*M29/12 when PKP=0 & rate=15%)
      monthlyPph = (annualIncome * pg.tax_rate) / 12;
    }

    // Tunjangan Pajak: Pengurus uses Total Penghasilan * Tarif (Excel Gaji row 19);
    // Karyawan & Marketing use Est. PPh bulanan (Excel Gaji rows 31 & 41).
    const monthlyTaxAllowance =
      pg.group_name === "PENGURUS" ? monthlyIncome * pg.tax_rate : monthlyPph;

    const monthlyJamsostek =
      pg.group_name === "KARYAWAN" || pg.group_name === "MARKETING"
        ? pg.base_salary * pg.jamsostek_rate
        : 0;
    const thr = monthlyIncome * pg.thr_multiplier;

    if (pg.group_name === "PENGURUS") {
      pengurusMonthlySalary += monthlyIncome;
      pengurusMonthlyTaxAllowance += monthlyTaxAllowance;
      pengurusThr += thr;
    } else if (pg.group_name === "KARYAWAN") {
      karyawanMonthlySalary += monthlyIncome;
      karyawanMonthlyTaxAllowance += monthlyTaxAllowance;
      karyawanMonthlyJamsostek += monthlyJamsostek;
      karyawanThr += thr;
    } else if (pg.group_name === "MARKETING") {
      marketingMonthlySalary += monthlyIncome;
      marketingMonthlyTaxAllowance += monthlyTaxAllowance;
      marketingMonthlyJamsostek += monthlyJamsostek;
      marketingThr += thr;
    } else if (pg.group_name === "KEAMANAN") {
      keamananMonthly += monthlyIncome;
    }

    return {
      role_name: pg.role_name,
      group_name: pg.group_name,
      monthlyIncome,
      annualIncome,
      ptkp: pg.ptkp,
      pkp,
      monthlyPph,
      monthlyTaxAllowance,
      monthlyJamsostek,
      thr,
    };
  });

  // Amortisasi Sertifikat (240 months) & Penyusutan IUP
  let sertifikatMonthly = 0;
  let iupMonthly = 0;
  let quarryTotalCapex = 0;
  let quarryMonthlyDep = 0;
  let jamrekLimestone = 0;
  let jamrekSiltstone = 0;
  let capexTotal = 0;
  let dampakShlTotalImpact = 0;

  for (const mod of assetModules) {
    if (mod.module_type === "AMORTISASI_SERTIFIKAT") {
      const life = mod.useful_life_months > 0 ? mod.useful_life_months : 240;
      sertifikatMonthly += mod.amount / life;
    } else if (mod.module_type === "PENYUSUTAN_IUP") {
      iupMonthly += mod.amount;
    } else if (mod.module_type === "QUARRY_INFRA") {
      quarryTotalCapex += mod.amount;
      const life = mod.useful_life_months > 0 ? mod.useful_life_months : 600; // 50 tahun * 12 bulan
      quarryMonthlyDep += mod.amount / life;
    } else if (mod.module_type === "JAMREK") {
      const val = mod.amount * mod.percentage;
      if (mod.commodity?.toUpperCase().includes("LIMESTONE")) {
        jamrekLimestone += val;
      } else {
        jamrekSiltstone += val;
      }
    } else if (mod.module_type === "CAPEX") {
      capexTotal += mod.amount;
    } else if (mod.module_type === "DAMPAK_SHL") {
      dampakShlTotalImpact += mod.economic_impact;
    }
  }

  const amortisasiTotalMonthly = sertifikatMonthly + iupMonthly;

  return {
    payroll: {
      pengurusMonthlySalary,
      pengurusMonthlyTaxAllowance,
      pengurusThr,
      karyawanMonthlySalary,
      karyawanMonthlyTaxAllowance,
      karyawanMonthlyJamsostek,
      karyawanThr,
      marketingMonthlySalary,
      marketingMonthlyTaxAllowance,
      marketingMonthlyJamsostek,
      marketingThr,
      keamananMonthly,
      rows: payrollRows,
    },
    amortisasi: {
      sertifikatMonthly,
      iupMonthly,
      totalMonthly: amortisasiTotalMonthly,
      annualTotal: amortisasiTotalMonthly * 12,
    },
    quarryInfra: {
      totalCapex: quarryTotalCapex,
      monthlyDepreciation: quarryMonthlyDep,
      annualDepreciation: quarryMonthlyDep * 12,
    },
    jamrek: {
      limestoneAnnual: jamrekLimestone,
      siltstoneAnnual: jamrekSiltstone,
      totalAnnual: jamrekLimestone + jamrekSiltstone,
    },
    capex: {
      totalAnnual: capexTotal,
    },
    dampakShl: {
      totalEconomicImpact: withShl ? 0 : dampakShlTotalImpact,
      monthlyImpairmentRegular: 150_000_000,
      decemberImpairmentImpact: withShl ? 150_000_000 : 150_000_000 + dampakShlTotalImpact,
    },
  };
}

/**
 * D06 / §5.2: Distribute an edited annual target across unlocked future months.
 * Locked actual months (0..cutoff-1 for PROGNOSA) are NEVER modified.
 * Rounding remainder is placed in the last eligible future month so annual total = exact sum.
 */
export function distributeAnnualTarget(params: {
  item: LineItem;
  newAnnualTarget: number;
  mode: AnnualDistributionMode;
  scenarioType: "PROGNOSA" | "RKAP";
  cutoffMonth: number;
  eventMonths?: number[]; // 0-based indices for EVENT_MONTHS mode
}): (number | null)[] {
  const { item, newAnnualTarget, mode, scenarioType, cutoffMonth, eventMonths } = params;
  const startIdx = scenarioType === "PROGNOSA" ? Math.max(0, Math.min(12, cutoffMonth)) : 0;

  let lockedActualSum = 0;
  for (let m = 0; m < startIdx; m++) {
    lockedActualSum += item.monthly[m] ?? 0;
  }

  const overrides: (number | null)[] = Array.from({ length: 12 }, (_, m) =>
    m < startIdx ? null : (item.manual_overrides?.[m] ?? null)
  );

  const eligibleMonths: number[] = [];
  if (mode === "EVENT_MONTHS" && eventMonths && eventMonths.length > 0) {
    for (const m of eventMonths) {
      if (m >= startIdx && m < 12) eligibleMonths.push(m);
    }
  } else {
    for (let m = startIdx; m < 12; m++) eligibleMonths.push(m);
  }

  if (eligibleMonths.length === 0) return overrides;

  const remainingTarget = Math.max(0, newAnnualTarget - lockedActualSum);

  // Zero out non-eligible future months when using EVENT_MONTHS
  if (mode === "EVENT_MONTHS") {
    const eligibleSet = new Set(eligibleMonths);
    for (let m = startIdx; m < 12; m++) {
      if (!eligibleSet.has(m)) overrides[m] = 0;
    }
  }

  if (mode === "PROPORTIONAL") {
    const baselineWeights = eligibleMonths.map((m) =>
      Math.max(0, item.auto_monthly?.[m] ?? item.monthly[m] ?? 0)
    );
    const weightSum = baselineWeights.reduce((s, v) => s + v, 0);
    if (weightSum > 0) {
      let allocated = 0;
      for (let i = 0; i < eligibleMonths.length; i++) {
        const m = eligibleMonths[i];
        if (i === eligibleMonths.length - 1) {
          overrides[m] = Math.round(remainingTarget - allocated);
        } else {
          const share = Math.round((remainingTarget * baselineWeights[i]) / weightSum);
          overrides[m] = share;
          allocated += share;
        }
      }
      return overrides;
    }
  }

  // Default: EVEN distribution with remainder in last eligible future month
  let allocated = 0;
  for (let i = 0; i < eligibleMonths.length; i++) {
    const m = eligibleMonths[i];
    if (i === eligibleMonths.length - 1) {
      overrides[m] = Math.round(remainingTarget - allocated);
    } else {
      const share = Math.round(remainingTarget / eligibleMonths.length);
      overrides[m] = share;
      allocated += share;
    }
  }

  return overrides;
}

/**
 * Helper: Calculate single line item's monthly values for PROGNOSA or RKAP
 * Implements D06 strict override precedence:
 *   effective = isActualLocked ? actual : (manual_override !== null ? manual_override : auto)
 * Note: 0 is a legitimate explicit override (never falls back to auto).
 */
export function calculateSinglePLLine(
  item: LineItem,
  scenario: FiscalScenario,
  supportModules: SupportModulesResult,
  whatIf?: WhatIfAdjustments
): LineItem {
  const autoMonthly = [...item.monthly];
  while (autoMonthly.length < 12) autoMonthly.push(0);

  const manualOverrides: (number | null)[] = Array.from({ length: 12 }, (_, idx) => {
    const val = item.manual_overrides?.[idx];
    return val === null || val === undefined ? null : val;
  });

  const monthlyTypes = [...(item.monthly_types ?? [])];
  while (monthlyTypes.length < 12) monthlyTypes.push("PROJECTION");

  // G08: Support cutoff_month === 0 (0 actual months, 12 forecast months) cleanly
  const cutoff = Math.max(0, Math.min(12, scenario.cutoff_month));
  const remainingMonths = 12 - cutoff;

  if (scenario.type === "PROGNOSA") {
    // Months 1..cutoff are ACTUAL (locked — overrides never apply to locked actuals)
    for (let m = 0; m < cutoff; m++) {
      monthlyTypes[m] = "ACTUAL";
    }

    // Months cutoff+1..12 are PROJECTION based on projection_method
    if (remainingMonths > 0) {
      let actualSum = 0;
      for (let m = 0; m < cutoff; m++) {
        actualSum += autoMonthly[m] ?? 0;
      }

      for (let m = cutoff; m < 12; m++) {
        monthlyTypes[m] = item.projection_method === "MANUAL" ? "MANUAL" : "PROJECTION";

        if (item.projection_method === "ACTUAL_PLUS_SPLIT") {
          // RESIDUAL_BUDGET: max(0, annual_budget - actualYTD) / remainingMonths (never invents negative expense)
          const remainingBudget = Math.max(0, item.annual_budget - actualSum);
          const rawSplit = remainingBudget / remainingMonths;
          autoMonthly[m] = roundExcel(rawSplit, item.rounding_digits ?? -4);
        } else if (item.projection_method === "FOLLOW_LAST_MONTH") {
          autoMonthly[m] = m > 0 ? (autoMonthly[m - 1] ?? 0) : (autoMonthly[0] ?? 0);
        } else if (item.projection_method === "FACTOR_MULTIPLIER") {
          const baseVal = cutoff > 0 ? (autoMonthly[cutoff - 1] ?? 0) : (autoMonthly[0] ?? 0);
          autoMonthly[m] = Math.round(baseVal * (item.projection_factor || 1));
        } else if (item.projection_method === "MODULE") {
          if (item.module_ref === "AMORTISASI") {
            autoMonthly[m] = supportModules.amortisasi.totalMonthly;
          } else if (item.module_ref === "IMPAIRMENT_SHL") {
            if (m === 11 && !scenario.with_shl) {
              autoMonthly[m] = supportModules.dampakShl.decemberImpairmentImpact;
            } else {
              autoMonthly[m] = supportModules.dampakShl.monthlyImpairmentRegular;
            }
          }
          // INTEREST_SHL is populated in Step 4 (iterative interest loop)
        }
      }
    }
  } else {
    // RKAP: Full 12 months projection driven by Support Modules + optional What-If adjustments
    const p = supportModules.payroll;
    const isFixedScheduleModule =
      item.projection_method === "MODULE" &&
      (item.module_ref === "AMORTISASI" ||
        item.module_ref === "INTEREST_SHL" ||
        item.module_ref === "QUARRY_DEP" ||
        item.module_ref === "QUARRY_CAPEX" ||
        item.module_ref === "JAMREK_PLACEMENT");

    const itemPct = whatIf?.itemPct?.[item.id];
    const catPct =
      whatIf?.categoryPct &&
      Object.entries(whatIf.categoryPct).find(([k]) =>
        `${item.category} ${item.item_name}`.toLowerCase().includes(k.toLowerCase())
      )?.[1];
    const globalPct = whatIf?.globalPct;

    const effectivePct = isFixedScheduleModule
      ? 0
      : (itemPct ?? catPct ?? globalPct ?? 0);

    for (let m = 0; m < 12; m++) {
      monthlyTypes[m] = item.projection_method === "MANUAL" ? "MANUAL" : "PROJECTION";

      if (item.projection_method === "MODULE") {
        if (item.module_ref === "AMORTISASI") {
          autoMonthly[m] = supportModules.amortisasi.totalMonthly;
        } else if (item.module_ref === "QUARRY_DEP") {
          autoMonthly[m] = m >= 6 ? supportModules.quarryInfra.monthlyDepreciation : 0;
        } else if (item.module_ref === "QUARRY_CAPEX") {
          autoMonthly[m] = m >= 1 && m <= 5 ? supportModules.quarryInfra.totalCapex / 5 : 0;
        } else if (item.module_ref === "JAMREK_PLACEMENT") {
          autoMonthly[m] =
            m === 6
              ? supportModules.jamrek.limestoneAnnual
              : m === 7
                ? supportModules.jamrek.siltstoneAnnual
                : 0;
        } else if (item.module_ref === "PAYROLL_MARKETING") {
          const base =
            p.marketingMonthlySalary +
            p.marketingMonthlyTaxAllowance +
            p.marketingMonthlyJamsostek +
            (m === 1 ? p.marketingThr : 0);
          autoMonthly[m] = base * (1 + effectivePct);
        } else if (item.module_ref === "PAYROLL_KARYAWAN_GAJI") {
          autoMonthly[m] = p.karyawanMonthlySalary * (1 + effectivePct);
        } else if (item.module_ref === "PAYROLL_KARYAWAN_EXTRA") {
          const base =
            p.karyawanMonthlyTaxAllowance +
            p.karyawanMonthlyJamsostek +
            (m === 1 ? p.karyawanThr : 0);
          autoMonthly[m] = base * (1 + effectivePct);
        } else if (item.module_ref === "PAYROLL_PENGURUS") {
          const base =
            p.pengurusMonthlySalary +
            p.pengurusMonthlyTaxAllowance +
            (m === 1 ? p.pengurusThr : 0);
          autoMonthly[m] = base * (1 + effectivePct);
        } else if (item.module_ref === "PAYROLL_KEAMANAN") {
          autoMonthly[m] = p.keamananMonthly * (1 + effectivePct);
        } else if (effectivePct !== 0 && item.module_ref !== "INTEREST_SHL") {
          autoMonthly[m] = autoMonthly[m] * (1 + effectivePct);
        }
      } else if (effectivePct !== 0) {
        autoMonthly[m] = autoMonthly[m] * (1 + effectivePct);
      }
    }
  }

  // Apply explicit D06 manual overrides (unlocked months only; 0 is a valid override!)
  const startUnlock = scenario.type === "PROGNOSA" ? cutoff : 0;
  const effectiveMonthly = autoMonthly.map((autoVal, m) => {
    if (m < startUnlock) return autoVal;
    const ov = manualOverrides[m];
    if (ov !== null && Number.isFinite(ov)) {
      monthlyTypes[m] = "MANUAL";
      return ov;
    }
    return autoVal;
  });

  return {
    ...item,
    monthly: effectiveMonthly,
    auto_monthly: autoMonthly,
    manual_overrides: manualOverrides,
    monthly_types: monthlyTypes,
  };
}

/**
 * STEP 2: Calculate Monthly PL Lines (Routine & Non-Routine)
 */
export function calculateMonthlyPLLines(
  lineItems: LineItem[],
  scenario: FiscalScenario,
  supportModules: SupportModulesResult,
  whatIf?: WhatIfAdjustments
): LineItem[] {
  return lineItems.map((item) => {
    if (item.section === "CASH_OUT") {
      return { ...item, monthly: [...item.monthly] };
    }
    return calculateSinglePLLine(item, scenario, supportModules, whatIf);
  });
}

// Baseline non-lagged Opex + Sewa Kantor Cash Out in RKAP 2027 (excl. Adm Bank 250k/bln which is in Others payment)
const RKAP_BASE_OPEX_PL_16 = [
  112_995_000, 322_995_000, 130_995_000, 12_995_000, 17_995_000, 15_995_000,
  32_995_000, 12_995_000, 15_995_000, 12_995_000, 112_995_000, 15_995_000,
];
const RKAP_BASE_OPEX_CASH_16 = [
  12_745_000, 322_745_000, 230_745_000, 12_745_000, 34_545_000, 15_745_000,
  32_745_000, 12_745_000, 15_745_000, 12_745_000, 112_745_000, 15_745_000,
];

function findPlByIdOrSuffix(plList: LineItem[], targetId: string): LineItem | undefined {
  return (
    plList.find((li) => li.id === targetId) ??
    plList.find((li) => li.id.endsWith(`-${targetId}`))
  );
}

/**
 * STEP 3: Calculate Cash Out / Receipts with Time Lag (`cash_lag_months`) & Reactive Module Cascades
 */
export function calculateCashOutWithLag(
  lineItems: LineItem[],
  scenario: FiscalScenario,
  supportModules?: SupportModulesResult,
  loanFacilities?: LoanFacility[],
  loanDrawdowns?: LoanDrawdown[],
  whatIf?: WhatIfAdjustments
): LineItem[] {
  const plItems = lineItems.filter((li) => li.section !== "CASH_OUT");
  const plById = new Map<string, LineItem>();
  for (const li of plItems) {
    plById.set(li.id, li);
  }

  // Build active drawdown totals by facility type ("SHL" | "NP") directly from loanFacilities + loanDrawdowns
  const activeShlIds = new Set(
    (loanFacilities ?? [])
      .filter((f) => f.facility_type === "SHL" && !f.is_existing)
      .map((f) => f.id)
  );
  const activeNpIds = new Set(
    (loanFacilities ?? [])
      .filter((f) => f.facility_type === "NP" && !f.is_existing)
      .map((f) => f.id)
  );

  const shlDrawdownMonthly = new Array(12).fill(0);
  const npDrawdownMonthly = new Array(12).fill(0);
  for (const dd of loanDrawdowns ?? []) {
    if (dd.month < 1 || dd.month > 12) continue;
    const signedAmt = dd.event_type === "REPAY" ? -Math.abs(dd.amount) : dd.amount;
    if (activeShlIds.has(dd.facility_id)) {
      shlDrawdownMonthly[dd.month - 1] += signedAmt;
    } else if (activeNpIds.has(dd.facility_id)) {
      npDrawdownMonthly[dd.month - 1] += signedAmt;
    }
  }

  const startMonth =
    scenario.type === "PROGNOSA" ? Math.max(0, Math.min(12, scenario.cutoff_month)) : 0;

  // Helper to resolve What-If multiplier for RKAP payroll categories
  const getPayrollWhatIfFactor = (plId: string, baseMonthly: number, monthIdx: number): number => {
    if (scenario.type !== "RKAP" || !whatIf) return 1;
    const plItem = findPlByIdOrSuffix(plItems, plId);
    if (!plItem || baseMonthly <= 0) return 1;
    const actualVal = plItem.monthly[monthIdx] ?? 0;
    return actualVal / baseMonthly;
  };

  return lineItems.map((item) => {
    if (item.section !== "CASH_OUT") return item;

    const monthly = [...item.monthly];
    while (monthly.length < 12) monthly.push(0);

    const ref = item.module_ref;

    // 1. Dynamic Loan Drawdowns (single source of truth from loanFacilities + loanDrawdowns)
    if (
      (ref === "CF_DRAWDOWN_SHL" || item.cf_category === "Drawdown (SHL)") &&
      loanFacilities !== undefined
    ) {
      for (let m = 0; m < 12; m++) {
        if (!scenario.with_shl && (scenario.type === "RKAP" || m >= startMonth)) {
          monthly[m] = 0;
        } else {
          monthly[m] = shlDrawdownMonthly[m];
        }
      }
      return { ...item, monthly };
    }

    if (
      (ref === "CF_DRAWDOWN_NP" || item.cf_category === "Drawdown (NP)") &&
      loanFacilities !== undefined
    ) {
      for (let m = 0; m < 12; m++) {
        monthly[m] = npDrawdownMonthly[m];
      }
      return { ...item, monthly };
    }

    // 2. Generic linked PL item with time lag & optional rule-driven cash_timing_offsets (G11)
    if (
      item.linked_pl_item_id &&
      (item.projection_method !== "MANUAL" || ref === "CF_LINKED_PL")
    ) {
      const plSource =
        plById.get(item.linked_pl_item_id) ??
        findPlByIdOrSuffix(plItems, item.linked_pl_item_id);
      if (plSource) {
        const lag = Math.max(0, Math.min(11, item.cash_lag_months || 0));
        for (let m = startMonth; m < 12; m++) {
          const sourceIdx = m - lag;
          const baseVal = sourceIdx >= 0 ? (plSource.monthly[sourceIdx] ?? 0) : 0;
          const timingOffset = item.cash_timing_offsets?.[m] ?? 0;
          monthly[m] = baseVal + timingOffset;
        }
      }
      return { ...item, monthly };
    }

    // 3. RKAP Reactive Cash Out Modules (rule-driven cash_timing_offsets for 2028+; legacy RKAP 2027 parity preserved)
    if (ref === "CF_RKAP_SUPPLIERS") {
      const jasaTambang = findPlByIdOrSuffix(plItems, "r-pl-2");
      const jamuanPasar = findPlByIdOrSuffix(plItems, "r-pl-8");
      const sekuriti = findPlByIdOrSuffix(plItems, "r-pl-12");
      const oliPemel = findPlByIdOrSuffix(plItems, "r-pl-14");
      const opexLain = findPlByIdOrSuffix(plItems, "r-pl-16");
      const useLegacy2027Timing =
        scenario.year === 2027 && (!item.cash_timing_offsets || item.cash_timing_offsets.length === 0);

      for (let m = startMonth; m < 12; m++) {
        const jtCash = m >= 3 ? (jasaTambang?.monthly[m - 3] ?? 0) : 0;
        const jpCash = jamuanPasar?.monthly[m] ?? 0;
        const sekCash = sekuriti?.monthly[m] ?? 0;
        const oliCash = oliPemel?.monthly[m] ?? 0;
        let opexCash: number;
        if (useLegacy2027Timing) {
          const opexDelta =
            (opexLain?.monthly[m] ?? RKAP_BASE_OPEX_PL_16[m]) - RKAP_BASE_OPEX_PL_16[m];
          opexCash = RKAP_BASE_OPEX_CASH_16[m] + opexDelta;
        } else {
          opexCash = (opexLain?.monthly[m] ?? 0) + (item.cash_timing_offsets?.[m] ?? 0);
        }
        monthly[m] = jtCash + jpCash + sekCash + oliCash + opexCash;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_RKAP_EMPLOYEES" && supportModules) {
      const p = supportModules.payroll;
      for (let m = startMonth; m < 12; m++) {
        const kFactor = getPayrollWhatIfFactor("r-pl-9", p.karyawanMonthlySalary, m);
        const pBase = p.pengurusMonthlySalary + p.pengurusMonthlyTaxAllowance + (m === 1 ? p.pengurusThr : 0);
        const pFactor = getPayrollWhatIfFactor("r-pl-11", pBase, m);
        const mBase =
          p.marketingMonthlySalary +
          p.marketingMonthlyTaxAllowance +
          p.marketingMonthlyJamsostek +
          (m === 1 ? p.marketingThr : 0);
        const mFactor = getPayrollWhatIfFactor("r-pl-7", mBase, m);

        const karPay = (p.karyawanMonthlySalary + (m === 1 ? p.karyawanThr : 0)) * kFactor;
        const pengPay = (p.pengurusMonthlySalary + (m === 1 ? p.pengurusThr : 0)) * pFactor;
        const mktPay = (p.marketingMonthlySalary + (m === 1 ? p.marketingThr : 0)) * mFactor;
        monthly[m] = karPay + pengPay + mktPay;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_RKAP_TAX" && supportModules) {
      const p = supportModules.payroll;
      const retribusi = findPlByIdOrSuffix(plItems, "r-pl-3");
      const pbbPnbp = findPlByIdOrSuffix(plItems, "r-pl-17");

      for (let m = startMonth; m < 12; m++) {
        const kExtraBase = p.karyawanMonthlyTaxAllowance + p.karyawanMonthlyJamsostek + (m === 1 ? p.karyawanThr : 0);
        const kFactor = getPayrollWhatIfFactor("r-pl-10", kExtraBase, m);
        const pBase = p.pengurusMonthlySalary + p.pengurusMonthlyTaxAllowance + (m === 1 ? p.pengurusThr : 0);
        const pFactor = getPayrollWhatIfFactor("r-pl-11", pBase, m);
        const mBase =
          p.marketingMonthlySalary +
          p.marketingMonthlyTaxAllowance +
          p.marketingMonthlyJamsostek +
          (m === 1 ? p.marketingThr : 0);
        const mFactor = getPayrollWhatIfFactor("r-pl-7", mBase, m);

        const payrollTax =
          p.karyawanMonthlyTaxAllowance * kFactor +
          p.pengurusMonthlyTaxAllowance * pFactor +
          p.marketingMonthlyTaxAllowance * mFactor;
        const retribCash = m >= 1 ? (retribusi?.monthly[m - 1] ?? 0) : 0;
        const pbbCash = pbbPnbp?.monthly[m] ?? 0;
        monthly[m] = payrollTax + retribCash + pbbCash;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_RKAP_OTHERS" && supportModules) {
      const p = supportModules.payroll;
      for (let m = startMonth; m < 12; m++) {
        const kExtraBase = p.karyawanMonthlyTaxAllowance + p.karyawanMonthlyJamsostek + (m === 1 ? p.karyawanThr : 0);
        const kFactor = getPayrollWhatIfFactor("r-pl-10", kExtraBase, m);
        const mBase =
          p.marketingMonthlySalary +
          p.marketingMonthlyTaxAllowance +
          p.marketingMonthlyJamsostek +
          (m === 1 ? p.marketingThr : 0);
        const mFactor = getPayrollWhatIfFactor("r-pl-7", mBase, m);
        const admBank = 250_000; // Rp 3.000.000 / 12
        monthly[m] =
          p.karyawanMonthlyJamsostek * kFactor +
          p.marketingMonthlyJamsostek * mFactor +
          admBank;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_RKAP_CAPEX") {
      const hgbCapex = findPlByIdOrSuffix(plItems, "r-nr-1");
      const quarryCapex = findPlByIdOrSuffix(plItems, "r-nr-3");
      for (let m = startMonth; m < 12; m++) {
        const hgbCash = hgbCapex?.monthly[m] ?? 0;
        const quarryCash = m >= 1 ? (quarryCapex?.monthly[m - 1] ?? 0) : 0; // Lag 1 month (Feb-Jun -> Mar-Jul)
        monthly[m] = hgbCash + quarryCash;
      }
      return { ...item, monthly };
    }

    // 4. Prognosa 2026 Reactive Cash Out Modules (exact Excel sheet 'Prog' Sep-Des formulas; Jan..cutoff remain actual)
    if (ref === "CF_PROG_EMPLOYEES") {
      const gajiKar = findPlByIdOrSuffix(plItems, "p-pl-3");
      const thrKar = findPlByIdOrSuffix(plItems, "p-pl-6");
      const honPeng = findPlByIdOrSuffix(plItems, "p-pl-7");
      const thrPeng = findPlByIdOrSuffix(plItems, "p-pl-9");
      for (let m = startMonth; m < 12; m++) {
        monthly[m] =
          (gajiKar?.monthly[m] ?? 0) +
          (thrKar?.monthly[m] ?? 0) +
          (honPeng?.monthly[m] ?? 0) +
          (thrPeng?.monthly[m] ?? 0);
      }
      return { ...item, monthly };
    }

    if (ref === "CF_PROG_TAX") {
      const tunjPjkKar = findPlByIdOrSuffix(plItems, "p-pl-4");
      const tunjPjkPeng = findPlByIdOrSuffix(plItems, "p-pl-8");
      const pbb = findPlByIdOrSuffix(plItems, "p-pl-26");
      const pnbpSs = findPlByIdOrSuffix(plItems, "p-pl-27");
      const pnbpLs = findPlByIdOrSuffix(plItems, "p-pl-28");
      for (let m = startMonth; m < 12; m++) {
        let val = tunjPjkKar?.monthly[m] ?? 0;
        if (m === 11) {
          // Prog!Q151: Tunjangan Pajak Pengurus proyeksi dibayar sekaligus Desember + PBB/PNBP Nov (lag 1 bln)
          let pengTaxProjSum = 0;
          for (let k = startMonth; k < 12; k++) {
            pengTaxProjSum += tunjPjkPeng?.monthly[k] ?? 0;
          }
          val +=
            pengTaxProjSum +
            (pbb?.monthly[10] ?? 0) +
            (pnbpSs?.monthly[10] ?? 0) +
            (pnbpLs?.monthly[10] ?? 0);
        }
        monthly[m] = val;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_PROG_SUPPLIERS") {
      const internet = findPlByIdOrSuffix(plItems, "p-pl-12");
      const oli = findPlByIdOrSuffix(plItems, "p-pl-13");
      const decLumpIds = [
        "p-pl-10", "p-pl-14", "p-pl-15", "p-pl-16", "p-pl-17", "p-pl-18",
        "p-pl-19", "p-pl-22", "p-pl-23", "p-pl-24", "p-pl-25", "p-pl-34", "p-nr-3",
      ];
      for (let m = startMonth; m < 12; m++) {
        let val = (internet?.monthly[m] ?? 0) + (oli?.monthly[m] ?? 0);
        if (m === 11) {
          for (const id of decLumpIds) {
            const src = findPlByIdOrSuffix(plItems, id);
            if (!src) continue;
            for (let k = startMonth; k < 12; k++) {
              val += src.monthly[k] ?? 0;
            }
          }
        }
        monthly[m] = val;
      }
      return { ...item, monthly };
    }

    if (ref === "CF_PROG_OTHERS") {
      const jamsostek = findPlByIdOrSuffix(plItems, "p-pl-5");
      const admBank = findPlByIdOrSuffix(plItems, "p-pl-20");
      for (let m = startMonth; m < 12; m++) {
        let val = jamsostek?.monthly[m] ?? 0;
        if (m === 11) {
          for (let k = startMonth; k < 12; k++) {
            val += admBank?.monthly[k] ?? 0;
          }
        }
        monthly[m] = val;
      }
      return { ...item, monthly };
    }

    // Legacy fallback: Skenario Tanpa SHL removes projected Drawdown (SHL) from CF
    if (!scenario.with_shl && item.cf_category === "Drawdown (SHL)") {
      for (let m = startMonth; m < 12; m++) {
        monthly[m] = 0;
      }
    }

    return {
      ...item,
      monthly,
    };
  });
}

/**
 * STEP 4: Iterative ACT/360 Segment Interest Calculation (D04 / §5.4, Loop until diff < Rp 1)
 * Supports date-segmented draws, repayments, rate changes, leap years, and planned Day-1 defaults.
 */
export function calculateIterativeInterest(
  lineItems: LineItem[],
  loanFacilities: LoanFacility[],
  loanDrawdowns: LoanDrawdown[],
  scenario: FiscalScenario
): {
  interest: IterativeInterestResult;
  updatedLineItems: LineItem[];
} {
  // Group dated drawdown/repayment events per facility
  const facilityEventsMap = new Map<string, LoanDrawdown[]>();
  for (const fac of loanFacilities) {
    facilityEventsMap.set(fac.id, []);
  }
  for (const dd of loanDrawdowns) {
    const arr = facilityEventsMap.get(dd.facility_id);
    if (arr && dd.month >= 1 && dd.month <= 12) {
      arr.push(dd);
    }
  }

  // Also check CF Drawdown (SHL) / Drawdown (NP) line items for dynamic link
  const shlDrawdownLine = lineItems.find(
    (li) => li.section === "CASH_OUT" && li.cf_category === "Drawdown (SHL)"
  );
  const npDrawdownLine = lineItems.find(
    (li) => li.section === "CASH_OUT" && li.cf_category === "Drawdown (NP)"
  );

  let prevTotalInterest = -1;
  let lastDiff = Number.POSITIVE_INFINITY;
  let iterationsUsed = 0;
  let converged = false;

  let facilitySchedules: InterestFacilitySchedule[] = [];
  let monthlyTotalRupiah = new Array(12).fill(0);

  for (let iter = 1; iter <= MAX_ITERATIONS; iter++) {
    iterationsUsed = iter;
    monthlyTotalRupiah = new Array(12).fill(0);

    facilitySchedules = loanFacilities.map((fac) => {
      const monthlyRupiah = new Array(12).fill(0);
      const monthlyBalanceRupiah = new Array(12).fill(0);
      const explicitEvents = facilityEventsMap.get(fac.id) ?? [];

      // If non-existing facility has no explicit drawdowns, sync from CF Drawdown line
      const hasExplicitEvents = explicitEvents.some((ev) => ev.amount !== 0);
      let effectiveEvents: LoanDrawdown[] = explicitEvents;
      if (!hasExplicitEvents && !fac.is_existing) {
        const cfSource =
          fac.facility_type === "SHL"
            ? shlDrawdownLine?.monthly
            : fac.facility_type === "NP"
              ? npDrawdownLine?.monthly
              : undefined;
        if (cfSource) {
          effectiveEvents = cfSource
            .map((amt, idx) => ({
              facility_id: fac.id,
              month: idx + 1,
              amount: amt,
            }))
            .filter((ev) => ev.amount !== 0);
        }
      }

      let runningPrincipal = fac.is_existing ? fac.principal : 0;

      for (let m = 0; m < 12; m++) {
        const monthEvents = effectiveEvents
          .filter((ev) => ev.month === m + 1)
          .map((ev) => {
            // For Tanpa SHL scenario, new SHL drawdowns after cutoff are zeroed
            if (
              !fac.is_existing &&
              !scenario.with_shl &&
              fac.facility_type === "SHL" &&
              (scenario.type === "RKAP" || m >= scenario.cutoff_month) &&
              ev.event_type !== "REPAY" &&
              ev.amount > 0
            ) {
              return { ...ev, amount: 0 };
            }
            return ev;
          });

        const { interestRupiah, closingPrincipal } =
          calculateMonthlyFacilityAct360Interest({
            year: scenario.year,
            month: m + 1,
            openingPrincipal: runningPrincipal,
            facility: fac,
            monthDrawdowns: monthEvents,
          });

        runningPrincipal = closingPrincipal;
        monthlyBalanceRupiah[m] = closingPrincipal;
        monthlyRupiah[m] = interestRupiah;
        monthlyTotalRupiah[m] += interestRupiah;
      }

      const totalInterestRupiah = monthlyRupiah.reduce((s, v) => s + v, 0);
      return {
        facility_id: fac.id,
        facility_name: fac.facility_name,
        facility_type: fac.facility_type,
        principal: fac.is_existing ? fac.principal : runningPrincipal,
        limit_amount: fac.limit_amount ?? null,
        annual_rate: fac.annual_rate,
        day_basis: 360 as const,
        monthlyBalanceRupiah,
        monthlyInterestRupiah: monthlyRupiah,
        monthlyInterestMillions: monthlyRupiah.map(toMillions),
        totalInterestRupiah,
        totalInterestMillions: toMillions(totalInterestRupiah),
      };
    });

    const currentTotal = monthlyTotalRupiah.reduce((s, v) => s + v, 0);
    if (prevTotalInterest >= 0) {
      lastDiff = Math.abs(currentTotal - prevTotalInterest);
      if (lastDiff < INTEREST_CONVERGENCE_TOLERANCE_RP) {
        converged = true;
        break;
      }
    }
    prevTotalInterest = currentTotal;
  }

  // Inject calculated interest into the Beban bunga SHL line item (unless manually overridden)
  const updatedLineItems = lineItems.map((li) => {
    if (li.section !== "CASH_OUT" && li.module_ref === "INTEREST_SHL") {
      const autoMonthly = [...(li.auto_monthly ?? li.monthly)];
      const monthly = [...li.monthly];
      const startMonth = scenario.type === "PROGNOSA" ? scenario.cutoff_month : 0;
      for (let m = startMonth; m < 12; m++) {
        autoMonthly[m] = monthlyTotalRupiah[m];
        const manualOv = li.manual_overrides?.[m];
        monthly[m] =
          manualOv !== null && manualOv !== undefined && Number.isFinite(manualOv)
            ? manualOv
            : monthlyTotalRupiah[m];
      }
      return { ...li, monthly, auto_monthly: autoMonthly };
    }
    return li;
  });

  const totalInterestRupiah = monthlyTotalRupiah.reduce((s, v) => s + v, 0);

  return {
    interest: {
      facilities: facilitySchedules,
      monthlyTotalRupiah,
      monthlyTotalMillions: monthlyTotalRupiah.map(toMillions),
      totalInterestRupiah,
      totalInterestMillions: toMillions(totalInterestRupiah),
      iterationsUsed,
      lastDiffRupiah: Number.isFinite(lastDiff) ? lastDiff : 0,
      converged,
    },
    updatedLineItems,
  };
}

/**
 * STEP 5: Post Double-Entry Debet/Kredit to Trial Balance & Aggregate Detil LR
 */
export function postToTrialBalanceAndDetilLR(
  lineItems: LineItem[],
  coaAccounts: CoaAccount[],
  openingBalances: OpeningBalance[],
  scenario: FiscalScenario,
  loanFacilities?: LoanFacility[],
  loanDrawdowns?: LoanDrawdown[],
  baselineExistingShlPrincipal?: number
): {
  trialBalance: TrialBalanceRow[];
  unmappedAccounts: TrialBalanceRow[];
  detilLR: DetilLRRow[];
  journalBalance: JournalBalanceSummary;
} {
  const coaMap = new Map<string, CoaAccount>();
  for (const acc of coaAccounts) {
    coaMap.set(acc.account_code, acc);
  }

  const openingMap = new Map<string, number>();
  for (const ob of openingBalances) {
    openingMap.set(ob.account_code, (openingMap.get(ob.account_code) ?? 0) + ob.amount);
  }

  const tbMap = new Map<string, TrialBalanceRow>();

  const ensureAccount = (code: string): TrialBalanceRow => {
    let row = tbMap.get(code);
    if (!row) {
      const meta = coaMap.get(code);
      row = {
        account_code: code,
        account_name: meta?.account_name ?? `UNREGISTERED GL /${code}`,
        statement_type: meta?.statement_type ?? (code.startsWith("4") || code.startsWith("5") || code.startsWith("6") || code.startsWith("7") || code.startsWith("8") ? "PL" : "NERACA"),
        report_line: meta?.report_line ?? null,
        opening_balance: openingMap.get(code) ?? 0,
        monthly_mutations: new Array(12).fill(0),
        closing_balance: openingMap.get(code) ?? 0,
        is_unmapped: !meta || !meta.report_line,
        source_items: [],
      };
      tbMap.set(code, row);
    }
    return row;
  };

  // Seed all COA accounts and opening balances
  for (const acc of coaAccounts) {
    ensureAccount(acc.account_code);
  }
  for (const ob of openingBalances) {
    ensureAccount(ob.account_code);
  }

  // For PROGNOSA, opening balances represent YTD up to cutoff_month (e.g. Aug = month 8),
  // so only post projected months (cutoff..11) to TB to avoid double-counting actuals already in opening_balances.
  // For RKAP, opening balances are Jan 1 (from prior year ending), so post all 12 months (0..11).
  const postingStartMonth =
    scenario.type === "PROGNOSA" ? Math.max(0, Math.min(12, scenario.cutoff_month)) : 0;

  const detilLRMap = new Map<string, number[]>();
  const monthlyPostingNet = new Array<number>(12).fill(0);
  const imbalancedEvents: string[] = [];
  let postedEventCount = 0;

  for (const item of lineItems) {
    // Aggregate Detil LR from PL sections
    if (item.section !== "CASH_OUT" && item.lr_category) {
      const existing = detilLRMap.get(item.lr_category) ?? new Array(12).fill(0);
      for (let m = 0; m < 12; m++) {
        existing[m] += item.monthly[m] ?? 0;
      }
      detilLRMap.set(item.lr_category, existing);
    }

    // Post double-entry to Trial Balance (with per-event debit=credit verification, G17)
    if (item.debit_account && item.credit_account) {
      const drRow = ensureAccount(item.debit_account);
      const crRow = ensureAccount(item.credit_account);

      let postedTotal = 0;
      for (let m = postingStartMonth; m < 12; m++) {
        const amt = roundCents(item.monthly[m] ?? 0);
        if (amt !== 0) {
          drRow.monthly_mutations[m] = roundCents(drRow.monthly_mutations[m] + amt);
          crRow.monthly_mutations[m] = roundCents(crRow.monthly_mutations[m] - amt);
          monthlyPostingNet[m] = roundCents(monthlyPostingNet[m] + amt - amt);
          postedTotal = roundCents(postedTotal + amt);
          postedEventCount++;
        }
      }

      if (postedTotal !== 0) {
        drRow.source_items.push({
          item_id: item.id,
          item_name: item.item_name,
          side: "DEBIT",
          total: postedTotal,
        });
        crRow.source_items.push({
          item_id: item.id,
          item_name: item.item_name,
          side: "CREDIT",
          total: -postedTotal,
        });
      }
    } else if (item.debit_account || item.credit_account) {
      // One-sided posting would break double-entry accounting!
      const nonZero = item.monthly.slice(postingStartMonth).some((v) => Math.abs(v ?? 0) > 0.01);
      if (nonZero) {
        imbalancedEvents.push(`${item.id} (${item.item_name})`);
      }
    }
  }

  // Dynamic existing SHL principal adjustment:
  // If user deletes or edits existing SHL facilities (or removes all SHL facilities),
  // adjust 21421049 (Utang SHL) with balanced counter-entry on 34110003 (Ekuitas) so
  // Neraca Utang SHL immediately drops (to Rp 0 when all SHL removed) AND Balance Diff stays Rp 0.
  if (loanFacilities !== undefined) {
    const openingShlRaw = openingMap.get("21421049") ?? 0; // Negative (credit balance)
    const openingShlDebt = Math.max(0, -openingShlRaw);
    if (openingShlDebt > 0) {
      const activeShlFacilities = loanFacilities.filter((f) => f.facility_type === "SHL");
      const existingShlSum = activeShlFacilities
        .filter((f) => f.is_existing)
        .reduce((s, f) => s + Math.max(0, f.principal), 0);

      // For PROGNOSA, pre-cutoff drawdowns (e.g. SHL VI Jan 1,683 jt) are already inside opening balance 21421049
      let preCutoffShlDrawdownSum = 0;
      if (scenario.type === "PROGNOSA") {
        const nonExistingShlIds = new Set(
          activeShlFacilities.filter((f) => !f.is_existing).map((f) => f.id)
        );
        for (const dd of loanDrawdowns ?? []) {
          if (nonExistingShlIds.has(dd.facility_id) && dd.month <= scenario.cutoff_month) {
            preCutoffShlDrawdownSum += Math.max(0, dd.amount);
          }
        }
      }

      const currentExistingShl = existingShlSum + preCutoffShlDrawdownSum;
      const shouldZeroAllShl = activeShlFacilities.length === 0 || currentExistingShl === 0;
      const baseline =
        baselineExistingShlPrincipal !== undefined
          ? baselineExistingShlPrincipal
          : shouldZeroAllShl
            ? openingShlDebt
            : currentExistingShl;

      let targetOpeningShl = openingShlDebt;
      if (shouldZeroAllShl) {
        targetOpeningShl = 0;
      } else if (Math.abs(currentExistingShl - baseline) > 0.01) {
        targetOpeningShl = Math.max(0, openingShlDebt + (currentExistingShl - baseline));
      }

      const debtReduction = openingShlDebt - targetOpeningShl; // positive = debt reduced/deleted
      if (Math.abs(debtReduction) > 0.01) {
        const shlRow = ensureAccount("21421049");
        const eqRow = ensureAccount("34110003");
        shlRow.monthly_mutations[0] += debtReduction;
        eqRow.monthly_mutations[0] -= debtReduction;
        shlRow.source_items.push({
          item_id: "shl-principal-adj",
          item_name:
            targetOpeningShl === 0
              ? "Penghapusan Seluruh Fasilitas SHL (Utang SHL = 0)"
              : "Penyesuaian Pokok Fasilitas SHL",
          side: debtReduction >= 0 ? "DEBIT" : "CREDIT",
          total: debtReduction,
        });
        eqRow.source_items.push({
          item_id: "shl-principal-adj",
          item_name: "Penyeimbang Penghapusan / Penyesuaian SHL",
          side: debtReduction >= 0 ? "CREDIT" : "DEBIT",
          total: -debtReduction,
        });
      }
    }
  }

  // Finalize closing balances
  const trialBalance: TrialBalanceRow[] = [];
  for (const row of tbMap.values()) {
    const mutationSum = row.monthly_mutations.reduce((s, v) => s + v, 0);
    row.closing_balance = row.opening_balance + mutationSum;
    trialBalance.push(row);
  }

  trialBalance.sort((a, b) => a.account_code.localeCompare(b.account_code));
  const unmappedAccounts = trialBalance.filter(
    (r) => r.is_unmapped && (Math.abs(r.closing_balance) > 0.01 || r.source_items.length > 0)
  );

  const detilLR: DetilLRRow[] = Array.from(detilLRMap.entries()).map(([category, monthly]) => ({
    category,
    monthly,
    total: monthly.reduce((s, v) => s + v, 0),
  }));

  // Verify monthly Trial Balance mutation sums across all 12 months (G17)
  const monthlyTbTotals = new Array<number>(12).fill(0);
  for (const row of trialBalance) {
    for (let m = 0; m < 12; m++) {
      monthlyTbTotals[m] += row.monthly_mutations[m] ?? 0;
    }
  }
  const maxMonthlyImbalanceRupiah = Math.max(
    0,
    ...monthlyTbTotals.map((v) => Math.abs(v)),
    ...monthlyPostingNet.map((v) => Math.abs(v))
  );
  const journalBalance: JournalBalanceSummary = {
    balanced: maxMonthlyImbalanceRupiah < 1 && imbalancedEvents.length === 0,
    maxMonthlyImbalanceRupiah: roundCents(maxMonthlyImbalanceRupiah),
    eventCount: postedEventCount,
    imbalancedEvents,
  };

  return { trialBalance, unmappedAccounts, detilLR, journalBalance };
}

/**
 * STEP 6 & 7: Generate Financial Statements (PL, CF, Neraca in Jutaan Rupiah) & Validate Balance
 */
export function generateStatements(
  lineItems: LineItem[],
  trialBalance: TrialBalanceRow[],
  beginningCashRupiah: number,
  options?: {
    scenario?: FiscalScenario;
    cashBeforeNewShlM?: number[];
    autoProposedShlM?: number[];
  }
): {
  pl: PLStatement;
  cf: CFStatement;
  neraca: NeracaStatement;
} {
  // ---- 6A. PROFIT & LOSS (PL) ----
  const plItems = lineItems.filter((li) => li.section !== "CASH_OUT");

  const sumByLrCategory = (predicate: (cat: string) => boolean): { total: number; monthly: number[]; ids: string[]; gls: string[] } => {
    const monthly = new Array(12).fill(0);
    const ids: string[] = [];
    const glSet = new Set<string>();
    for (const item of plItems) {
      const cat = (item.lr_category ?? "").trim();
      if (predicate(cat)) {
        ids.push(item.id);
        if (item.debit_account) glSet.add(item.debit_account);
        if (item.credit_account) glSet.add(item.credit_account);
        for (let m = 0; m < 12; m++) {
          monthly[m] += item.monthly[m] ?? 0;
        }
      }
    }
    return {
      total: monthly.reduce((s, v) => s + v, 0),
      monthly,
      ids,
      gls: Array.from(glSet),
    };
  };

  const sales = sumByLrCategory((c) => c === "Domestik" || c === "Ekspor");
  const hpp = sumByLrCategory(
    (c) =>
      c.endsWith("HPP") ||
      c === "Selisih Persediaan" ||
      c === "Selisih Persediaan HPP"
  );
  const admUmum = sumByLrCategory(
    (c) =>
      c === "Energi Listrik" ||
      c === "Tenaga Kerja" ||
      c === "Pemeliharaan" ||
      c === "Deplesi, Penyusutan & Amortisasi" ||
      c === "Urusan Umum dan Administrasi Kantor" ||
      c === "Pajak & Asuransi"
  );
  const pemasaran = sumByLrCategory(
    (c) => c.endsWith("Pasar") || c.includes("Pemasaran")
  );
  const bebanBunga = sumByLrCategory((c) => c === "Beban Bunga");
  const lainLain = sumByLrCategory(
    (c) => c.toLowerCase() === "pendapatan lain-lain"
  );
  const pendapatanBunga = sumByLrCategory((c) => c === "Pendapatan Bunga");
  const selisihKurs = sumByLrCategory((c) => c.toLowerCase() === "selisih kurs");
  const pphBadan = sumByLrCategory(
    (c) => c.toLowerCase() === "pph badan" || c.toLowerCase() === "pajak badan"
  );
  const penyusutan = sumByLrCategory((c) => c.includes("Penyusutan & Amortisasi"));

  // Convert full Rupiah to Jutaan Rupiah ONLY at statement layer (consistent unit scale §7.5)
  const penjualanNetto = toMillions(sales.total);
  const hppM = toMillions(hpp.total);
  const labaKotor = penjualanNetto - hppM;
  const admUmumM = toMillions(admUmum.total);
  const pemasaranM = toMillions(pemasaran.total);
  const bebanUsaha = admUmumM + pemasaranM;
  const labaUsahaSebelumBunga = labaKotor - bebanUsaha;
  const bebanBungaM = toMillions(bebanBunga.total);
  const labaUsahaSetelahBunga = labaUsahaSebelumBunga - bebanBungaM;
  // Note: In source model, Impairment & other expenses are stored as positive amounts under Pendapatan Lain-Lain,
  // representing net expense (negative impact on profit).
  const pendapatanBebanLainM = -toMillions(lainLain.total);
  // Pendapatan bunga is stored negative in expense block (credit income), so negate to show positive income
  const pendapatanBungaM = -toMillions(pendapatanBunga.total);
  const selisihKursM = -toMillions(selisihKurs.total);
  const labaSebelumPajak =
    labaUsahaSetelahBunga + pendapatanBebanLainM + pendapatanBungaM + selisihKursM;
  const pphBadanM = toMillions(pphBadan.total);
  const labaSetelahPajak = labaSebelumPajak - pphBadanM;
  const penyusutanM = toMillions(penyusutan.total);
  // §7.5 Canonical EBITDA = Operating Profit Before Interest + D&A exactly ONCE
  const ebitda = labaUsahaSebelumBunga + penyusutanM;

  // §5.2 & §7.5 Operational volume driver, weighted ASP, and correct Margin formulas (never revenue + EBITDA/revenue!)
  const defaultVolumeTon =
    options?.scenario?.operational_volume_ton !== undefined
      ? options.scenario.operational_volume_ton
      : options?.scenario?.type === "RKAP"
        ? 60_000
        : 0;
  const volumeTon = Math.max(0, defaultVolumeTon);
  const weightedAspRupiah = volumeTon > 0 ? sales.total / volumeTon : null;
  const grossMarginPct = Math.abs(penjualanNetto) > 1e-9 ? labaKotor / penjualanNetto : null;
  const ebitdaMarginPct = Math.abs(penjualanNetto) > 1e-9 ? ebitda / penjualanNetto : null;

  const plLines: StatementLine[] = [
    {
      key: "penjualan_netto",
      label: "Hasil Penjualan Netto",
      amountMillions: penjualanNetto,
      monthlyMillions: sales.monthly.map(toMillions),
      sourceItemIds: sales.ids,
      glAccounts: sales.gls,
    },
    {
      key: "hpp",
      label: "Harga Pokok Penjualan",
      amountMillions: hppM,
      monthlyMillions: hpp.monthly.map(toMillions),
      sourceItemIds: hpp.ids,
      glAccounts: hpp.gls,
    },
    {
      key: "laba_kotor",
      label: "Laba Kotor",
      isSubtotal: true,
      amountMillions: labaKotor,
    },
    {
      key: "adm_umum",
      label: "Beban Administrasi & Umum",
      indent: 1,
      amountMillions: admUmumM,
      monthlyMillions: admUmum.monthly.map(toMillions),
      sourceItemIds: admUmum.ids,
      glAccounts: admUmum.gls,
    },
    {
      key: "pemasaran",
      label: "Beban Pemasaran / Penjualan",
      indent: 1,
      amountMillions: pemasaranM,
      monthlyMillions: pemasaran.monthly.map(toMillions),
      sourceItemIds: pemasaran.ids,
      glAccounts: pemasaran.gls,
    },
    {
      key: "jumlah_beban_usaha",
      label: "Jumlah Beban Usaha",
      isSubtotal: true,
      amountMillions: bebanUsaha,
    },
    {
      key: "laba_usaha_sebelum_bunga",
      label: "Laba Usaha Sebelum Bunga",
      isSubtotal: true,
      amountMillions: labaUsahaSebelumBunga,
    },
    {
      key: "beban_bunga",
      label: "Beban Bunga",
      amountMillions: bebanBungaM,
      monthlyMillions: bebanBunga.monthly.map(toMillions),
      sourceItemIds: bebanBunga.ids,
      glAccounts: bebanBunga.gls,
    },
    {
      key: "laba_usaha_setelah_bunga",
      label: "Laba Usaha Setelah Bunga",
      isSubtotal: true,
      amountMillions: labaUsahaSetelahBunga,
    },
    {
      key: "lain_lain",
      label: "Pendapatan (Beban) Lain-lain",
      amountMillions: pendapatanBebanLainM,
      monthlyMillions: lainLain.monthly.map((v) => -toMillions(v)),
      sourceItemIds: lainLain.ids,
      glAccounts: lainLain.gls,
    },
    {
      key: "pendapatan_bunga",
      label: "Pendapatan Bunga",
      amountMillions: pendapatanBungaM,
      monthlyMillions: pendapatanBunga.monthly.map((v) => -toMillions(v)),
      sourceItemIds: pendapatanBunga.ids,
      glAccounts: pendapatanBunga.gls,
    },
    {
      key: "selisih_kurs",
      label: "Selisih Kurs",
      amountMillions: selisihKursM,
    },
    {
      key: "laba_sebelum_pajak",
      label: "Laba Sebelum Pajak",
      isSubtotal: true,
      amountMillions: labaSebelumPajak,
    },
    {
      key: "pph_badan",
      label: "PPh Badan",
      amountMillions: pphBadanM,
    },
    {
      key: "laba_setelah_pajak",
      label: "Laba Setelah Pajak",
      isTotal: true,
      amountMillions: labaSetelahPajak,
    },
    {
      key: "penyusutan",
      label: "Penyusutan & Amortisasi",
      amountMillions: penyusutanM,
      monthlyMillions: penyusutan.monthly.map(toMillions),
      sourceItemIds: penyusutan.ids,
      glAccounts: penyusutan.gls,
    },
    {
      key: "ebitda",
      label: "EBITDA",
      isTotal: true,
      amountMillions: ebitda,
    },
  ];

  const pl: PLStatement = {
    lines: plLines,
    volumeTon,
    weightedAspRupiah,
    grossMarginPct,
    ebitdaMarginPct,
    penjualanNetto,
    hpp: hppM,
    labaKotor,
    bebanUsaha,
    labaUsahaSebelumBunga,
    bebanBunga: bebanBungaM,
    labaUsahaSetelahBunga,
    pendapatanBebanLain: pendapatanBebanLainM,
    pendapatanBunga: pendapatanBungaM,
    selisihKurs: selisihKursM,
    labaSebelumPajak,
    pphBadan: pphBadanM,
    labaSetelahPajak,
    penyusutan: penyusutanM,
    ebitda,
  };

  // ---- 6B. CASH FLOW (CF) ----
  const cfItems = lineItems.filter((li) => li.section === "CASH_OUT");

  const aggregateCfCategory = (
    cfCat: string,
    sign: 1 | -1
  ): { monthlyM: number[]; totalM: number; ids: string[]; gls: string[] } => {
    const monthlyRp = new Array(12).fill(0);
    const ids: string[] = [];
    const glSet = new Set<string>();
    for (const item of cfItems) {
      if ((item.cf_category ?? "").trim() === cfCat) {
        ids.push(item.id);
        if (item.debit_account) glSet.add(item.debit_account);
        if (item.credit_account) glSet.add(item.credit_account);
        for (let m = 0; m < 12; m++) {
          monthlyRp[m] += (item.monthly[m] ?? 0) * sign;
        }
      }
    }
    const monthlyM = monthlyRp.map(toMillions);
    return {
      monthlyM,
      totalM: monthlyM.reduce((s, v) => s + v, 0),
      ids,
      gls: Array.from(glSet),
    };
  };

  const cfCustomer = aggregateCfCategory("Payment from Customer", 1);
  const cfOtherInc = aggregateCfCategory("Others Income", -1); // stored negative in source
  const cfSuppliers = aggregateCfCategory("Payment to Suppliers", -1);
  const cfEmployees = aggregateCfCategory("Payment to Employees", -1);
  const cfTax = aggregateCfCategory("Payment of Tax", -1);
  const cfElectricity = aggregateCfCategory("Payment of Electricity", -1);
  const cfOthersPay = aggregateCfCategory("Others payment", -1);

  const cfCapex = aggregateCfCategory("Payment of Capex", -1);
  const cfJamrek = aggregateCfCategory("Placement of Jamrek", -1);

  const cfShl = aggregateCfCategory("Drawdown (SHL)", 1);
  const cfNp = aggregateCfCategory("Drawdown (NP)", 1);
  const cfInterestPay = aggregateCfCategory("Interest and Fin. Charges", -1);

  const totalOperating = new Array(12).fill(0);
  const totalInvesting = new Array(12).fill(0);
  const totalFinancing = new Array(12).fill(0);
  const surplusDeficit = new Array(12).fill(0);
  const beginningBalance = new Array(12).fill(0);
  const endingBalance = new Array(12).fill(0);

  let runningCashM = toMillions(beginningCashRupiah);
  for (let m = 0; m < 12; m++) {
    totalOperating[m] =
      cfCustomer.monthlyM[m] +
      cfOtherInc.monthlyM[m] +
      cfSuppliers.monthlyM[m] +
      cfEmployees.monthlyM[m] +
      cfTax.monthlyM[m] +
      cfElectricity.monthlyM[m] +
      cfOthersPay.monthlyM[m];
    totalInvesting[m] = cfCapex.monthlyM[m] + cfJamrek.monthlyM[m];
    totalFinancing[m] =
      cfShl.monthlyM[m] + cfNp.monthlyM[m] + cfInterestPay.monthlyM[m];
    surplusDeficit[m] =
      totalOperating[m] + totalInvesting[m] + totalFinancing[m];
    beginningBalance[m] = runningCashM;
    endingBalance[m] = runningCashM + surplusDeficit[m];
    runningCashM = endingBalance[m];
  }

  const tbCashClosingRp = trialBalance
    .filter((r) => (r.report_line ?? "").toLowerCase() === "kas dan bank")
    .reduce((s, r) => s + r.closing_balance, 0);
  const tbCashClosingMillions = toMillions(tbCashClosingRp);
  const yearEndCash = endingBalance[11] ?? 0;
  const cashTbCfGapMillions = tbCashClosingMillions - yearEndCash;

  const cashBeforeNewShl =
    options?.cashBeforeNewShlM ??
    endingBalance.map((endM, m) => endM - (cfShl.monthlyM[m] ?? 0));
  const autoProposedShl = options?.autoProposedShlM ?? cfShl.monthlyM;

  const cf: CFStatement = {
    operatingReceipt: [
      {
        key: "payment_from_customer",
        label: "Payment from Customer",
        amountMillions: cfCustomer.totalM,
        monthlyMillions: cfCustomer.monthlyM,
        sourceItemIds: cfCustomer.ids,
        glAccounts: cfCustomer.gls,
      },
      {
        key: "others_income",
        label: "Others Income",
        amountMillions: cfOtherInc.totalM,
        monthlyMillions: cfOtherInc.monthlyM,
        sourceItemIds: cfOtherInc.ids,
        glAccounts: cfOtherInc.gls,
      },
    ],
    operatingDisbursement: [
      {
        key: "payment_to_suppliers",
        label: "Payment to Suppliers",
        amountMillions: cfSuppliers.totalM,
        monthlyMillions: cfSuppliers.monthlyM,
        sourceItemIds: cfSuppliers.ids,
        glAccounts: cfSuppliers.gls,
      },
      {
        key: "payment_to_employees",
        label: "Payment to Employees",
        amountMillions: cfEmployees.totalM,
        monthlyMillions: cfEmployees.monthlyM,
        sourceItemIds: cfEmployees.ids,
        glAccounts: cfEmployees.gls,
      },
      {
        key: "payment_of_tax",
        label: "Payment of Tax",
        amountMillions: cfTax.totalM,
        monthlyMillions: cfTax.monthlyM,
        sourceItemIds: cfTax.ids,
        glAccounts: cfTax.gls,
      },
      {
        key: "payment_of_electricity",
        label: "Payment of Electricity",
        amountMillions: cfElectricity.totalM,
        monthlyMillions: cfElectricity.monthlyM,
        sourceItemIds: cfElectricity.ids,
        glAccounts: cfElectricity.gls,
      },
      {
        key: "others_payment",
        label: "Others Payment",
        amountMillions: cfOthersPay.totalM,
        monthlyMillions: cfOthersPay.monthlyM,
        sourceItemIds: cfOthersPay.ids,
        glAccounts: cfOthersPay.gls,
      },
    ],
    totalOperating,
    investingLines: [
      {
        key: "payment_of_capex",
        label: "Payment of Capex",
        amountMillions: cfCapex.totalM,
        monthlyMillions: cfCapex.monthlyM,
        sourceItemIds: cfCapex.ids,
        glAccounts: cfCapex.gls,
      },
      {
        key: "placement_of_jamrek",
        label: "Placement of Jamrek",
        amountMillions: cfJamrek.totalM,
        monthlyMillions: cfJamrek.monthlyM,
        sourceItemIds: cfJamrek.ids,
        glAccounts: cfJamrek.gls,
      },
    ],
    totalInvesting,
    financingLines: [
      {
        key: "drawdown_shl",
        label: "Drawdown (SHL)",
        amountMillions: cfShl.totalM,
        monthlyMillions: cfShl.monthlyM,
        sourceItemIds: cfShl.ids,
        glAccounts: cfShl.gls,
      },
      {
        key: "drawdown_np",
        label: "Drawdown (NP)",
        amountMillions: cfNp.totalM,
        monthlyMillions: cfNp.monthlyM,
        sourceItemIds: cfNp.ids,
        glAccounts: cfNp.gls,
      },
      {
        key: "interest_fin_charges",
        label: "Interest and Fin. Charges",
        amountMillions: cfInterestPay.totalM,
        monthlyMillions: cfInterestPay.monthlyM,
        sourceItemIds: cfInterestPay.ids,
        glAccounts: cfInterestPay.gls,
      },
    ],
    totalFinancing,
    surplusDeficit,
    beginningBalance,
    endingBalance,
    cashBeforeNewShl,
    autoProposedShl,
    effectiveShlDraw: cfShl.monthlyM,
    annualOperating: totalOperating.reduce((s, v) => s + v, 0),
    annualInvesting: totalInvesting.reduce((s, v) => s + v, 0),
    annualFinancing: totalFinancing.reduce((s, v) => s + v, 0),
    annualSurplusDeficit: surplusDeficit.reduce((s, v) => s + v, 0),
    yearEndCash,
    tbCashClosingMillions,
    cashTbCfGapMillions,
  };

  // ---- 6C. NERACA (BALANCE SHEET) ----
  const sumTbByReportLine = (
    reportLine: string,
    negateForLiabilityEquity = false
  ): { rupiah: number; gls: string[] } => {
    let sum = 0;
    const gls: string[] = [];
    for (const row of trialBalance) {
      if ((row.report_line ?? "").toLowerCase() === reportLine.toLowerCase()) {
        sum += row.closing_balance;
        gls.push(row.account_code);
      }
    }
    return {
      rupiah: negateForLiabilityEquity ? -sum : sum,
      gls,
    };
  };

  // Aset Lancar
  const kasDanBank = sumTbByReportLine("Kas dan Bank");
  const piutangUsaha = sumTbByReportLine("Piutang Usaha - Bersih");
  const persediaan = sumTbByReportLine("Persediaan");
  const pajakDimuka = sumTbByReportLine("Pajak Dibayar Di muka");
  const uangMuka = sumTbByReportLine("Uang muka");

  const asetLancar: StatementLine[] = [
    { key: "kas_bank", label: "Kas dan Bank", amountMillions: toMillions(kasDanBank.rupiah), glAccounts: kasDanBank.gls },
    { key: "piutang", label: "Piutang Usaha - Bersih", amountMillions: toMillions(piutangUsaha.rupiah), glAccounts: piutangUsaha.gls },
    { key: "persediaan", label: "Persediaan", amountMillions: toMillions(persediaan.rupiah), glAccounts: persediaan.gls },
    { key: "pajak_dimuka", label: "Pajak Dibayar Di Muka", amountMillions: toMillions(pajakDimuka.rupiah), glAccounts: pajakDimuka.gls },
    { key: "uang_muka", label: "Uang Muka", amountMillions: toMillions(uangMuka.rupiah), glAccounts: uangMuka.gls },
  ];
  const totalAsetLancarRp =
    kasDanBank.rupiah + piutangUsaha.rupiah + persediaan.rupiah + pajakDimuka.rupiah + uangMuka.rupiah;

  // Aset Tetap
  const tanah = sumTbByReportLine("Tanah");
  const bangunan = sumTbByReportLine("Bangunan");
  const alatBerat = sumTbByReportLine("Alat - Alat Berat & Kendaraan");
  const peralatan = sumTbByReportLine("Peralatan dan perlengkapan");
  const akmPenyusutan = sumTbByReportLine("Akumulasi Penyusutan");

  const asetTetap: StatementLine[] = [
    { key: "tanah", label: "Tanah", amountMillions: toMillions(tanah.rupiah), glAccounts: tanah.gls },
    { key: "bangunan", label: "Bangunan", amountMillions: toMillions(bangunan.rupiah), glAccounts: bangunan.gls },
    { key: "alat_berat", label: "Alat - Alat Berat & Kendaraan", amountMillions: toMillions(alatBerat.rupiah), glAccounts: alatBerat.gls },
    { key: "peralatan", label: "Peralatan dan Perlengkapan", amountMillions: toMillions(peralatan.rupiah), glAccounts: peralatan.gls },
    { key: "akm_penyusutan", label: "Akumulasi Penyusutan", amountMillions: toMillions(akmPenyusutan.rupiah), glAccounts: akmPenyusutan.gls },
  ];
  const totalAsetTetapRp =
    tanah.rupiah + bangunan.rupiah + alatBerat.rupiah + peralatan.rupiah + akmPenyusutan.rupiah;

  // Aset Lain-lain
  const depositoDibatasi = sumTbByReportLine("Deposito yg dibatasi penggunaannya");
  const pdp = sumTbByReportLine("Pekerjaan Dalam Pelaksanaan");
  const akmImpairment = sumTbByReportLine("Akm. Peny impairment");
  const bebanDitangguhkan = sumTbByReportLine("Beban Ditangguhkan");

  const asetLainLain: StatementLine[] = [
    { key: "deposito_dibatasi", label: "Deposito yg Dibatasi Penggunaannya", amountMillions: toMillions(depositoDibatasi.rupiah), glAccounts: depositoDibatasi.gls },
    { key: "pdp", label: "Pekerjaan Dalam Pelaksanaan", amountMillions: toMillions(pdp.rupiah), glAccounts: pdp.gls },
    { key: "akm_impairment", label: "Akm. Peny Impairment", amountMillions: toMillions(akmImpairment.rupiah), glAccounts: akmImpairment.gls },
    { key: "beban_ditangguhkan", label: "Beban Ditangguhkan", amountMillions: toMillions(bebanDitangguhkan.rupiah), glAccounts: bebanDitangguhkan.gls },
  ];
  const totalAsetLainLainRp =
    depositoDibatasi.rupiah + pdp.rupiah + akmImpairment.rupiah + bebanDitangguhkan.rupiah;

  const totalAsetRp = totalAsetLancarRp + totalAsetTetapRp + totalAsetLainLainRp;

  // Liabilitas Lancar (credit normal balance -> negate TB sum)
  const utangUsaha = sumTbByReportLine("Utang Usaha", true);
  const bymhDibayar = sumTbByReportLine("Biaya Yang Masih Harus Dibayar", true);
  const utangPajak = sumTbByReportLine("Utang Pajak", true);
  const utangBungaShl = sumTbByReportLine("Utang bunga SHL", true);
  const utangShl = sumTbByReportLine("Utang SHL", true);
  const utangLainLain = sumTbByReportLine("Utang Lain - Lain", true);
  const utangNp = sumTbByReportLine("Utang NP", true);

  const liabilitasLancar: StatementLine[] = [
    { key: "utang_usaha", label: "Utang Usaha", amountMillions: toMillions(utangUsaha.rupiah), glAccounts: utangUsaha.gls },
    { key: "bymh_dibayar", label: "Biaya Yang Masih Harus Dibayar", amountMillions: toMillions(bymhDibayar.rupiah), glAccounts: bymhDibayar.gls },
    { key: "utang_pajak", label: "Utang Pajak", amountMillions: toMillions(utangPajak.rupiah), glAccounts: utangPajak.gls },
    { key: "utang_bunga_shl", label: "Utang Bunga SHL", amountMillions: toMillions(utangBungaShl.rupiah), glAccounts: utangBungaShl.gls },
    { key: "utang_shl", label: "Utang SHL", amountMillions: toMillions(utangShl.rupiah), glAccounts: utangShl.gls },
    { key: "utang_lain", label: "Utang Lain-lain", amountMillions: toMillions(utangLainLain.rupiah), glAccounts: utangLainLain.gls },
    { key: "utang_np", label: "Utang NP", amountMillions: toMillions(utangNp.rupiah), glAccounts: utangNp.gls },
  ];
  const totalLiabilitasLancarRp =
    utangUsaha.rupiah +
    bymhDibayar.rupiah +
    utangPajak.rupiah +
    utangBungaShl.rupiah +
    utangShl.rupiah +
    utangLainLain.rupiah +
    utangNp.rupiah;

  // Liabilitas Jangka Panjang
  const liabilitasJangkaPanjang: StatementLine[] = [];
  const totalLiabilitasJangkaPanjangRp = 0;

  // Ekuitas
  const modalDisetor = sumTbByReportLine("Modal Disetor", true);
  const saldoLabaTahunLalu = sumTbByReportLine("Saldo Laba tahun lalu", true);
  // Saldo Laba Tahun Jalan = Net of all PL accounts in Trial Balance (Credit - Debit)
  let plAccountsNetRp = 0;
  const plAccountCodes: string[] = [];
  for (const row of trialBalance) {
    if (row.statement_type === "PL") {
      plAccountsNetRp += -row.closing_balance; // Credit (Revenue) positive, Debit (Expense) negative
      plAccountCodes.push(row.account_code);
    }
  }

  const ekuitas: StatementLine[] = [
    { key: "modal_disetor", label: "Modal Disetor", amountMillions: toMillions(modalDisetor.rupiah), glAccounts: modalDisetor.gls },
    { key: "saldo_laba_lalu", label: "Saldo Laba Tahun Lalu", amountMillions: toMillions(saldoLabaTahunLalu.rupiah), glAccounts: saldoLabaTahunLalu.gls },
    { key: "saldo_laba_jalan", label: "Saldo Laba Tahun Jalan", amountMillions: toMillions(plAccountsNetRp), glAccounts: plAccountCodes },
  ];
  const totalEkuitasRp = modalDisetor.rupiah + saldoLabaTahunLalu.rupiah + plAccountsNetRp;

  const totalLiabilitasDanEkuitasRp =
    totalLiabilitasLancarRp + totalLiabilitasJangkaPanjangRp + totalEkuitasRp;

  // STEP 7: Validate Balance Sheet (Total Liabilitas & Ekuitas - Total Aset)
  const balanceDiffRupiah = totalLiabilitasDanEkuitasRp - totalAsetRp;
  const balanceDiffMillions = toMillions(balanceDiffRupiah);
  const isBalanced = Math.abs(balanceDiffRupiah) < 1; // Tolerance < Rp 1

  const neraca: NeracaStatement = {
    asetLancar,
    totalAsetLancar: toMillions(totalAsetLancarRp),
    asetTetap,
    totalAsetTetap: toMillions(totalAsetTetapRp),
    asetLainLain,
    totalAsetLainLain: toMillions(totalAsetLainLainRp),
    totalAset: toMillions(totalAsetRp),
    liabilitasLancar,
    totalLiabilitasLancar: toMillions(totalLiabilitasLancarRp),
    liabilitasJangkaPanjang,
    totalLiabilitasJangkaPanjang: toMillions(totalLiabilitasJangkaPanjangRp),
    ekuitas,
    totalEkuitas: toMillions(totalEkuitasRp),
    totalLiabilitasDanEkuitas: toMillions(totalLiabilitasDanEkuitasRp),
    balanceDiffMillions,
    balanceDiffRupiah,
    isBalanced,
  };

  return { pl, cf, neraca };
}

/**
 * MASTER PIPELINE: Deterministic 7-Step Execution (Blueprint SIA-FP-BP-001 v1.0)
 * Supports D03 Auto-SHL cash-deficit funding, D04 ACT/360 segment interest,
 * D05 canonical EBITDA/ASP/Margin, D06 explicit zero/reset overrides, and §7 reconciliation checks.
 */
export function runCalculationEngine(
  input: CalculationEngineInput
): CalculationEngineOutput {
  const fundingPolicy = input.scenario.funding_policy ?? DEFAULT_FUNDING_POLICY;

  // 1. Support Modules
  const supportModules = calculateSupportModules(
    input.payrollGroups,
    input.assetModules,
    input.scenario.with_shl
  );

  // 2. Monthly PL Lines (Actual 1..cutoff, Projection cutoff+1..12, with D06 explicit overrides)
  const plCalculated = calculateMonthlyPLLines(
    input.lineItems,
    input.scenario,
    supportModules,
    input.whatIf
  );

  // 3. Cash Out with Time Lag & Reactive Module Cascades
  let cashCalculated = calculateCashOutWithLag(
    plCalculated,
    input.scenario,
    supportModules,
    input.loanFacilities,
    input.loanDrawdowns,
    input.whatIf
  );

  // 3B. Auto-SHL Deficit Funding Proposal & Facility Limit Enforcement (G14/G15)
  let effectiveLoanDrawdowns = input.loanDrawdowns;
  let fundingShortfallMonths: number[] = [];
  let limitBreachMonths: number[] = [];
  let cashBeforeNewShlM: number[] | undefined;
  let autoProposedShlM: number[] | undefined;

  const startMonthIndex =
    input.scenario.type === "PROGNOSA"
      ? Math.max(0, Math.min(12, input.scenario.cutoff_month))
      : 0;
  const newShlFacility = input.loanFacilities.find(
    (f) => f.facility_type === "SHL" && !f.is_existing
  );

  // Extract explicit SHL & NP repayments across ALL facilities so they flow into otherFinancingNetRupiah (G15)
  const shlFacilityIds = new Set(
    input.loanFacilities.filter((f) => f.facility_type === "SHL").map((f) => f.id)
  );
  const npFacilityIds = new Set(
    input.loanFacilities.filter((f) => f.facility_type === "NP").map((f) => f.id)
  );
  const shlRepayRp = new Array<number>(12).fill(0);
  const npRepayRp = new Array<number>(12).fill(0);
  for (const dd of input.loanDrawdowns) {
    if (dd.month < 1 || dd.month > 12) continue;
    const isRepay = dd.event_type === "REPAY" || dd.amount < 0;
    if (!isRepay) continue;
    const outflow = -Math.abs(dd.amount);
    if (shlFacilityIds.has(dd.facility_id)) {
      shlRepayRp[dd.month - 1] += outflow;
    } else if (npFacilityIds.has(dd.facility_id)) {
      npRepayRp[dd.month - 1] += outflow;
    }
  }

  if (fundingPolicy.autoProposeShl) {
    // Extract CFO, CFI, and other_financing_net in Full Rupiah before new SHL
    const cfItems = cashCalculated.filter((li) => li.section === "CASH_OUT");
    const sumCatRp = (cfCat: string, sign: 1 | -1): number[] => {
      const arr = new Array<number>(12).fill(0);
      for (const li of cfItems) {
        if ((li.cf_category ?? "").trim() === cfCat) {
          for (let m = 0; m < 12; m++) arr[m] += (li.monthly[m] ?? 0) * sign;
        }
      }
      return arr;
    };

    const cfoRp = new Array<number>(12).fill(0);
    const cfiRp = new Array<number>(12).fill(0);
    const otherFinRp = new Array<number>(12).fill(0);

    const cust = sumCatRp("Payment from Customer", 1);
    const othInc = sumCatRp("Others Income", -1);
    const supp = sumCatRp("Payment to Suppliers", -1);
    const emp = sumCatRp("Payment to Employees", -1);
    const tax = sumCatRp("Payment of Tax", -1);
    const elec = sumCatRp("Payment of Electricity", -1);
    const othPay = sumCatRp("Others payment", -1);
    const capex = sumCatRp("Payment of Capex", -1);
    const jamrek = sumCatRp("Placement of Jamrek", -1);
    const npDraw = sumCatRp("Drawdown (NP)", 1);
    const intPay = sumCatRp("Interest and Fin. Charges", -1);

    for (let m = 0; m < 12; m++) {
      cfoRp[m] =
        cust[m] + othInc[m] + supp[m] + emp[m] + tax[m] + elec[m] + othPay[m];
      cfiRp[m] = capex[m] + jamrek[m];
      // G15: Include explicit SHL & NP repayments in other_financing_net before computing cash_before_new_SHL
      otherFinRp[m] = npDraw[m] + shlRepayRp[m] + npRepayRp[m] + intPay[m];
    }

    // Check if user provided explicit manual override drawdowns on the new SHL facility (including explicit 0!)
    const manualShlDraws: (number | null)[] = new Array(12).fill(null);
    if (newShlFacility) {
      for (const dd of input.loanDrawdowns) {
        if (
          dd.facility_id === newShlFacility.id &&
          dd.is_manual_override &&
          dd.event_type !== "REPAY" &&
          dd.month >= 1 &&
          dd.month <= 12
        ) {
          manualShlDraws[dd.month - 1] = Math.max(0, dd.amount);
        }
      }
    }

    const autoSchedule = computeAutoShlSchedule({
      beginningCashRupiah: input.beginningCashRupiah,
      cfoRupiah: cfoRp,
      cfiRupiah: cfiRp,
      otherFinancingNetRupiah: otherFinRp,
      policy: fundingPolicy,
      withShl: input.scenario.with_shl,
      startMonthIndex,
      manualShlDraws,
      facilityLimitRupiah: newShlFacility?.limit_amount ?? null,
    });

    fundingShortfallMonths = autoSchedule.shortfallMonths;
    limitBreachMonths = autoSchedule.limitBreachMonths;
    cashBeforeNewShlM = autoSchedule.cashBeforeNewShlRupiah.map(toMillions);
    autoProposedShlM = autoSchedule.autoProposedShlRupiah.map(toMillions);

    // Sync effective auto-SHL draws into newShlFacility drawdowns & CF_DRAWDOWN_SHL line item
    if (newShlFacility) {
      const otherFacilityDrawdowns = input.loanDrawdowns.filter(
        (d) =>
          d.facility_id !== newShlFacility.id ||
          d.event_type === "REPAY" ||
          (input.scenario.type === "PROGNOSA" && d.month <= startMonthIndex)
      );
      const generatedShlDraws: LoanDrawdown[] = [];
      for (let m = startMonthIndex; m < 12; m++) {
        const amt = autoSchedule.effectiveShlDrawRupiah[m];
        if (amt !== 0) {
          const origManual = input.loanDrawdowns.find(
            (d) =>
              d.facility_id === newShlFacility.id &&
              d.month === m + 1 &&
              d.is_manual_override
          );
          generatedShlDraws.push({
            facility_id: newShlFacility.id,
            month: m + 1,
            amount: amt,
            transaction_date: origManual?.transaction_date ?? null,
            event_type: "DRAW",
            is_manual_override: origManual?.is_manual_override,
          });
        }
      }
      effectiveLoanDrawdowns = [...otherFacilityDrawdowns, ...generatedShlDraws];
    }

    cashCalculated = cashCalculated.map((li) => {
      if (
        li.section === "CASH_OUT" &&
        (li.module_ref === "CF_DRAWDOWN_SHL" || li.cf_category === "Drawdown (SHL)")
      ) {
        const updatedMonthly = [...li.monthly];
        for (let m = startMonthIndex; m < 12; m++) {
          updatedMonthly[m] = autoSchedule.effectiveShlDrawRupiah[m] + shlRepayRp[m];
        }
        return { ...li, monthly: updatedMonthly };
      }
      return li;
    });
  } else if (
    newShlFacility &&
    newShlFacility.limit_amount !== null &&
    newShlFacility.limit_amount !== undefined
  ) {
    // G14/G15: Even when autoProposeShl is OFF, still enforce facilityLimitRupiah on manual SHL draws!
    let cumDrawn = 0;
    for (let m = startMonthIndex; m < 12; m++) {
      const mDraw = input.loanDrawdowns
        .filter(
          (d) =>
            d.facility_id === newShlFacility.id &&
            d.month === m + 1 &&
            d.event_type !== "REPAY" &&
            d.amount > 0
        )
        .reduce((s, d) => s + d.amount, 0);
      cumDrawn += mDraw;
      if (cumDrawn > newShlFacility.limit_amount + 0.01) {
        limitBreachMonths.push(m + 1);
      }
    }
  }

  // 4. Iterative ACT/360 Interest (360-day basis, loop until < Rp 1)
  const { interest, updatedLineItems } = calculateIterativeInterest(
    cashCalculated,
    input.loanFacilities,
    effectiveLoanDrawdowns,
    input.scenario
  );

  // 5. Post Double-Entry Debet/Kredit to Trial Balance & Detil LR
  const { trialBalance, unmappedAccounts, detilLR, journalBalance } =
    postToTrialBalanceAndDetilLR(
      updatedLineItems,
      input.coaAccounts,
      input.openingBalances,
      input.scenario,
      input.loanFacilities,
      effectiveLoanDrawdowns,
      input.baselineExistingShlPrincipal
    );

  // 6 & 7. Generate PL, CF, Neraca (in Jutaan Rupiah) & Validate Balance
  const { pl, cf, neraca } = generateStatements(
    updatedLineItems,
    trialBalance,
    input.beginningCashRupiah,
    {
      scenario: input.scenario,
      cashBeforeNewShlM,
      autoProposedShlM,
    }
  );

  // 8. Reconciliation & Blocker Gate Checks
  const reconciliationIssues = evaluateReconciliation({
    scenario: input.scenario,
    coaAccounts: input.coaAccounts,
    calculatedLineItems: updatedLineItems,
    loanFacilities: input.loanFacilities,
    trialBalance,
    unmappedAccounts,
    pl,
    cf,
    neraca,
    fundingShortfallMonths,
    limitBreachMonths,
    journalBalance,
  });

  const hasBlockers = reconciliationIssues.some((i) => i.severity === "BLOCKER");

  return {
    engineVersion: ENGINE_VERSION,
    dataCoverage: input.scenario.data_coverage ?? "FULL",
    supportModules,
    calculatedLineItems: updatedLineItems,
    interest,
    trialBalance,
    unmappedAccounts,
    detilLR,
    pl,
    cf,
    neraca,
    balanceDiffRupiah: neraca.balanceDiffRupiah,
    balanceDiffMillions: neraca.balanceDiffMillions,
    isBalanced: neraca.isBalanced,
    fundingShortfallMonths,
    limitBreachMonths,
    journalBalance,
    reconciliationIssues,
    hasBlockers,
  };
}
