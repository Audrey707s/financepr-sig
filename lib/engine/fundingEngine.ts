import type {
  FundingPolicy,
  LoanDrawdown,
  LoanFacility,
  LoanRateSegment,
} from "@/lib/types/finance";

export const DAY_BASIS = 360;

export function getCalendarDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export interface AutoShlScheduleInput {
  beginningCashRupiah: number;
  cfoRupiah: number[]; // length 12
  cfiRupiah: number[]; // length 12
  otherFinancingNetRupiah: number[]; // length 12 (explicit NP draw - NP repay - SHL repay - interest paid)
  policy: FundingPolicy;
  withShl: boolean;
  startMonthIndex: number; // 0 for RKAP, cutoff_month for PROGNOSA
  manualShlDraws: (number | null)[]; // length 12; explicit manual value overrides auto
  facilityLimitRupiah?: number | null; // Optional cumulative cap for new SHL facility
}

export interface AutoShlScheduleResult {
  cashBeforeNewShlRupiah: number[]; // length 12
  autoProposedShlRupiah: number[]; // length 12
  effectiveShlDrawRupiah: number[]; // length 12
  beginningBalanceRupiah: number[]; // length 12
  endingBalanceRupiah: number[]; // length 12
  shortfallMonths: number[]; // 1-based months where ending cash < minCash or limit breached
  limitBreachMonths: number[]; // 1-based months where facility limit capped the auto proposal
}

/**
 * D03 Definitive Funding Proposal Engine:
 *   cash_before_new_SHL = beginning_cash + CFO + CFI + other_financing_net
 *   need = max(0, minCash - cash_before_new_SHL)
 *   auto_draw = ceil(need / increment) * increment
 *   effective_draw = manual_draw !== null ? manual_draw : (autoProposeShl ? auto_draw : 0)
 *   ending_cash = cash_before_new_SHL + effective_draw
 *
 * Never auto-proposes NP (NP is strictly user-input).
 * Respects configured facility limit_amount and surfaces FUNDING_SHORTFALL instead of silent unlimited borrowing.
 */
export function computeAutoShlSchedule(input: AutoShlScheduleInput): AutoShlScheduleResult {
  const minCash = Math.max(0, input.policy.minCashRupiah || 0);
  const increment =
    input.policy.drawIncrementRupiah > 0 ? input.policy.drawIncrementRupiah : 500_000_000;

  const cashBeforeNewShlRupiah = new Array<number>(12).fill(0);
  const autoProposedShlRupiah = new Array<number>(12).fill(0);
  const effectiveShlDrawRupiah = new Array<number>(12).fill(0);
  const beginningBalanceRupiah = new Array<number>(12).fill(0);
  const endingBalanceRupiah = new Array<number>(12).fill(0);
  const shortfallMonths: number[] = [];
  const limitBreachMonths: number[] = [];

  let runningCash = input.beginningCashRupiah;
  let cumulativeNewShlDrawn = 0;

  for (let m = 0; m < 12; m++) {
    beginningBalanceRupiah[m] = runningCash;
    const cashBefore =
      runningCash +
      (input.cfoRupiah[m] ?? 0) +
      (input.cfiRupiah[m] ?? 0) +
      (input.otherFinancingNetRupiah[m] ?? 0);
    cashBeforeNewShlRupiah[m] = cashBefore;

    const isForecastMonth = m >= input.startMonthIndex;
    const manualVal = input.manualShlDraws[m] ?? null;

    let proposedAuto = 0;
    if (isForecastMonth && input.withShl) {
      const need = Math.max(0, minCash - cashBefore);
      if (need > 0.005) {
        const rawAuto = Math.ceil((need - 1e-9) / increment) * increment;
        if (input.facilityLimitRupiah !== null && input.facilityLimitRupiah !== undefined) {
          const remainingCap = Math.max(0, input.facilityLimitRupiah - cumulativeNewShlDrawn);
          if (rawAuto > remainingCap + 0.01) {
            limitBreachMonths.push(m + 1);
            // Draw max permissible whole increment within remaining cap
            proposedAuto = Math.floor((remainingCap + 1e-9) / increment) * increment;
          } else {
            proposedAuto = rawAuto;
          }
        } else {
          proposedAuto = rawAuto;
        }
      }
    }
    autoProposedShlRupiah[m] = proposedAuto;

    let effectiveDraw = 0;
    if (!input.withShl && isForecastMonth) {
      effectiveDraw = 0;
    } else if (manualVal !== null) {
      effectiveDraw = Math.max(0, manualVal);
      // G14/G15: Enforce facilityLimitRupiah on MANUAL overrides too (never silent breach!)
      if (
        isForecastMonth &&
        input.facilityLimitRupiah !== null &&
        input.facilityLimitRupiah !== undefined
      ) {
        const remainingCap = Math.max(0, input.facilityLimitRupiah - cumulativeNewShlDrawn);
        if (effectiveDraw > remainingCap + 0.01 && !limitBreachMonths.includes(m + 1)) {
          limitBreachMonths.push(m + 1);
        }
      }
    } else if (input.policy.autoProposeShl) {
      effectiveDraw = proposedAuto;
    } else {
      effectiveDraw = 0;
    }

    if (isForecastMonth) {
      cumulativeNewShlDrawn += effectiveDraw;
    }
    effectiveShlDrawRupiah[m] = effectiveDraw;

    const ending = cashBefore + effectiveDraw;
    endingBalanceRupiah[m] = ending;

    if (isForecastMonth && ending < minCash - 0.5) {
      shortfallMonths.push(m + 1);
    }
    runningCash = ending;
  }

  return {
    cashBeforeNewShlRupiah,
    autoProposedShlRupiah,
    effectiveShlDrawRupiah,
    beginningBalanceRupiah,
    endingBalanceRupiah,
    shortfallMonths,
    limitBreachMonths,
  };
}

