import type {
  CalculationEngineOutput,
  FiscalScenario,
  LineItem,
  LoanFacility,
  OpeningBalance,
} from "@/lib/types/finance";

export interface RolloverToRkapParams {
  sourceScenario: FiscalScenario;
  sourceOutput: CalculationEngineOutput;
  sourceVersionId?: string | null;
  sourceLoanFacilities: LoanFacility[];
  targetYear: number;
  targetScenarioId: string;
}

export interface RolloverToRkapResult {
  openingBalances: OpeningBalance[];
  beginningCashRupiah: number;
  rolledFacilities: LoanFacility[];
  baselineExistingShlPrincipal: number;
  summary: {
    sourceScenarioId: string;
    baselineVersionId: string | null;
    closedPlNetIncomeRupiah: number;
    retainedEarningsOpeningRupiah: number;
    totalOpeningBalanceCheckRupiah: number;
    isOpeningBalanced: boolean;
    rolledCashRupiah: number;
    tbCashClosingRupiah: number;
    rolledFacilitiesCount: number;
  };
}

const RETAINED_EARNINGS_GL = "34110003";

/**
 * G07 / FR-15: Authoritative Year-End Rollover from Closing Prognosa to Next-Year RKAP.
 * - Carries forward all Balance Sheet (NERACA) closing balances 1:1.
 * - Closes ALL nominal P&L accounts (4xxx..8xxx / statement_type === "PL") EXACTLY ONCE into Retained Earnings (34110003).
 * - Resets nominal P&L opening balances to Rp 0 while preserving exact TB Debit = Credit balance (sum === 0).
 * - Rolls ending principals of all active SHL & NP facilities forward as `is_existing: true` and seeds a fresh new SHL tranche.
 */
export function buildRkapOpeningFromClosingPrognosa(
  params: RolloverToRkapParams
): RolloverToRkapResult {
  const {
    sourceScenario,
    sourceOutput,
    sourceVersionId = null,
    sourceLoanFacilities,
    targetYear,
    targetScenarioId,
  } = params;

  const bsMap = new Map<string, number>();
  let plSignedClosingSum = 0; // In TB convention: Credit (Revenue) < 0, Debit (Expense) > 0

  for (const row of sourceOutput.trialBalance) {
    if (row.statement_type === "PL") {
      plSignedClosingSum += row.closing_balance;
      // Nominal P&L opening balances reset to 0 for the new fiscal year
      bsMap.set(row.account_code, 0);
    } else {
      bsMap.set(row.account_code, (bsMap.get(row.account_code) ?? 0) + row.closing_balance);
    }
  }

  // Close nominal P&L net balance into Retained Earnings (34110003) exactly ONCE
  const prevRetainedEarnings = bsMap.get(RETAINED_EARNINGS_GL) ?? 0;
  const newRetainedEarnings = prevRetainedEarnings + plSignedClosingSum;
  bsMap.set(RETAINED_EARNINGS_GL, newRetainedEarnings);

  const openingBalances: OpeningBalance[] = Array.from(bsMap.entries())
    .filter(([, amt]) => Math.abs(amt) > 1e-6)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([account_code, amount]) => ({
      account_code,
      amount: Math.round(amount * 100) / 100,
    }));

  const totalOpeningBalanceCheckRupiah = openingBalances.reduce((s, ob) => s + ob.amount, 0);
  const isOpeningBalanced = Math.abs(totalOpeningBalanceCheckRupiah) < 1;

  // Cash carry-forward (prefer CF year-end cash; also report TB cash closing for full auditability)
  const tbCashClosingRupiah = sourceOutput.cf.tbCashClosingMillions * 1_000_000;
  const rolledCashRupiah = Math.round(sourceOutput.cf.yearEndCash * 1_000_000);

  // Roll forward loan facility ending principals (month 12 = index 11)
  const rolledFacilities: LoanFacility[] = [];
  let baselineExistingShlPrincipal = 0;

  for (const fac of sourceLoanFacilities) {
    const sched = sourceOutput.interest.facilities.find((f) => f.facility_id === fac.id);
    const endingPrincipal = sched ? (sched.monthlyBalanceRupiah[11] ?? fac.principal) : fac.principal;
    if (endingPrincipal <= 0.01) continue;

    rolledFacilities.push({
      ...fac,
      id: `${targetScenarioId}-roll-${fac.id}`,
      scenario_id: targetScenarioId,
      is_existing: true,
      principal: Math.round(endingPrincipal * 100) / 100,
    });
    if (fac.facility_type === "SHL") {
      baselineExistingShlPrincipal += endingPrincipal;
    }
  }

  // Add a fresh new-year SHL tranche for forecast deficits
  const latestShlRate =
    rolledFacilities.find((f) => f.facility_type === "SHL")?.annual_rate ?? 0.0644;
  rolledFacilities.push({
    id: `${targetScenarioId}-shl-new-${targetYear}`,
    scenario_id: targetScenarioId,
    facility_name: `SHL Baru ${targetYear}`,
    facility_type: "SHL",
    is_existing: false,
    principal: 0,
    limit_amount: null,
    annual_rate: latestShlRate,
    day_basis: 360,
  });

  return {
    openingBalances,
    beginningCashRupiah: rolledCashRupiah,
    rolledFacilities,
    baselineExistingShlPrincipal: Math.round(baselineExistingShlPrincipal * 100) / 100,
    summary: {
      sourceScenarioId: sourceScenario.id,
      baselineVersionId: sourceVersionId,
      // Credit-positive net income presentation
      closedPlNetIncomeRupiah: Math.round(-plSignedClosingSum * 100) / 100,
      retainedEarningsOpeningRupiah: Math.round(-newRetainedEarnings * 100) / 100,
      totalOpeningBalanceCheckRupiah: Math.round(totalOpeningBalanceCheckRupiah * 100) / 100,
      isOpeningBalanced,
      rolledCashRupiah,
      tbCashClosingRupiah: Math.round(tbCashClosingRupiah * 100) / 100,
      rolledFacilitiesCount: rolledFacilities.length,
    },
  };
}

/**
 * G06: Rolling Monthly Actual Publish helper.
 * Locks newly imported months (prevLocked+1..newCutoff) without altering previously locked months (1..prevLocked),
 * and preserves user's future manual overrides (newCutoff+1..12).
 */
export function mergeRollingActualPublish(params: {
  lineItems: LineItem[];
  importedRows: Array<{ account_code: string; item_name: string; monthly: number[] }>;
  prevLockedThroughMonth: number;
  newCutoffMonth: number;
}): {
  updatedLineItems: LineItem[];
  lockedThroughMonth: number;
  updatedMonthsCount: number;
  protectedLockedMonthsCount: number;
} {
  const { lineItems, importedRows, prevLockedThroughMonth, newCutoffMonth } = params;
  const clampedPrev = Math.max(0, Math.min(12, prevLockedThroughMonth));
  const clampedNew = Math.max(clampedPrev, Math.min(12, newCutoffMonth));

  let updatedMonthsCount = 0;
  let protectedLockedMonthsCount = 0;

  const updatedLineItems = lineItems.map((li) => {
    if (li.section === "CASH_OUT") return li;
    const match =
      importedRows.find(
        (r) =>
          r.account_code === li.debit_account &&
          r.item_name.trim().toLowerCase() === li.item_name.trim().toLowerCase()
      ) ??
      importedRows.find((r) => r.account_code === li.debit_account);

    if (!match) return li;

    const nextMonthly = [...li.monthly];
    const nextTypes = [...(li.monthly_types ?? new Array(12).fill("PROJECTION"))];
    const nextOverrides: (number | null)[] = Array.from(
      { length: 12 },
      (_, i) => li.manual_overrides?.[i] ?? null
    );

    for (let m = 0; m < clampedNew; m++) {
      if (m < clampedPrev) {
        // Previously locked month: strictly immutable!
        protectedLockedMonthsCount++;
        nextTypes[m] = "ACTUAL";
        nextOverrides[m] = null;
        continue;
      }
      nextMonthly[m] = match.monthly[m] ?? 0;
      nextTypes[m] = "ACTUAL";
      nextOverrides[m] = null;
      updatedMonthsCount++;
    }

    // Future months (clampedNew..11) preserve existing manual_overrides untouched!
    return {
      ...li,
      monthly: nextMonthly,
      monthly_types: nextTypes,
      manual_overrides: nextOverrides,
    };
  });

  return {
    updatedLineItems,
    lockedThroughMonth: clampedNew,
    updatedMonthsCount,
    protectedLockedMonthsCount,
  };
}