interface InternalSegmentEvent {
  dayOfMonth: number; // 1..daysInMonth
  deltaPrincipal: number; // positive = draw, negative = repay
}

interface InternalRateChange {
  dayOfMonth: number; // 1..daysInMonth
  annualRate: number;
}

function parseDayInTargetMonth(
  isoDate: string | null | undefined,
  year: number,
  month: number
): number | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y === year && m === month && d >= 1 && d <= getCalendarDaysInMonth(year, month)) {
    return d;
  }
  return null;
}

function resolveRateOnDate(
  year: number,
  month: number,
  day: number,
  fallbackRate: number,
  rateSegments?: LoanRateSegment[]
): number {
  if (!rateSegments || rateSegments.length === 0) return fallbackRate;
  const target = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const sorted = [...rateSegments].sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  let active = fallbackRate;
  for (const seg of sorted) {
    if (seg.effective_date <= target) {
      active = seg.annual_rate;
    }
  }
  return active;
}

/**
 * D04 Definitive ACT/360 Segment Accrual Calculator:
 *   sum(principal_at_segment * annual_rate_decimal * actual_calendar_days / 360)
 *
 * Uses half-open day intervals [d_i, d_{i+1}) across 1..daysInMonth+1.
 * Supports:
 * - Leap years (Feb = 29 days in 2028, 28 days in 2026/2027)
 * - Planned draws with no date defaulting to day 1 (full calendar month accrual)
 * - Actual dated mid-month draws / repayments (principal updates on transaction day)
 * - Mid-month interest rate changes via `facility.rate_segments`
 */
export function calculateMonthlyFacilityAct360Interest(params: {
  year: number;
  month: number; // 1..12
  openingPrincipal: number;
  facility: LoanFacility;
  monthDrawdowns: LoanDrawdown[];
}): {
  interestRupiah: number;
  closingPrincipal: number;
} {
  const { year, month, openingPrincipal, facility, monthDrawdowns } = params;
  const daysInMonth = getCalendarDaysInMonth(year, month);
  const dayBasis = facility.day_basis || DAY_BASIS;

  // Map drawdowns / repayments into day-of-month events (default day = 1 per D04)
  const principalEvents: InternalSegmentEvent[] = [];
  for (const dd of monthDrawdowns) {
    if (dd.month !== month || dd.amount === 0) continue;
    const day = parseDayInTargetMonth(dd.transaction_date, year, month) ?? 1;
    const signedDelta =
      dd.event_type === "REPAY" ? -Math.abs(dd.amount) : dd.amount;
    principalEvents.push({ dayOfMonth: day, deltaPrincipal: signedDelta });
  }

  // Collect mid-month rate change boundaries
  const rateChanges: InternalRateChange[] = [];
  if (facility.rate_segments && facility.rate_segments.length > 0) {
    for (const seg of facility.rate_segments) {
      const day = parseDayInTargetMonth(seg.effective_date, year, month);
      if (day !== null) {
        rateChanges.push({ dayOfMonth: day, annualRate: seg.annual_rate });
      }
    }
  }

  // Build sorted unique split points in [1, daysInMonth + 1]
  const boundarySet = new Set<number>([1, daysInMonth + 1]);
  for (const ev of principalEvents) boundarySet.add(ev.dayOfMonth);
  for (const rc of rateChanges) boundarySet.add(rc.dayOfMonth);
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  let runningPrincipal = Math.max(0, openingPrincipal);
  let totalInterest = 0;

  for (let i = 0; i < boundaries.length - 1; i++) {
    const segStart = boundaries[i];
    const segEnd = boundaries[i + 1];
    const segDays = segEnd - segStart;

    // Apply all principal events occurring on segStart
    for (const ev of principalEvents) {
      if (ev.dayOfMonth === segStart) {
        runningPrincipal = Math.max(0, runningPrincipal + ev.deltaPrincipal);
      }
    }

    const activeRate = resolveRateOnDate(
      year,
      month,
      segStart,
      facility.annual_rate,
      facility.rate_segments
    );

    if (runningPrincipal > 0 && segDays > 0) {
      totalInterest += (runningPrincipal * activeRate * segDays) / dayBasis;
    }
  }

  // Apply any explicit approved monthly fee adjustments (only when facility had active principal)
  const extraFee =
    (openingPrincipal > 0 || runningPrincipal > 0)
      ? (facility.monthly_extra_fees?.[month] ?? 0)
      : 0;

  return {
    interestRupiah: totalInterest + extraFee,
    closingPrincipal: runningPrincipal,
  };
}
