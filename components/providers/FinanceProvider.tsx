"use client";

import React, {
  createContext,
  useContext,
  useMemo,
  useState,
  useCallback,
  useEffect,
} from "react";
import {
  distributeAnnualTarget,
  runCalculationEngine,
} from "@/lib/engine/calculationEngine";
import { buildRkapOpeningFromClosingPrognosa } from "@/lib/engine/baselineRollover";
import {
  SCENARIO_PROG_2026_ID,
  SCENARIO_RKAP_2027_ID,
  SEED_ASSET_MODULES_2026,
  SEED_ASSUMPTIONS,
  SEED_AUDIT_LOGS,
  SEED_COA_ACCOUNTS,
  SEED_EXPORT_LOGS,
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
  SEED_PROFILES,
  SEED_SCENARIOS,
} from "@/lib/data/seedData";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  DEFAULT_FUNDING_POLICY,
  MONTH_FULL_NAMES,
  type AnnualDistributionMode,
  type AssetModule,
  type AssumptionItem,
  type AuditLogEntry,
  type CalculationEngineInput,
  type CalculationEngineOutput,
  type CoaAccount,
  type DisplayUnit,
  type ExportLogEntry,
  type FiscalScenario,
  type FundingPolicy,
  type LineItem,
  type LoanDrawdown,
  type LoanFacility,
  type OpeningBalance,
  type PayrollGroup,
  type ProjectionMethod,
  type ScenarioVersionRecord,
  type UserProfile,
  type UserRole,
  type WhatIfAdjustments,
} from "@/lib/types/finance";

export interface RealisasiImportResult {
  ok: boolean;
  updatedCount: number;
  lockedThroughMonth: number;
  newlyImportedMonths: number[]; // 1-based month numbers
  ignoredLockedDiffCells: number;
  ignoredSamples: Array<{
    item_name: string;
    month: number;
    existingVal: number;
    fileVal: number;
  }>;
  message: string;
}

const LOCAL_PERSIST_KEY = "financepr_prog_state_v2";

function computeInitialExistingShlPrincipal(
  facilities: LoanFacility[],
  drawdowns: LoanDrawdown[],
  scenario: FiscalScenario
): number {
  const existingSum = facilities
    .filter((f) => f.facility_type === "SHL" && f.is_existing)
    .reduce((s, f) => s + Math.max(0, f.principal), 0);
  if (scenario.type !== "PROGNOSA") return existingSum;
  const nonExistingIds = new Set(
    facilities.filter((f) => f.facility_type === "SHL" && !f.is_existing).map((f) => f.id)
  );
  const preCutoffSum = drawdowns
    .filter((d) => nonExistingIds.has(d.facility_id) && d.month <= scenario.cutoff_month)
    .reduce((s, d) => s + Math.max(0, d.amount), 0);
  return existingSum + preCutoffSum;
}

interface FinanceContextValue {
  supabaseConnected: boolean;
  authLoading: boolean;
  profileMissing: boolean;
  profileErrorDetail: string | null;
  currentUser: UserProfile;
  setCurrentUserRole: (role: UserRole) => void;
  signOut: () => Promise<void>;
  refreshSupabaseData: () => Promise<void>;

  profiles: UserProfile[];
  updateUserRole: (userId: string, role: UserRole) => void;
  toggleUserActive: (userId: string) => void;

  scenarios: FiscalScenario[];
  activeScenarioId: string;
  setActiveScenarioId: (id: string) => void;
  activeScenario: FiscalScenario;

  prog2026Result: CalculationEngineOutput;
  rkap2027Result: CalculationEngineOutput;
  progEngineInput: CalculationEngineInput;
  rkapEngineInput: CalculationEngineInput;
  activeResult: CalculationEngineOutput;
  activeEngineInput: CalculationEngineInput;

  coaAccounts: CoaAccount[];
  addOrUpdateCoa: (acc: CoaAccount) => void;

  activeLineItems: LineItem[];
  displayUnit: DisplayUnit;
  setDisplayUnit: (unit: DisplayUnit) => void;
  updateCutoffMonth: (month: number) => void;
  toggleWithShl: (withShl: boolean) => void;
  updateFundingPolicy: (partial: Partial<FundingPolicy>) => void;
  updateOperationalVolume: (volumeTon: number) => void;
  updateLineItemCell: (lineItemId: string, monthIndex: number, amount: number) => void;
  resetLineItemMonthToAuto: (lineItemId: string, monthIndex: number) => void;
  applyAnnualTargetDistribution: (
    lineItemId: string,
    newAnnualTarget: number,
    mode: AnnualDistributionMode
  ) => void;
  forkActiveScenario: (newName: string) => { ok: boolean; scenarioId?: string; message: string };
  scenarioVersions: ScenarioVersionRecord[];
  versionsLoading: boolean;
  refreshVersions: () => Promise<void>;
  publishImmutableVersion: (
    label: string
  ) => Promise<{ ok: boolean; version?: ScenarioVersionRecord; message: string }>;
  finalizeVersion: (
    versionId: string,
    reason?: string
  ) => Promise<{ ok: boolean; message: string }>;
  updateLineItemMethod: (
    lineItemId: string,
    method: ProjectionMethod,
    factor?: number,
    cashLag?: number
  ) => void;
  applyImportedRealisasi: (
    rows: Array<{ account_code: string; item_name: string; monthly: number[] }>
  ) => RealisasiImportResult;
  lockedActualThroughMonth: number;

  // Setup & Lock Anggaran Tahunan (terpisah dari Impor Realisasi)
  isBudgetLocked: boolean;
  toggleBudgetLock: (locked: boolean) => void;
  updateLineItemAnnualBudget: (lineItemId: string, annualBudget: number) => void;
  applyImportedBudgets: (
    rows: Array<{ account_code: string; item_name: string; annual_budget: number }>
  ) => { updatedCount: number };

  // Tarik Otomatis dari RKAP Final ke Prognosa Tahun Tersebut (cutoff_month = 0 jika belum ada realisasi)
  createOrSyncPrognosaFromFinalRkap: (
    rkapScenarioId: string
  ) => { ok: boolean; message: string; scenarioId?: string; itemCount?: number };

  // Rollover Otomatis dari Closing Prognosa ke RKAP Tahun Berikutnya (G07)
  createRkapFromClosingPrognosa: (
    prognosaScenarioId: string
  ) => { ok: boolean; message: string; scenarioId?: string };

  // Server-side draft sync state (G01)
  draftSyncStatus: "idle" | "saving" | "saved" | "conflict" | "error";
  saveActiveDraftToServer: () => Promise<{ ok: boolean; message: string }>;

  whatIf: WhatIfAdjustments;
  setWhatIf: (w: WhatIfAdjustments) => void;
  commitWhatIfToRkapDraft: () => void;

  assumptions: AssumptionItem[];
  loanFacilities: LoanFacility[];
  loanDrawdowns: LoanDrawdown[];
  payrollGroups: PayrollGroup[];
  assetModules: AssetModule[];
  updateLoanFacilityRate: (facilityId: string, annualRate: number) => void;
  updateLoanFacilityPrincipal: (facilityId: string, principal: number) => void;
  addLoanFacility: (facility: Omit<LoanFacility, "id" | "scenario_id">) => void;
  deleteLoanFacility: (facilityId: string) => void;
  updateLoanDrawdown: (
    facilityId: string,
    month: number,
    amount: number,
    options?: {
      isManualOverride?: boolean;
      transactionDate?: string | null;
      eventType?: "DRAW" | "REPAY";
    }
  ) => void;
  resetLoanFacilitiesToDefault: () => void;
  updatePayrollBaseSalary: (payrollId: string, baseSalary: number) => void;
  updatePayrollField: (
    payrollId: string,
    field: "base_salary" | "allowance" | "tax_rate" | "jamsostek_rate",
    value: number
  ) => void;
  updateAssetModuleAmount: (moduleId: string, amount: number) => void;
  updateAssetModulePercentage: (moduleId: string, percentage: number) => void;
  updateAssetModuleEconomicImpact: (moduleId: string, economicImpact: number) => void;

  finalizeActiveScenario: () => Promise<{ ok: boolean; message: string }>;
  unlockScenario: (scenarioId: string, reason: string) => Promise<{ ok: boolean; message: string }>;
  recordExportLog: (entry: Omit<ExportLogEntry, "id" | "created_at">) => void;

  auditLogs: AuditLogEntry[];
  exportLogs: ExportLogEntry[];
  canEditActiveScenario: boolean;
  canExport: boolean;
  isAdmin: boolean;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

const FALLBACK_GUEST_USER: UserProfile = {
  id: "unauthenticated",
  name: "Memuat Akun...",
  email: "",
  role: "SPECTATOR",
  is_active: true,
};

function withDefaultBudgetMeta(sc: FiscalScenario): FiscalScenario {
  if (sc.type === "PROGNOSA") {
    const defaultLockedThrough =
      sc.id === SCENARIO_PROG_2026_ID ? 8 : (sc.locked_actual_through_month ?? 0);
    return {
      ...sc,
      budget_locked: sc.budget_locked ?? true,
      budget_source_label: sc.budget_source_label ?? `RKAP ${sc.year} (Anggaran Awal Tahun)`,
      locked_actual_through_month: sc.locked_actual_through_month ?? defaultLockedThrough,
    };
  }
  return {
    ...sc,
    budget_locked: sc.budget_locked ?? false,
    budget_source_label: sc.budget_source_label ?? null,
    locked_actual_through_month: 0,
  };
}

/**
 * Matches imported rows to line items safely:
 * 1) Exact match on account_code (debit_account) + item_name (case-insensitive)
 * 2) Fallback to account_code ONLY if debit_account is unique among line items,
 *    preventing shared GL accounts (e.g. 63110001, 64220009, 11120000) from overwriting siblings.
 */
function findMatchingImportRow<T extends { account_code: string; item_name: string }>(
  item: LineItem,
  rows: T[],
  debitAccountCounts: Map<string, number>
): T | undefined {
  if (!item.debit_account) return undefined;
  const itemNameNorm = item.item_name.toLowerCase().trim();
  const exact = rows.find(
    (r) =>
      r.account_code === item.debit_account &&
      r.item_name.toLowerCase().trim() === itemNameNorm
  );
  if (exact) return exact;

  if ((debitAccountCounts.get(item.debit_account) ?? 0) === 1) {
    return rows.find((r) => r.account_code === item.debit_account);
  }
  return undefined;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const supabaseConnected = isSupabaseConfigured();

  const [authLoading, setAuthLoading] = useState<boolean>(supabaseConnected);
  const [profileMissing, setProfileMissing] = useState<boolean>(false);
  const [profileErrorDetail, setProfileErrorDetail] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<UserProfile[]>(
    supabaseConnected ? [] : SEED_PROFILES
  );
  const [currentUserId, setCurrentUserId] = useState<string>(
    supabaseConnected ? "" : SEED_PROFILES[0].id
  );
  const [authUserFallback, setAuthUserFallback] = useState<UserProfile | null>(null);

  const [scenarios, setScenarios] = useState<FiscalScenario[]>(() =>
    SEED_SCENARIOS.map(withDefaultBudgetMeta)
  );
  const [activeScenarioId, setActiveScenarioId] = useState<string>(SCENARIO_PROG_2026_ID);

  const [coaAccounts, setCoaAccounts] = useState<CoaAccount[]>(SEED_COA_ACCOUNTS);

  // Per-scenario stores so multiple PROGNOSA/RKAP years work cleanly (e.g. Prognosa 2026 + Prognosa 2027)
  const [lineItemsByScenario, setLineItemsByScenario] = useState<Record<string, LineItem[]>>({
    [SCENARIO_PROG_2026_ID]: SEED_LINE_ITEMS_PROG_2026,
    [SCENARIO_RKAP_2027_ID]: SEED_LINE_ITEMS_RKAP_2027,
  });
  const [facilitiesByScenario, setFacilitiesByScenario] = useState<Record<string, LoanFacility[]>>({
    [SCENARIO_PROG_2026_ID]: SEED_LOAN_FACILITIES_PROG_2026,
    [SCENARIO_RKAP_2027_ID]: SEED_LOAN_FACILITIES_RKAP_2027,
  });
  const [drawdownsByScenario, setDrawdownsByScenario] = useState<Record<string, LoanDrawdown[]>>({
    [SCENARIO_PROG_2026_ID]: SEED_LOAN_DRAWDOWNS_PROG_2026,
    [SCENARIO_RKAP_2027_ID]: SEED_LOAN_DRAWDOWNS_RKAP_2027,
  });
  const [payrollByScenario, setPayrollByScenario] = useState<Record<string, PayrollGroup[]>>({
    [SCENARIO_PROG_2026_ID]: SEED_PAYROLL_GROUPS_2026,
    [SCENARIO_RKAP_2027_ID]: SEED_PAYROLL_GROUPS_2027,
  });
  const [openingBalancesByScenario, setOpeningBalancesByScenario] = useState<
    Record<string, OpeningBalance[]>
  >({
    [SCENARIO_PROG_2026_ID]: SEED_OPENING_BALANCES_PROG_2026,
    [SCENARIO_RKAP_2027_ID]: SEED_OPENING_BALANCES_RKAP_2027,
  });
  const [beginningCashByScenario, setBeginningCashByScenario] = useState<Record<string, number>>({
    [SCENARIO_PROG_2026_ID]: 301_000_000,
    [SCENARIO_RKAP_2027_ID]: 12_194_555,
  });

  // G09: Per-scenario AssetModule isolation (editing Scenario A never mutates Scenario B!)
  const [assetModulesByScenario, setAssetModulesByScenario] = useState<
    Record<string, AssetModule[]>
  >({
    [SCENARIO_PROG_2026_ID]: SEED_ASSET_MODULES_2026.map((m) => ({
      ...m,
      scenario_id: SCENARIO_PROG_2026_ID,
    })),
    [SCENARIO_RKAP_2027_ID]: SEED_ASSET_MODULES_2026.map((m) => ({
      ...m,
      scenario_id: SCENARIO_RKAP_2027_ID,
    })),
  });
  const [assumptions, setAssumptions] = useState<AssumptionItem[]>(SEED_ASSUMPTIONS);
  const [draftSyncStatus, setDraftSyncStatus] = useState<
    "idle" | "saving" | "saved" | "conflict" | "error"
  >("idle");

  const [whatIf, setWhatIf] = useState<WhatIfAdjustments>({});
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("MILLION");
  const [scenarioVersions, setScenarioVersions] = useState<ScenarioVersionRecord[]>([]);
  const [versionsLoading, setVersionsLoading] = useState<boolean>(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    supabaseConnected ? [] : SEED_AUDIT_LOGS
  );
  const [exportLogs, setExportLogs] = useState<ExportLogEntry[]>(
    supabaseConnected ? [] : SEED_EXPORT_LOGS
  );
  const [hydratedLocal, setHydratedLocal] = useState(false);

  // G01: Only hydrate & persist localStorage in offline/demo mode (when Supabase is NOT connected).
  // When Supabase is connected, server `fiscal_scenarios.draft_payload` is authoritative!
  useEffect(() => {
    if (supabaseConnected) {
      setHydratedLocal(true);
      return;
    }
    try {
      const raw = window.localStorage.getItem(LOCAL_PERSIST_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          lineItemsByScenario?: Record<string, LineItem[]>;
          facilitiesByScenario?: Record<string, LoanFacility[]>;
          drawdownsByScenario?: Record<string, LoanDrawdown[]>;
          payrollByScenario?: Record<string, PayrollGroup[]>;
          assetModulesByScenario?: Record<string, AssetModule[]>;
          scenarioMeta?: Record<
            string,
            {
              budget_locked?: boolean;
              budget_source_label?: string | null;
              locked_actual_through_month?: number;
            }
          >;
        };
        if (parsed.lineItemsByScenario && typeof parsed.lineItemsByScenario === "object") {
          setLineItemsByScenario((prev) => ({
            ...prev,
            ...parsed.lineItemsByScenario,
          }));
        }
        if (parsed.facilitiesByScenario && typeof parsed.facilitiesByScenario === "object") {
          setFacilitiesByScenario((prev) => ({
            ...prev,
            ...parsed.facilitiesByScenario,
          }));
        }
        if (parsed.drawdownsByScenario && typeof parsed.drawdownsByScenario === "object") {
          setDrawdownsByScenario((prev) => ({
            ...prev,
            ...parsed.drawdownsByScenario,
          }));
        }
        if (parsed.payrollByScenario && typeof parsed.payrollByScenario === "object") {
          setPayrollByScenario((prev) => ({
            ...prev,
            ...parsed.payrollByScenario,
          }));
        }
        if (parsed.assetModulesByScenario && typeof parsed.assetModulesByScenario === "object") {
          setAssetModulesByScenario((prev) => ({
            ...prev,
            ...parsed.assetModulesByScenario,
          }));
        }
        if (parsed.scenarioMeta && typeof parsed.scenarioMeta === "object") {
          setScenarios((prev) =>
            prev.map((sc) => {
              const meta = parsed.scenarioMeta?.[sc.id];
              if (!meta) return sc;
              return {
                ...sc,
                budget_locked: meta.budget_locked ?? sc.budget_locked,
                budget_source_label: meta.budget_source_label ?? sc.budget_source_label,
                locked_actual_through_month:
                  meta.locked_actual_through_month ?? sc.locked_actual_through_month,
              };
            })
          );
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydratedLocal(true);
    }
  }, [supabaseConnected]);

  useEffect(() => {
    if (!hydratedLocal || supabaseConnected) return;
    try {
      const scenarioMeta: Record<
        string,
        {
          budget_locked?: boolean;
          budget_source_label?: string | null;
          locked_actual_through_month?: number;
        }
      > = {};
      for (const sc of scenarios) {
        scenarioMeta[sc.id] = {
          budget_locked: sc.budget_locked,
          budget_source_label: sc.budget_source_label,
          locked_actual_through_month: sc.locked_actual_through_month,
        };
      }
      window.localStorage.setItem(
        LOCAL_PERSIST_KEY,
        JSON.stringify({
          lineItemsByScenario,
          facilitiesByScenario,
          drawdownsByScenario,
          payrollByScenario,
          assetModulesByScenario,
          scenarioMeta,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    hydratedLocal,
    supabaseConnected,
    lineItemsByScenario,
    facilitiesByScenario,
    drawdownsByScenario,
    payrollByScenario,
    assetModulesByScenario,
    scenarios,
  ]);

  // Hydrate live data from Supabase (financepr-sig)
  const refreshSupabaseData = useCallback(async () => {
    if (!supabaseConnected) return;
    const supabase = createClient();
    if (!supabase) return;

    setAuthLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setProfiles([]);
        setCurrentUserId("");
        setAuthUserFallback(null);
        setProfileMissing(false);
        return;
      }

      // 1. Load own profile
      const { data: ownProfile, error: ownProfileErr } = await supabase
        .from("profiles")
        .select("id, name, email, role, is_active")
        .eq("id", user.id)
        .maybeSingle();

      if (ownProfileErr) {
        console.warn("Warning reading public.profiles:", ownProfileErr.code, ownProfileErr.message);
        setProfileErrorDetail(`${ownProfileErr.code ?? "ERR"}: ${ownProfileErr.message}`);
      } else {
        setProfileErrorDetail(null);
      }

      if (ownProfile) {
        setProfileMissing(false);
        setCurrentUserId(ownProfile.id);
        setAuthUserFallback(ownProfile as UserProfile);

        if (ownProfile.role === "ADMIN") {
          const { data: allProfiles } = await supabase
            .from("profiles")
            .select("id, name, email, role, is_active")
            .order("created_at", { ascending: true });
          if (allProfiles && allProfiles.length > 0) {
            setProfiles(allProfiles as UserProfile[]);
          } else {
            setProfiles([ownProfile as UserProfile]);
          }
        } else {
          setProfiles([ownProfile as UserProfile]);
        }
      } else {
        setProfileMissing(true);
        const fallback: UserProfile = {
          id: user.id,
          name: (user.user_metadata?.name as string) || user.email?.split("@")[0] || "Pengguna",
          email: user.email || "",
          role: "SPECTATOR",
          is_active: false,
        };
        setCurrentUserId(user.id);
        setAuthUserFallback(fallback);
        setProfiles([fallback]);
      }

      // 2. Load scenarios, COA, audit_logs, export_logs in parallel
      const [scRes, coaRes, audRes, expRes] = await Promise.all([
        supabase
          .from("fiscal_scenarios")
          .select("*")
          .order("year", { ascending: true }),
        supabase
          .from("coa_accounts")
          .select("account_code, account_name, statement_type, report_line, normal_balance, is_active")
          .order("account_code", { ascending: true }),
        supabase
          .from("audit_logs")
          .select("id, actor_id, actor_name, action, object, old_value, new_value, reason, created_at")
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("export_logs")
          .select("id, scenario_id, export_type, file_name, storage_path, sheets_included, created_by_name, created_at")
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      if (scRes.data && scRes.data.length > 0) {
        type DbScenarioRow = FiscalScenario & {
          draft_payload?: {
            openingBalances?: OpeningBalance[];
            lineItems?: LineItem[];
            loanFacilities?: LoanFacility[];
            loanDrawdowns?: LoanDrawdown[];
            payrollGroups?: PayrollGroup[];
            assetModules?: AssetModule[];
            beginningCashRupiah?: number;
          } | null;
        };
        const dbScenarios = scRes.data as DbScenarioRow[];
        // G01: Hydrate authoritative server-persisted draft_payload per scenario
        for (const row of dbScenarios) {
          const dp = row.draft_payload;
          if (!dp || typeof dp !== "object") continue;
          if (Array.isArray(dp.lineItems) && dp.lineItems.length > 0) {
            setLineItemsByScenario((prev) => ({ ...prev, [row.id]: dp.lineItems! }));
          }
          if (Array.isArray(dp.loanFacilities)) {
            setFacilitiesByScenario((prev) => ({ ...prev, [row.id]: dp.loanFacilities! }));
          }
          if (Array.isArray(dp.loanDrawdowns)) {
            setDrawdownsByScenario((prev) => ({ ...prev, [row.id]: dp.loanDrawdowns! }));
          }
          if (Array.isArray(dp.payrollGroups)) {
            setPayrollByScenario((prev) => ({ ...prev, [row.id]: dp.payrollGroups! }));
          }
          if (Array.isArray(dp.assetModules)) {
            setAssetModulesByScenario((prev) => ({ ...prev, [row.id]: dp.assetModules! }));
          }
          if (Array.isArray(dp.openingBalances)) {
            setOpeningBalancesByScenario((prev) => ({ ...prev, [row.id]: dp.openingBalances! }));
          }
          if (typeof dp.beginningCashRupiah === "number" && Number.isFinite(dp.beginningCashRupiah)) {
            setBeginningCashByScenario((prev) => ({ ...prev, [row.id]: dp.beginningCashRupiah! }));
          }
        }
        setScenarios((prev) => {
          const prevById = new Map(prev.map((s) => [s.id, s]));
          const dbIds = new Set(dbScenarios.map((s) => s.id));
          const mergedDb = dbScenarios.map((dbSc) => {
            const existing = prevById.get(dbSc.id);
            return withDefaultBudgetMeta({
              ...dbSc,
              budget_locked: existing?.budget_locked ?? dbSc.budget_locked,
              budget_source_label: existing?.budget_source_label ?? dbSc.budget_source_label,
              locked_actual_through_month:
                existing?.locked_actual_through_month ?? dbSc.locked_actual_through_month,
            });
          });
          // Preserve locally generated scenarios (e.g. Prognosa 2027 pulled from RKAP 2027 Final)
          const localOnly = prev.filter((s) => !dbIds.has(s.id));
          const combined = [...mergedDb, ...localOnly];
          setActiveScenarioId((curr) =>
            combined.some((s) => s.id === curr) ? curr : combined[0].id
          );
          return combined;
        });
      }

      if (coaRes.data && coaRes.data.length > 0) {
        setCoaAccounts(
          coaRes.data.map((c) => ({
            account_code: String(c.account_code).trim(),
            account_name: c.account_name,
            statement_type: c.statement_type,
            report_line: c.report_line,
            normal_balance: c.normal_balance,
            is_active: c.is_active,
          }))
        );
      }

      if (!audRes.error && audRes.data) {
        setAuditLogs(
          audRes.data.map((a) => ({
            id: a.id,
            actor_id: a.actor_id,
            actor_name: a.actor_name || "Sistem",
            action: a.action,
            object: a.object,
            old_value: a.old_value,
            new_value: a.new_value,
            reason: a.reason,
            created_at: a.created_at,
          }))
        );
      }

      if (!expRes.error && expRes.data) {
        setExportLogs(
          expRes.data.map((e) => ({
            id: e.id,
            scenario_id: e.scenario_id,
            export_type: e.export_type,
            file_name: e.file_name,
            storage_path: e.storage_path,
            sheets_included: e.sheets_included || [],
            created_by_name: e.created_by_name || "Pengguna",
            created_at: e.created_at,
          }))
        );
      }
    } catch (err) {
      console.error("Failed to load Supabase data:", err);
    } finally {
      setAuthLoading(false);
    }
  }, [supabaseConnected]);

  useEffect(() => {
    if (!supabaseConnected) return;
    refreshSupabaseData();

    const supabase = createClient();
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event) => {
      refreshSupabaseData();
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [supabaseConnected, refreshSupabaseData]);

  const signOut = useCallback(async () => {
    if (!supabaseConnected) return;
    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    window.location.href = "/login";
  }, [supabaseConnected]);

  const currentUser = useMemo(() => {
    const found = profiles.find((p) => p.id === currentUserId);
    if (found) return found;
    if (authUserFallback) return authUserFallback;
    return profiles[0] ?? FALLBACK_GUEST_USER;
  }, [profiles, currentUserId, authUserFallback]);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0],
    [scenarios, activeScenarioId]
  );

  const appendAudit = useCallback(
    (action: string, object: string, oldVal: unknown, newVal: unknown, reason?: string) => {
      const entry: AuditLogEntry = {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actor_id: currentUser.id,
        actor_name: currentUser.name,
        action,
        object,
        old_value: oldVal,
        new_value: newVal,
        reason,
        created_at: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev]);

      if (supabaseConnected && currentUser.id && currentUser.id !== "unauthenticated") {
        const supabase = createClient();
        if (supabase) {
          void supabase.from("audit_logs").insert({
            actor_id: currentUser.id,
            actor_name: currentUser.name,
            action,
            object,
            old_value: oldVal ?? null,
            new_value: newVal ?? null,
            reason: reason ?? null,
          });
        }
      }
    },
    [currentUser, supabaseConnected]
  );

  // Helper to resolve per-scenario inputs with safe fallback
  const buildEngineInputForScenario = useCallback(
    (sc: FiscalScenario, applyWhatIf: boolean): CalculationEngineInput => {
      const isRkap = sc.type === "RKAP";
      const fallbackId = isRkap ? SCENARIO_RKAP_2027_ID : SCENARIO_PROG_2026_ID;
      const seedFacs = isRkap ? SEED_LOAN_FACILITIES_RKAP_2027 : SEED_LOAN_FACILITIES_PROG_2026;
      const seedDds = isRkap ? SEED_LOAN_DRAWDOWNS_RKAP_2027 : SEED_LOAN_DRAWDOWNS_PROG_2026;
      const baselineExistingShlPrincipal = computeInitialExistingShlPrincipal(
        seedFacs,
        seedDds,
        sc
      );
      return {
        scenario: sc,
        coaAccounts,
        openingBalances:
          openingBalancesByScenario[sc.id] ??
          (isRkap ? SEED_OPENING_BALANCES_RKAP_2027 : SEED_OPENING_BALANCES_PROG_2026),
        lineItems:
          lineItemsByScenario[sc.id] ??
          lineItemsByScenario[fallbackId] ??
          (isRkap ? SEED_LINE_ITEMS_RKAP_2027 : SEED_LINE_ITEMS_PROG_2026),
        loanFacilities:
          facilitiesByScenario[sc.id] ??
          facilitiesByScenario[fallbackId] ??
          seedFacs,
        loanDrawdowns:
          drawdownsByScenario[sc.id] ??
          drawdownsByScenario[fallbackId] ??
          seedDds,
        payrollGroups:
          payrollByScenario[sc.id] ??
          payrollByScenario[fallbackId] ??
          (isRkap ? SEED_PAYROLL_GROUPS_2027 : SEED_PAYROLL_GROUPS_2026),
        assetModules:
          assetModulesByScenario[sc.id] ??
          assetModulesByScenario[fallbackId] ??
          SEED_ASSET_MODULES_2026,
        beginningCashRupiah:
          beginningCashByScenario[sc.id] ?? (isRkap ? 12_194_555 : 301_000_000),
        baselineExistingShlPrincipal,
        ...(applyWhatIf ? { whatIf } : {}),
      };
    },
    [
      coaAccounts,
      openingBalancesByScenario,
      lineItemsByScenario,
      facilitiesByScenario,
      drawdownsByScenario,
      payrollByScenario,
      assetModulesByScenario,
      beginningCashByScenario,
      whatIf,
    ]
  );

  const progScenario =
    scenarios.find((s) => s.id === SCENARIO_PROG_2026_ID) ??
    scenarios.find((s) => s.type === "PROGNOSA") ??
    scenarios[0];
  const rkapScenario =
    scenarios.find((s) => s.id === SCENARIO_RKAP_2027_ID) ??
    scenarios.find((s) => s.type === "RKAP") ??
    scenarios[1] ??
    scenarios[0];

  const progEngineInput = useMemo(
    () => buildEngineInputForScenario(progScenario, false),
    [buildEngineInputForScenario, progScenario]
  );
  const rkapEngineInput = useMemo(
    () => buildEngineInputForScenario(rkapScenario, true),
    [buildEngineInputForScenario, rkapScenario]
  );
  const activeEngineInput = useMemo(
    () => buildEngineInputForScenario(activeScenario, activeScenario.type === "RKAP"),
    [buildEngineInputForScenario, activeScenario]
  );

  const prog2026Result = useMemo(() => runCalculationEngine(progEngineInput), [progEngineInput]);
  const rkap2027Result = useMemo(() => runCalculationEngine(rkapEngineInput), [rkapEngineInput]);
  const activeResult = useMemo(() => {
    if (activeScenario.id === progScenario.id) return prog2026Result;
    if (activeScenario.id === rkapScenario.id) return rkap2027Result;
    return runCalculationEngine(activeEngineInput);
  }, [
    activeScenario.id,
    progScenario.id,
    rkapScenario.id,
    prog2026Result,
    rkap2027Result,
    activeEngineInput,
  ]);

  const activeLineItems = activeResult.calculatedLineItems;

  const isAdmin = currentUser.role === "ADMIN" && currentUser.is_active;
  const canExport =
    (currentUser.role === "ACCOUNTING" || currentUser.role === "ADMIN") &&
    currentUser.is_active;
  const canEditActiveScenario =
    (currentUser.role === "ACCOUNTING" || currentUser.role === "ADMIN") &&
    currentUser.is_active &&
    activeScenario.status === "DRAFT";
  const isBudgetLocked = activeScenario.budget_locked ?? activeScenario.type === "PROGNOSA";
  const lockedActualThroughMonth =
    activeScenario.type === "PROGNOSA"
      ? (activeScenario.locked_actual_through_month ?? 0)
      : 0;

  const getScenarioStorageKey = useCallback(
    (sc: FiscalScenario) => {
      if (lineItemsByScenario[sc.id]) return sc.id;
      return sc.type === "RKAP" ? SCENARIO_RKAP_2027_ID : SCENARIO_PROG_2026_ID;
    },
    [lineItemsByScenario]
  );

  const setCurrentUserRole = useCallback(
    (role: UserRole) => {
      if (supabaseConnected) return;
      const target = profiles.find((p) => p.role === role);
      if (target) {
        setCurrentUserId(target.id);
      }
    },
    [profiles, supabaseConnected]
  );

  const updateUserRole = useCallback(
    (userId: string, role: UserRole) => {
      if (!isAdmin) return;
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id === userId) {
            appendAudit("Ubah Role Pengguna", p.email, { role: p.role }, { role });
            return { ...p, role };
          }
          return p;
        })
      );
      if (supabaseConnected) {
        const supabase = createClient();
        if (supabase) {
          void supabase
            .from("profiles")
            .update({ role, updated_at: new Date().toISOString() })
            .eq("id", userId);
        }
      }
    },
    [isAdmin, appendAudit, supabaseConnected]
  );

  const toggleUserActive = useCallback(
    (userId: string) => {
      if (!isAdmin) return;
      let nextActive: boolean | null = null;
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id === userId) {
            nextActive = !p.is_active;
            appendAudit(
              "Ubah Status Pengguna",
              p.email,
              { is_active: p.is_active },
              { is_active: !p.is_active }
            );
            return { ...p, is_active: !p.is_active };
          }
          return p;
        })
      );
      if (supabaseConnected && nextActive !== null) {
        const supabase = createClient();
        if (supabase) {
          void supabase
            .from("profiles")
            .update({ is_active: nextActive, updated_at: new Date().toISOString() })
            .eq("id", userId);
        }
      }
    },
    [isAdmin, appendAudit, supabaseConnected]
  );

  const addOrUpdateCoa = useCallback(
    (acc: CoaAccount) => {
      if (!isAdmin) return;
      setCoaAccounts((prev) => {
        const exists = prev.find((c) => c.account_code === acc.account_code);
        appendAudit(
          exists ? "Ubah Master COA" : "Tambah Master COA",
          acc.account_code,
          exists ?? null,
          acc
        );
        if (exists) {
          return prev.map((c) => (c.account_code === acc.account_code ? acc : c));
        }
        return [...prev, acc].sort((a, b) => a.account_code.localeCompare(b.account_code));
      });
      if (supabaseConnected) {
        const supabase = createClient();
        if (supabase) {
          void supabase.from("coa_accounts").upsert({
            account_code: acc.account_code,
            account_name: acc.account_name,
            statement_type: acc.statement_type,
            report_line: acc.report_line ?? null,
            normal_balance: acc.normal_balance,
            is_active: acc.is_active ?? true,
          });
        }
      }
    },
    [isAdmin, appendAudit, supabaseConnected]
  );

  const updateCutoffMonth = useCallback(
    (month: number) => {
      if (!canEditActiveScenario) return;
      const oldMonth = activeScenario.cutoff_month;
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id ? { ...s, cutoff_month: month, updated_at: new Date().toISOString() } : s
        )
      );
      appendAudit("Ubah cut-off", activeScenario.name, { cutoff_month: oldMonth }, { cutoff_month: month });
      if (supabaseConnected) {
        const supabase = createClient();
        if (supabase) {
          void supabase
            .from("fiscal_scenarios")
            .update({ cutoff_month: month, updated_at: new Date().toISOString() })
            .eq("id", activeScenario.id);
        }
      }
    },
    [canEditActiveScenario, activeScenario, appendAudit, supabaseConnected]
  );

  const toggleWithShl = useCallback(
    (withShl: boolean) => {
      if (!canEditActiveScenario) return;
      const oldVal = activeScenario.with_shl;
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id ? { ...s, with_shl: withShl, updated_at: new Date().toISOString() } : s
        )
      );
      appendAudit("Ubah Skenario SHL", activeScenario.name, { with_shl: oldVal }, { with_shl: withShl });
      if (supabaseConnected) {
        const supabase = createClient();
        if (supabase) {
          void supabase
            .from("fiscal_scenarios")
            .update({ with_shl: withShl, updated_at: new Date().toISOString() })
            .eq("id", activeScenario.id);
        }
      }
    },
    [canEditActiveScenario, activeScenario, appendAudit, supabaseConnected]
  );

  const toggleBudgetLock = useCallback(
    (locked: boolean) => {
      if (!canEditActiveScenario) return;
      const oldVal = activeScenario.budget_locked ?? true;
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id
            ? { ...s, budget_locked: locked, updated_at: new Date().toISOString() }
            : s
        )
      );
      appendAudit(
        locked ? "Kunci Anggaran Awal Tahun" : "Buka Kunci Anggaran Awal Tahun",
        activeScenario.name,
        { budget_locked: oldVal },
        { budget_locked: locked }
      );
    },
    [canEditActiveScenario, activeScenario, appendAudit]
  );

  const updateLineItemCell = useCallback(
    (lineItemId: string, monthIndex: number, amount: number) => {
      if (!canEditActiveScenario) return;
      if (
        activeScenario.type === "PROGNOSA" &&
        monthIndex < lockedActualThroughMonth
      ) {
        return; // Bulan realisasi yang sudah diimpor & terkunci tidak boleh diubah
      }
      const storageKey = getScenarioStorageKey(activeScenario);
      const isForecastCell =
        activeScenario.type === "RKAP" || monthIndex >= activeScenario.cutoff_month;

      setLineItemsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((item) => {
          if (item.id !== lineItemId) return item;
          const nextMonthly = [...item.monthly];
          const oldAmount = nextMonthly[monthIndex];
          nextMonthly[monthIndex] = amount;

          const nextOverrides: (number | null)[] = Array.from({ length: 12 }, (_, idx) =>
            item.manual_overrides?.[idx] ?? null
          );
          if (isForecastCell) {
            nextOverrides[monthIndex] = amount; // D06: 0 is valid explicit manual override
          }

          appendAudit(
            isForecastCell ? "Manual Override Bulanan" : "Ubah Nilai Bulanan",
            `${item.item_name} (Bulan ${monthIndex + 1})`,
            { amount: oldAmount },
            { amount }
          );
          return { ...item, monthly: nextMonthly, manual_overrides: nextOverrides };
        });
        return { ...prev, [storageKey]: updated };
      });
    },
    [canEditActiveScenario, activeScenario, lockedActualThroughMonth, getScenarioStorageKey, appendAudit]
  );

  const resetLineItemMonthToAuto = useCallback(
    (lineItemId: string, monthIndex: number) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setLineItemsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((item) => {
          if (item.id !== lineItemId) return item;
          const nextOverrides: (number | null)[] = Array.from({ length: 12 }, (_, idx) =>
            item.manual_overrides?.[idx] ?? null
          );
          nextOverrides[monthIndex] = null;
          appendAudit(
            "Reset ke Auto",
            `${item.item_name} (Bulan ${monthIndex + 1})`,
            { override: item.manual_overrides?.[monthIndex] ?? null },
            { override: null }
          );
          return { ...item, manual_overrides: nextOverrides };
        });
        return { ...prev, [storageKey]: updated };
      });
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit]
  );

  const applyAnnualTargetDistribution = useCallback(
    (lineItemId: string, newAnnualTarget: number, mode: AnnualDistributionMode) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setLineItemsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((item) => {
          if (item.id !== lineItemId) return item;
          const nextOverrides = distributeAnnualTarget({
            item,
            newAnnualTarget,
            mode,
            scenarioType: activeScenario.type,
            cutoffMonth: activeScenario.cutoff_month,
          });
          appendAudit(
            "Distribusi Target Tahunan",
            `${item.item_name} (${mode})`,
            { annual: item.monthly.reduce((s, v) => s + v, 0) },
            { newAnnualTarget, mode }
          );
          return { ...item, manual_overrides: nextOverrides };
        });
        return { ...prev, [storageKey]: updated };
      });
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit]
  );

  const updateFundingPolicy = useCallback(
    (partial: Partial<FundingPolicy>) => {
      if (!canEditActiveScenario) return;
      const currentPolicy = activeScenario.funding_policy ?? DEFAULT_FUNDING_POLICY;
      const nextPolicy: FundingPolicy = {
        autoProposeShl: partial.autoProposeShl ?? currentPolicy.autoProposeShl,
        minCashRupiah: Math.max(0, partial.minCashRupiah ?? currentPolicy.minCashRupiah),
        drawIncrementRupiah: Math.max(
          1_000_000,
          partial.drawIncrementRupiah ?? currentPolicy.drawIncrementRupiah
        ),
      };
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id
            ? { ...s, funding_policy: nextPolicy, updated_at: new Date().toISOString() }
            : s
        )
      );
      appendAudit("Ubah Kebijakan Auto-SHL", activeScenario.name, currentPolicy, nextPolicy);
    },
    [canEditActiveScenario, activeScenario, appendAudit]
  );

  const updateOperationalVolume = useCallback(
    (volumeTon: number) => {
      if (!canEditActiveScenario) return;
      const safeVol = Math.max(0, Number.isFinite(volumeTon) ? volumeTon : 0);
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id
            ? { ...s, operational_volume_ton: safeVol, updated_at: new Date().toISOString() }
            : s
        )
      );
      appendAudit("Ubah Driver Volume (Ton)", activeScenario.name, { volume: activeScenario.operational_volume_ton }, { volume: safeVol });
    },
    [canEditActiveScenario, activeScenario, appendAudit]
  );

  const forkActiveScenario = useCallback(
    (newName: string) => {
      const cleanName = newName.trim();
      if (cleanName.length < 3) {
        return { ok: false, message: "Nama skenario fork minimal 3 karakter." };
      }
      const newId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `fork-${Date.now()}`;
      const srcKey = getScenarioStorageKey(activeScenario);
      const forkedScenario: FiscalScenario = {
        ...activeScenario,
        id: newId,
        name: cleanName,
        status: "DRAFT",
        base_scenario_id: activeScenario.id,
        assumption_version: 1,
        revision: 1,
        finalized_by: null,
        finalized_at: null,
        updated_at: new Date().toISOString(),
      };

      const cloneLineItems = (lineItemsByScenario[srcKey] ?? []).map((li) => ({
        ...li,
        scenario_id: newId,
        monthly: [...li.monthly],
        auto_monthly: li.auto_monthly ? [...li.auto_monthly] : undefined,
        manual_overrides: li.manual_overrides ? [...li.manual_overrides] : undefined,
      }));
      const cloneFacs = (facilitiesByScenario[srcKey] ?? []).map((f) => ({
        ...f,
        scenario_id: newId,
      }));
      const cloneDraws = (drawdownsByScenario[srcKey] ?? []).map((d) => ({ ...d }));
      const clonePayroll = (payrollByScenario[srcKey] ?? []).map((p) => ({
        ...p,
        scenario_id: newId,
      }));
      const cloneOpening = (openingBalancesByScenario[srcKey] ?? []).map((ob) => ({ ...ob }));
      const cloneAssets = (assetModulesByScenario[srcKey] ?? SEED_ASSET_MODULES_2026).map((am) => ({
        ...am,
        scenario_id: newId,
      }));

      setScenarios((prev) => [...prev, forkedScenario]);
      setLineItemsByScenario((prev) => ({ ...prev, [newId]: cloneLineItems }));
      setFacilitiesByScenario((prev) => ({ ...prev, [newId]: cloneFacs }));
      setDrawdownsByScenario((prev) => ({ ...prev, [newId]: cloneDraws }));
      setPayrollByScenario((prev) => ({ ...prev, [newId]: clonePayroll }));
      setAssetModulesByScenario((prev) => ({ ...prev, [newId]: cloneAssets }));
      setOpeningBalancesByScenario((prev) => ({ ...prev, [newId]: cloneOpening }));
      setBeginningCashByScenario((prev) => ({
        ...prev,
        [newId]: prev[srcKey] ?? 12_194_555,
      }));
      setActiveScenarioId(newId);
      appendAudit("Fork Skenario Draft Baru", cleanName, { parent: activeScenario.name }, { newId });
      return {
        ok: true,
        scenarioId: newId,
        message: `Draft baru "${cleanName}" berhasil di-fork dari ${activeScenario.name}.`,
      };
    },
    [
      activeScenario,
      getScenarioStorageKey,
      lineItemsByScenario,
      facilitiesByScenario,
      drawdownsByScenario,
      payrollByScenario,
      assetModulesByScenario,
      openingBalancesByScenario,
      appendAudit,
    ]
  );

  const refreshVersions = useCallback(async () => {
    setVersionsLoading(true);
    try {
      const res = await fetch("/api/versions", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { versions?: ScenarioVersionRecord[] };
        if (Array.isArray(data.versions)) {
          setScenarioVersions(data.versions);
        }
      }
    } catch {
      // ignore network error in offline mode
    } finally {
      setVersionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && currentUser.id !== "unauthenticated") {
      void refreshVersions();
    }
  }, [authLoading, currentUser.id, refreshVersions]);

  const publishImmutableVersion = useCallback(
    async (label: string) => {
      try {
        const res = await fetch("/api/versions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            engineInput: activeEngineInput,
            label: label.trim() || `${activeScenario.name} Snapshot`,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, message: data.error ?? "Gagal memproses & menyimpan versi snapshot." };
        }
        const created = data.version as ScenarioVersionRecord;
        setScenarioVersions((prev) => [created, ...prev.filter((v) => v.id !== created.id)]);
        if (supabaseConnected) {
          void refreshSupabaseData();
        }
        return {
          ok: true,
          version: created,
          message: `Versi ${created.version_code} tersimpan immutable dengan ${created.formula_count} sel formula Excel hidup (SHA-256: ${created.artifact_sha256?.slice(0, 10) ?? "-"}).`,
        };
      } catch {
        return { ok: false, message: "Gagal menghubungi server untuk menyimpan versi." };
      }
    },
    [activeEngineInput, activeScenario.name, supabaseConnected, refreshSupabaseData]
  );

  const finalizeVersion = useCallback(
    async (versionId: string, reason?: string) => {
      try {
        const res = await fetch(`/api/versions/${versionId}/finalize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, message: data.error ?? "Gagal memfinalkan versi." };
        }
        await refreshVersions();
        if (supabaseConnected) {
          void refreshSupabaseData();
        }
        return { ok: true, message: data.message ?? "Versi ditetapkan sebagai Final." };
      } catch {
        return { ok: false, message: "Gagal menghubungi server untuk finalisasi versi." };
      }
    },
    [refreshVersions, supabaseConnected, refreshSupabaseData]
  );

  const updateLineItemAnnualBudget = useCallback(
    (lineItemId: string, annualBudget: number) => {
      if (!canEditActiveScenario || isBudgetLocked) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setLineItemsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((item) => {
          if (item.id !== lineItemId) return item;
          const oldBudget = item.annual_budget;
          appendAudit(
            "Ubah Anggaran Tahunan",
            `${activeScenario.name} — ${item.item_name}`,
            { annual_budget: oldBudget },
            { annual_budget: annualBudget }
          );
          return { ...item, annual_budget: annualBudget };
        });
        return { ...prev, [storageKey]: updated };
      });
    },
    [canEditActiveScenario, isBudgetLocked, activeScenario, getScenarioStorageKey, appendAudit]
  );

  const updateLineItemMethod = useCallback(
    (
      lineItemId: string,
      method: ProjectionMethod,
      factor?: number,
      cashLag?: number
    ) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setLineItemsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((item) => {
          if (item.id !== lineItemId) return item;
          appendAudit(
            "Ubah Metode Proyeksi",
            item.item_name,
            { projection_method: item.projection_method, cash_lag_months: item.cash_lag_months },
            { projection_method: method, cash_lag_months: cashLag ?? item.cash_lag_months }
          );
          return {
            ...item,
            projection_method: method,
            projection_factor: factor ?? item.projection_factor,
            cash_lag_months: cashLag ?? item.cash_lag_months,
          };
        });
        return { ...prev, [storageKey]: updated };
      });
    },
    [canEditActiveScenario, activeScenario, lockedActualThroughMonth, getScenarioStorageKey, appendAudit]
  );

  const applyImportedRealisasi = useCallback(
    (rows: Array<{ account_code: string; item_name: string; monthly: number[] }>): RealisasiImportResult => {
      const lockedThrough =
        activeScenario.type === "PROGNOSA"
          ? (activeScenario.locked_actual_through_month ?? 0)
          : 0;

      if (!canEditActiveScenario || activeScenario.type !== "PROGNOSA") {
        return {
          ok: false,
          updatedCount: 0,
          lockedThroughMonth: lockedThrough,
          newlyImportedMonths: [],
          ignoredLockedDiffCells: 0,
          ignoredSamples: [],
          message: "Skenario tidak dalam status Draft atau bukan skenario Prognosa.",
        };
      }

      const targetCutoff = activeScenario.cutoff_month;
      if (targetCutoff <= lockedThrough) {
        const lockedName = lockedThrough > 0 ? MONTH_FULL_NAMES[lockedThrough - 1] : "-";
        const nextMonthNum = Math.min(12, lockedThrough + 1);
        const nextMonthName = MONTH_FULL_NAMES[nextMonthNum - 1];
        return {
          ok: false,
          updatedCount: 0,
          lockedThroughMonth: lockedThrough,
          newlyImportedMonths: [],
          ignoredLockedDiffCells: 0,
          ignoredSamples: [],
          message:
            lockedThrough >= 12
              ? "Seluruh realisasi bulan Januari–Desember sudah terkunci."
              : `Realisasi s.d. ${lockedName} (Bulan 1..${lockedThrough}) sudah terkunci dan tidak dapat ditimpa. Naikkan Bulan Cut-off ke ${nextMonthNum} — ${nextMonthName} terlebih dahulu untuk menambahkan realisasi bulan berikutnya.`,
        };
      }

      const storageKey = getScenarioStorageKey(activeScenario);
      const currentList = lineItemsByScenario[storageKey] ?? [];
      const debitCounts = new Map<string, number>();
      for (const li of currentList) {
        if (li.debit_account) {
          debitCounts.set(li.debit_account, (debitCounts.get(li.debit_account) ?? 0) + 1);
        }
      }

      const newlyImportedMonths: number[] = [];
      for (let m = lockedThrough; m < targetCutoff; m++) {
        newlyImportedMonths.push(m + 1);
      }

      let updatedCount = 0;
      let ignoredLockedDiffCells = 0;
      const ignoredSamples: Array<{
        item_name: string;
        month: number;
        existingVal: number;
        fileVal: number;
      }> = [];

      const nextList = currentList.map((item) => {
        const match = findMatchingImportRow(item, rows, debitCounts);
        if (!match) return item;

        // 1. Check locked months (0 .. lockedThrough - 1): NEVER overwrite!
        for (let m = 0; m < lockedThrough; m++) {
          const existingVal = item.monthly[m] ?? 0;
          const fileVal = match.monthly[m] ?? existingVal;
          if (Math.abs(existingVal - fileVal) > 0.5) {
            ignoredLockedDiffCells += 1;
            if (ignoredSamples.length < 5) {
              ignoredSamples.push({
                item_name: item.item_name,
                month: m + 1,
                existingVal,
                fileVal,
              });
            }
          }
        }

        // 2. Append ONLY newly open months (lockedThrough .. targetCutoff - 1)
        const nextMonthly = [...item.monthly];
        for (let m = lockedThrough; m < targetCutoff; m++) {
          nextMonthly[m] = match.monthly[m] ?? nextMonthly[m];
        }
        updatedCount += 1;
        return { ...item, monthly: nextMonthly };
      });

      setLineItemsByScenario((prev) => ({ ...prev, [storageKey]: nextList }));

      // Advance progressive lock so newly imported months are now permanently locked too!
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id
            ? {
                ...s,
                locked_actual_through_month: targetCutoff,
                updated_at: new Date().toISOString(),
              }
            : s
        )
      );

      const newMonthLabels = newlyImportedMonths
        .map((m) => MONTH_FULL_NAMES[m - 1])
        .join(", ");
      const lockedRangeLabel =
        lockedThrough > 0
          ? `Jan–${MONTH_FULL_NAMES[lockedThrough - 1]}`
          : "tidak ada";
      const nextLockedRangeLabel = `Jan–${MONTH_FULL_NAMES[targetCutoff - 1]}`;

      appendAudit("Impor Realisasi (Append Terkunci)", activeScenario.name, {
        locked_through_before: lockedThrough,
      }, {
        rows_imported: rows.length,
        items_updated: updatedCount,
        newly_imported_months: newlyImportedMonths,
        locked_through_after: targetCutoff,
        ignored_locked_diff_cells: ignoredLockedDiffCells,
      });

      const baseMsg = `Berhasil menambahkan realisasi bulan ${newMonthLabels} pada ${updatedCount} pos. Realisasi ${nextLockedRangeLabel} sekarang terkunci permanen.`;
      const diffMsg =
        ignoredLockedDiffCells > 0
          ? ` (${ignoredLockedDiffCells} sel pada bulan terkunci ${lockedRangeLabel} yang berbeda di file telah diabaikan sehingga data lama tidak berubah.)`
          : lockedThrough > 0
            ? ` (Data bulan terkunci ${lockedRangeLabel} tetap utuh tidak berubah.)`
            : "";

      return {
        ok: true,
        updatedCount,
        lockedThroughMonth: targetCutoff,
        newlyImportedMonths,
        ignoredLockedDiffCells,
        ignoredSamples,
        message: baseMsg + diffMsg,
      };
    },
    [
      canEditActiveScenario,
      activeScenario,
      getScenarioStorageKey,
      lineItemsByScenario,
      appendAudit,
    ]
  );

  const applyImportedBudgets = useCallback(
    (rows: Array<{ account_code: string; item_name: string; annual_budget: number }>) => {
      if (!canEditActiveScenario || isBudgetLocked || activeScenario.type !== "PROGNOSA") {
        return { updatedCount: 0 };
      }
      const storageKey = getScenarioStorageKey(activeScenario);
      const currentList = lineItemsByScenario[storageKey] ?? [];
      const plItemsOnly = currentList.filter((li) => li.section !== "CASH_OUT");
      const debitCounts = new Map<string, number>();
      for (const li of plItemsOnly) {
        if (li.debit_account) {
          debitCounts.set(li.debit_account, (debitCounts.get(li.debit_account) ?? 0) + 1);
        }
      }

      let updatedCount = 0;
      const nextList = currentList.map((item) => {
        if (item.section === "CASH_OUT") return item;
        const match = findMatchingImportRow(item, rows, debitCounts);
        if (!match) return item;
        updatedCount += 1;
        return { ...item, annual_budget: match.annual_budget };
      });

      setLineItemsByScenario((prev) => ({ ...prev, [storageKey]: nextList }));
      setScenarios((prev) =>
        prev.map((s) =>
          s.id === activeScenario.id
            ? {
                ...s,
                budget_source_label: `Impor Anggaran Awal Tahun (${new Date().toLocaleDateString("id-ID")})`,
                updated_at: new Date().toISOString(),
              }
            : s
        )
      );

      appendAudit("Impor Anggaran Awal Tahun", activeScenario.name, null, {
        rows_imported: rows.length,
        items_updated: updatedCount,
      });
      return { updatedCount };
    },
    [
      canEditActiveScenario,
      isBudgetLocked,
      activeScenario,
      getScenarioStorageKey,
      lineItemsByScenario,
      appendAudit,
    ]
  );

  const createOrSyncPrognosaFromFinalRkap = useCallback(
    (rkapScenarioId: string) => {
      if (
        !(currentUser.role === "ACCOUNTING" || currentUser.role === "ADMIN") ||
        !currentUser.is_active
      ) {
        return {
          ok: false,
          message: "Hanya role Accounting atau Admin yang dapat menarik Anggaran dari RKAP Final.",
        };
      }

      const sourceRkap = scenarios.find(
        (s) => s.id === rkapScenarioId && s.type === "RKAP"
      );
      if (!sourceRkap) {
        return { ok: false, message: "Skenario sumber RKAP tidak ditemukan." };
      }
      if (sourceRkap.status !== "FINAL") {
        return {
          ok: false,
          message: `Skenario "${sourceRkap.name}" masih berstatus DRAFT. Finalisasi RKAP terlebih dahulu agar Anggaran tahun ${sourceRkap.year} resmi terkunci sebelum ditarik ke Prognosa.`,
        };
      }

      const sourceInput = buildEngineInputForScenario(sourceRkap, false);
      const sourceResult = runCalculationEngine(sourceInput);
      const targetScenarioId = `33333333-3333-4333-8333-33333333${sourceRkap.year}`;
      const existingProg = scenarios.find(
        (s) => s.type === "PROGNOSA" && s.year === sourceRkap.year
      );

      if (existingProg && existingProg.status === "FINAL") {
        return {
          ok: false,
          message: `Skenario "${existingProg.name}" sudah berstatus FINAL dan tidak dapat ditimpa.`,
        };
      }

      const progId = existingProg?.id ?? targetScenarioId;
      const existingItems = existingProg ? lineItemsByScenario[progId] : undefined;

      // Build Prognosa line items whose annual_budget is pulled from Final RKAP 12-month totals
      const syncedItems: LineItem[] = sourceResult.calculatedLineItems.map((rkapItem) => {
        const rkapAnnualTotal = Math.round(rkapItem.monthly.reduce((s, v) => s + v, 0));
        const prevItem = existingItems?.find(
          (li) =>
            li.item_name.toLowerCase().trim() === rkapItem.item_name.toLowerCase().trim() &&
            li.section === rkapItem.section
        );

        // Preserve any actuals already imported if syncing into an existing Prognosa draft
        const monthly = prevItem ? [...prevItem.monthly] : [...rkapItem.monthly];
        const method: ProjectionMethod =
          prevItem?.projection_method ??
          (rkapItem.projection_method === "MODULE"
            ? "MODULE"
            : rkapItem.section === "PL_ROUTINE" && rkapItem.lr_category !== "Domestik" && rkapItem.lr_category !== "Beban Bunga"
              ? "ACTUAL_PLUS_SPLIT"
              : "MANUAL");

        return {
          ...rkapItem,
          id: prevItem?.id ?? `p${sourceRkap.year}-${rkapItem.id}`,
          scenario_id: progId,
          annual_budget: rkapAnnualTotal,
          prior_year_amount: rkapAnnualTotal,
          projection_method: method,
          monthly,
        };
      });

      // G08: Never mark Jan RKAP budget as actual! Start at cutoff_month: 0 when no actuals uploaded yet
      const nextProgScenario: FiscalScenario = {
        id: progId,
        name: existingProg?.name ?? `Prognosa ${sourceRkap.year} (Baseline RKAP ${sourceRkap.year})`,
        year: sourceRkap.year,
        type: "PROGNOSA",
        cutoff_month: existingProg?.cutoff_month ?? 0,
        with_shl: sourceRkap.with_shl,
        status: "DRAFT",
        base_scenario_id: sourceRkap.id,
        assumption_version: sourceRkap.assumption_version,
        budget_locked: true,
        budget_source_label: `Tarik Otomatis dari ${sourceRkap.name} (FINAL)`,
        locked_actual_through_month: existingProg?.locked_actual_through_month ?? 0,
        updated_at: new Date().toISOString(),
      };

      setScenarios((prev) => {
        if (prev.some((s) => s.id === progId)) {
          return prev.map((s) => (s.id === progId ? nextProgScenario : s));
        }
        return [...prev, nextProgScenario];
      });

      setLineItemsByScenario((prev) => ({ ...prev, [progId]: syncedItems }));
      setFacilitiesByScenario((prev) => ({
        ...prev,
        [progId]: sourceInput.loanFacilities.map((f) => ({ ...f, scenario_id: progId })),
      }));
      setDrawdownsByScenario((prev) => ({
        ...prev,
        [progId]: [...sourceInput.loanDrawdowns],
      }));
      setPayrollByScenario((prev) => ({
        ...prev,
        [progId]: sourceInput.payrollGroups.map((pg) => ({ ...pg, scenario_id: progId })),
      }));
      setAssetModulesByScenario((prev) => ({
        ...prev,
        [progId]: sourceInput.assetModules.map((am) => ({ ...am, scenario_id: progId })),
      }));
      setOpeningBalancesByScenario((prev) => ({
        ...prev,
        [progId]: [...sourceInput.openingBalances],
      }));
      setBeginningCashByScenario((prev) => ({
        ...prev,
        [progId]: sourceInput.beginningCashRupiah,
      }));

      setActiveScenarioId(progId);

      const plCount = syncedItems.filter((i) => i.section !== "CASH_OUT").length;
      appendAudit("Tarik Anggaran dari RKAP Final", nextProgScenario.name, null, {
        source_rkap: sourceRkap.name,
        target_prognosa: nextProgScenario.name,
        pos_synced: plCount,
        budget_locked: true,
        cutoff_month: nextProgScenario.cutoff_month,
      });

      return {
        ok: true,
        scenarioId: progId,
        itemCount: plCount,
        message: `Berhasil menarik ${plCount} pos Anggaran dari "${sourceRkap.name} (FINAL)" ke "${nextProgScenario.name}" (Cut-off 0 — siap impor realisasi Januari).`,
      };
    },
    [
      currentUser,
      scenarios,
      buildEngineInputForScenario,
      lineItemsByScenario,
      appendAudit,
    ]
  );

  // G07: Authoritative Year-End Rollover from Closing Prognosa to Next-Year RKAP
  const createRkapFromClosingPrognosa = useCallback(
    (prognosaScenarioId: string) => {
      if (
        !(currentUser.role === "ACCOUNTING" || currentUser.role === "ADMIN") ||
        !currentUser.is_active
      ) {
        return {
          ok: false,
          message: "Hanya role Accounting atau Admin yang dapat membuat RKAP dari Closing Prognosa.",
        };
      }
      const sourceProg = scenarios.find(
        (s) => s.id === prognosaScenarioId && s.type === "PROGNOSA"
      );
      if (!sourceProg) {
        return { ok: false, message: "Skenario sumber Prognosa tidak ditemukan." };
      }

      const sourceInput = buildEngineInputForScenario(sourceProg, false);
      const sourceOutput = runCalculationEngine(sourceInput);
      const targetYear = sourceProg.year + 1;
      const targetId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `rkap-${targetYear}-${Date.now()}`;

      const rollover = buildRkapOpeningFromClosingPrognosa({
        sourceScenario: sourceProg,
        sourceOutput,
        sourceLoanFacilities: sourceInput.loanFacilities,
        targetYear,
        targetScenarioId: targetId,
      });

      const nextRkapScenario: FiscalScenario = {
        id: targetId,
        entity_code: sourceProg.entity_code ?? "SIA",
        name: `RKAP ${targetYear} (Rollover dari ${sourceProg.name})`,
        year: targetYear,
        type: "RKAP",
        cutoff_month: 0,
        with_shl: true,
        status: "DRAFT",
        base_scenario_id: sourceProg.id,
        baseline_version_id: rollover.summary.baselineVersionId,
        assumption_version: 1,
        revision: 1,
        data_coverage: "FULL",
        funding_policy: { ...DEFAULT_FUNDING_POLICY, autoProposeShl: true },
        operational_volume_ton: 60_000,
        updated_at: new Date().toISOString(),
      };

      const templateLines = (
        lineItemsByScenario[SCENARIO_RKAP_2027_ID] ?? SEED_LINE_ITEMS_RKAP_2027
      ).map((li) => ({
        ...li,
        id: `r${targetYear}-${li.id}`,
        scenario_id: targetId,
        monthly: [...li.monthly],
        manual_overrides: new Array<number | null>(12).fill(null),
      }));

      setScenarios((prev) => [...prev, nextRkapScenario]);
      setOpeningBalancesByScenario((prev) => ({
        ...prev,
        [targetId]: rollover.openingBalances,
      }));
      setBeginningCashByScenario((prev) => ({
        ...prev,
        [targetId]: rollover.beginningCashRupiah,
      }));
      setFacilitiesByScenario((prev) => ({
        ...prev,
        [targetId]: rollover.rolledFacilities,
      }));
      setDrawdownsByScenario((prev) => ({ ...prev, [targetId]: [] }));
      setLineItemsByScenario((prev) => ({ ...prev, [targetId]: templateLines }));
      setPayrollByScenario((prev) => ({
        ...prev,
        [targetId]: sourceInput.payrollGroups.map((pg) => ({ ...pg, scenario_id: targetId })),
      }));
      setAssetModulesByScenario((prev) => ({
        ...prev,
        [targetId]: sourceInput.assetModules.map((am) => ({ ...am, scenario_id: targetId })),
      }));
      setActiveScenarioId(targetId);

      appendAudit("Rollover Closing Prognosa ke RKAP", nextRkapScenario.name, null, {
        source_prognosa: sourceProg.name,
        closed_pl_net_income_rp: rollover.summary.closedPlNetIncomeRupiah,
        is_opening_balanced: rollover.summary.isOpeningBalanced,
        rolled_facilities: rollover.summary.rolledFacilitiesCount,
      });

      return {
        ok: true,
        scenarioId: targetId,
        message: `RKAP ${targetYear} berhasil dibuat dari saldo akhir ${sourceProg.name} (selisih TB awal Rp ${rollover.summary.totalOpeningBalanceCheckRupiah}, ${rollover.summary.rolledFacilitiesCount} fasilitas pinjaman).`,
      };
    },
    [
      currentUser,
      scenarios,
      buildEngineInputForScenario,
      lineItemsByScenario,
      appendAudit,
    ]
  );

  // G01: Persist active scenario working draft to server `fiscal_scenarios.draft_payload` with optimistic revision
  const saveActiveDraftToServer = useCallback(async () => {
    if (!supabaseConnected || !canEditActiveScenario) {
      return { ok: true, message: "Tersimpan secara lokal." };
    }
    setDraftSyncStatus("saving");
    try {
      const res = await fetch(`/api/drafts/${activeScenario.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: activeScenario.revision,
          draftPayload: {
            scenario: activeScenario,
            openingBalances: activeEngineInput.openingBalances,
            lineItems: activeEngineInput.lineItems,
            loanFacilities: activeEngineInput.loanFacilities,
            loanDrawdowns: activeEngineInput.loanDrawdowns,
            payrollGroups: activeEngineInput.payrollGroups,
            assetModules: activeEngineInput.assetModules,
            beginningCashRupiah: activeEngineInput.beginningCashRupiah,
            whatIf: activeEngineInput.whatIf,
          },
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        setDraftSyncStatus("conflict");
        return { ok: false, message: data.error ?? "Konflik revisi draft di server." };
      }
      if (!res.ok) {
        setDraftSyncStatus("error");
        return { ok: false, message: data.error ?? "Gagal menyimpan draft ke server." };
      }
      if (typeof data.revision === "number") {
        setScenarios((prev) =>
          prev.map((s) =>
            s.id === activeScenario.id
              ? { ...s, revision: data.revision, updated_at: data.updatedAt ?? s.updated_at }
              : s
          )
        );
      }
      setDraftSyncStatus("saved");
      return { ok: true, message: `Draft tersimpan ke server (revisi ${data.revision ?? activeScenario.revision ?? 1}).` };
    } catch {
      setDraftSyncStatus("error");
      return { ok: false, message: "Gagal menghubungi server untuk menyimpan draft." };
    }
  }, [supabaseConnected, canEditActiveScenario, activeScenario, activeEngineInput]);

  const commitWhatIfToRkapDraft = useCallback(() => {
    if (!canEditActiveScenario || activeScenario.type !== "RKAP") return;
    const storageKey = getScenarioStorageKey(activeScenario);
    setLineItemsByScenario((prev) => ({
      ...prev,
      [storageKey]: activeResult.calculatedLineItems,
    }));
    setWhatIf({});
    appendAudit("Simpan Draft RKAP (What-If)", activeScenario.name, null, { whatIf });
  }, [canEditActiveScenario, activeScenario, getScenarioStorageKey, activeResult, whatIf, appendAudit]);

  const bumpAssumptionVersion = useCallback(() => {
    setScenarios((prev) =>
      prev.map((s) =>
        s.id === activeScenario.id
          ? { ...s, assumption_version: s.assumption_version + 1, updated_at: new Date().toISOString() }
          : s
      )
    );
    setAssumptions((prev) =>
      prev.map((a) => ({
        ...a,
        version: a.version + 1,
        updated_at: new Date().toISOString(),
        updated_by_name: currentUser.name,
      }))
    );
  }, [activeScenario.id, currentUser.name]);

  const updateLoanFacilityRate = useCallback(
    (facilityId: string, annualRate: number) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setFacilitiesByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((f) => {
          if (f.id !== facilityId) return f;
          appendAudit("Ubah Suku Bunga", f.facility_name, { annual_rate: f.annual_rate }, { annual_rate: annualRate });
          return { ...f, annual_rate: annualRate };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const updateLoanFacilityPrincipal = useCallback(
    (facilityId: string, principal: number) => {
      if (!canEditActiveScenario) return;
      const safePrincipal = Math.max(0, Number.isFinite(principal) ? principal : 0);
      const storageKey = getScenarioStorageKey(activeScenario);
      setFacilitiesByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((f) => {
          if (f.id !== facilityId) return f;
          appendAudit("Ubah Pokok Pinjaman", f.facility_name, { principal: f.principal }, { principal: safePrincipal });
          return { ...f, principal: safePrincipal };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const addLoanFacility = useCallback(
    (facility: Omit<LoanFacility, "id" | "scenario_id">) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      const newFac: LoanFacility = {
        ...facility,
        id: `fac-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        scenario_id: activeScenario.id,
      };
      setFacilitiesByScenario((prev) => ({
        ...prev,
        [storageKey]: [...(prev[storageKey] ?? []), newFac],
      }));
      appendAudit("Tambah Fasilitas Pinjaman", newFac.facility_name, null, newFac);
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const deleteLoanFacility = useCallback(
    (facilityId: string) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setFacilitiesByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const removed = list.find((f) => f.id === facilityId);
        if (removed) {
          appendAudit(
            "Hapus Fasilitas Pinjaman",
            removed.facility_name,
            { facility_type: removed.facility_type, principal: removed.principal, annual_rate: removed.annual_rate },
            null
          );
        }
        return { ...prev, [storageKey]: list.filter((f) => f.id !== facilityId) };
      });
      setDrawdownsByScenario((prev) => ({
        ...prev,
        [storageKey]: (prev[storageKey] ?? []).filter((d) => d.facility_id !== facilityId),
      }));
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const updateLoanDrawdown = useCallback(
    (
      facilityId: string,
      month: number,
      amount: number,
      options?: {
        isManualOverride?: boolean;
        transactionDate?: string | null;
        eventType?: "DRAW" | "REPAY";
      }
    ) => {
      if (!canEditActiveScenario || month < 1 || month > 12) return;
      const finiteAmt = Number.isFinite(amount) ? amount : 0;
      const eventType = options?.eventType ?? (finiteAmt < 0 ? "REPAY" : "DRAW");
      const safeAmount = eventType === "REPAY" ? Math.abs(finiteAmt) : Math.max(0, finiteAmt);
      const isManualOverride = options?.isManualOverride ?? true;
      const storageKey = getScenarioStorageKey(activeScenario);
      setDrawdownsByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const exists = list.some((d) => d.facility_id === facilityId && d.month === month);
        const nextList = exists
          ? list.map((d) =>
              d.facility_id === facilityId && d.month === month
                ? {
                    ...d,
                    amount: safeAmount,
                    event_type: eventType,
                    transaction_date: options?.transactionDate ?? d.transaction_date ?? null,
                    is_manual_override: isManualOverride,
                  }
                : d
            )
          : [
              ...list,
              {
                facility_id: facilityId,
                month,
                amount: safeAmount,
                event_type: eventType,
                transaction_date: options?.transactionDate ?? null,
                is_manual_override: isManualOverride,
              },
            ];
        return { ...prev, [storageKey]: nextList };
      });
      appendAudit("Ubah Pencairan Pinjaman", `${facilityId} (Bulan ${month})`, null, {
        amount: safeAmount,
        event_type: eventType,
        is_manual_override: isManualOverride,
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const resetLoanFacilitiesToDefault = useCallback(() => {
    if (!canEditActiveScenario) return;
    const storageKey = getScenarioStorageKey(activeScenario);
    const isRkap = activeScenario.type === "RKAP";
    setFacilitiesByScenario((prev) => ({
      ...prev,
      [storageKey]: isRkap ? SEED_LOAN_FACILITIES_RKAP_2027 : SEED_LOAN_FACILITIES_PROG_2026,
    }));
    setDrawdownsByScenario((prev) => ({
      ...prev,
      [storageKey]: isRkap ? SEED_LOAN_DRAWDOWNS_RKAP_2027 : SEED_LOAN_DRAWDOWNS_PROG_2026,
    }));
    appendAudit("Reset Fasilitas Pinjaman", activeScenario.name, null, { reset: true });
    bumpAssumptionVersion();
  }, [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]);

  const updatePayrollBaseSalary = useCallback(
    (payrollId: string, baseSalary: number) => {
      if (!canEditActiveScenario) return;
      const storageKey = getScenarioStorageKey(activeScenario);
      setPayrollByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((pg) => {
          if (pg.id !== payrollId) return pg;
          appendAudit("Ubah Asumsi Gaji", pg.role_name, { base_salary: pg.base_salary }, { base_salary: baseSalary });
          return { ...pg, base_salary: baseSalary };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const updatePayrollField = useCallback(
    (
      payrollId: string,
      field: "base_salary" | "allowance" | "tax_rate" | "jamsostek_rate",
      value: number
    ) => {
      if (!canEditActiveScenario) return;
      const safeVal = Math.max(0, Number.isFinite(value) ? value : 0);
      const storageKey = getScenarioStorageKey(activeScenario);
      setPayrollByScenario((prev) => {
        const list = prev[storageKey] ?? [];
        const updated = list.map((pg) => {
          if (pg.id !== payrollId) return pg;
          appendAudit("Ubah Parameter Gaji", `${pg.role_name} (${field})`, { [field]: pg[field] }, { [field]: safeVal });
          return { ...pg, [field]: safeVal };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  // G09: Per-scenario AssetModule mutations (never leak across scenarios!)
  const updateAssetModuleAmount = useCallback(
    (moduleId: string, amount: number) => {
      if (!canEditActiveScenario) return;
      const safeVal = Math.max(0, Number.isFinite(amount) ? amount : 0);
      const storageKey = getScenarioStorageKey(activeScenario);
      setAssetModulesByScenario((prev) => {
        const list = prev[storageKey] ?? SEED_ASSET_MODULES_2026.map((m) => ({ ...m, scenario_id: storageKey }));
        const updated = list.map((m) => {
          if (m.id !== moduleId) return m;
          appendAudit("Ubah Modul Aset", `${activeScenario.name} — ${m.item_name}`, { amount: m.amount }, { amount: safeVal });
          return { ...m, amount: safeVal };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const updateAssetModulePercentage = useCallback(
    (moduleId: string, percentage: number) => {
      if (!canEditActiveScenario) return;
      const safePct = Math.max(0, Number.isFinite(percentage) ? percentage : 0);
      const storageKey = getScenarioStorageKey(activeScenario);
      setAssetModulesByScenario((prev) => {
        const list = prev[storageKey] ?? SEED_ASSET_MODULES_2026.map((m) => ({ ...m, scenario_id: storageKey }));
        const updated = list.map((m) => {
          if (m.id !== moduleId) return m;
          appendAudit("Ubah Persentase Jamrek", `${activeScenario.name} — ${m.item_name}`, { percentage: m.percentage }, { percentage: safePct });
          return { ...m, percentage: safePct };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const updateAssetModuleEconomicImpact = useCallback(
    (moduleId: string, economicImpact: number) => {
      if (!canEditActiveScenario) return;
      const safeVal = Math.max(0, Number.isFinite(economicImpact) ? economicImpact : 0);
      const storageKey = getScenarioStorageKey(activeScenario);
      setAssetModulesByScenario((prev) => {
        const list = prev[storageKey] ?? SEED_ASSET_MODULES_2026.map((m) => ({ ...m, scenario_id: storageKey }));
        const updated = list.map((m) => {
          if (m.id !== moduleId) return m;
          appendAudit("Ubah Dampak SHL", `${activeScenario.name} — ${m.item_name}`, { economic_impact: m.economic_impact }, { economic_impact: safeVal });
          return { ...m, economic_impact: safeVal };
        });
        return { ...prev, [storageKey]: updated };
      });
      bumpAssumptionVersion();
    },
    [canEditActiveScenario, activeScenario, getScenarioStorageKey, appendAudit, bumpAssumptionVersion]
  );

  const finalizeActiveScenario = useCallback(async () => {
    const res = await fetch("/api/scenarios/finalize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "FINALIZE",
        scenarioId: activeScenario.id,
        engineInput: activeEngineInput,
        actorRole: currentUser.role,
        actorName: currentUser.name,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, message: data.error ?? "Gagal memfinalkan skenario." };
    }
    setScenarios((prev) =>
      prev.map((s) =>
        s.id === activeScenario.id
          ? { ...s, status: "FINAL", finalized_by: currentUser.id, finalized_at: new Date().toISOString() }
          : s
      )
    );
    if (supabaseConnected) {
      void refreshSupabaseData();
    } else {
      appendAudit("Finalisasi", activeScenario.name, { status: "DRAFT" }, { status: "FINAL" });
    }
    return { ok: true, message: data.message };
  }, [activeScenario, activeEngineInput, currentUser, appendAudit, supabaseConnected, refreshSupabaseData]);

  const unlockScenario = useCallback(
    async (scenarioId: string, reason: string) => {
      const res = await fetch("/api/scenarios/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UNLOCK",
          scenarioId,
          reason,
          actorRole: currentUser.role,
          actorName: currentUser.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, message: data.error ?? "Gagal membuka kunci skenario." };
      }
      const target = scenarios.find((s) => s.id === scenarioId);
      setScenarios((prev) =>
        prev.map((s) => (s.id === scenarioId ? { ...s, status: "DRAFT" } : s))
      );
      if (supabaseConnected) {
        void refreshSupabaseData();
      } else {
        appendAudit(
          "Buka Kunci Final",
          target?.name ?? scenarioId,
          { status: "FINAL" },
          { status: "DRAFT" },
          reason
        );
      }
      return { ok: true, message: data.message };
    },
    [currentUser, scenarios, appendAudit, supabaseConnected, refreshSupabaseData]
  );

  const recordExportLog = useCallback(
    (entry: Omit<ExportLogEntry, "id" | "created_at">) => {
      if (supabaseConnected) {
        void refreshSupabaseData();
      } else {
        setExportLogs((prev) => [
          {
            ...entry,
            id: `exp-${Date.now()}`,
            created_at: new Date().toISOString(),
          },
          ...prev,
        ]);
        appendAudit("Export Excel", entry.file_name, null, { sheets: entry.sheets_included });
      }
    },
    [appendAudit, supabaseConnected, refreshSupabaseData]
  );

  const activeStorageKey = getScenarioStorageKey(activeScenario);

  const value: FinanceContextValue = {
    supabaseConnected,
    authLoading,
    profileMissing,
    profileErrorDetail,
    currentUser,
    setCurrentUserRole,
    signOut,
    refreshSupabaseData,
    profiles,
    updateUserRole,
    toggleUserActive,
    scenarios,
    activeScenarioId,
    setActiveScenarioId,
    activeScenario,
    prog2026Result,
    rkap2027Result,
    progEngineInput,
    rkapEngineInput,
    activeResult,
    activeEngineInput,
    coaAccounts,
    addOrUpdateCoa,
    activeLineItems,
    displayUnit,
    setDisplayUnit,
    updateCutoffMonth,
    toggleWithShl,
    updateFundingPolicy,
    updateOperationalVolume,
    updateLineItemCell,
    resetLineItemMonthToAuto,
    applyAnnualTargetDistribution,
    forkActiveScenario,
    scenarioVersions,
    versionsLoading,
    refreshVersions,
    publishImmutableVersion,
    finalizeVersion,
    updateLineItemMethod,
    applyImportedRealisasi,
    lockedActualThroughMonth,
    isBudgetLocked,
    toggleBudgetLock,
    updateLineItemAnnualBudget,
    applyImportedBudgets,
    createOrSyncPrognosaFromFinalRkap,
    createRkapFromClosingPrognosa,
    draftSyncStatus,
    saveActiveDraftToServer,
    whatIf,
    setWhatIf,
    commitWhatIfToRkapDraft,
    assumptions,
    loanFacilities: facilitiesByScenario[activeStorageKey] ?? SEED_LOAN_FACILITIES_PROG_2026,
    loanDrawdowns: drawdownsByScenario[activeStorageKey] ?? SEED_LOAN_DRAWDOWNS_PROG_2026,
    payrollGroups: payrollByScenario[activeStorageKey] ?? SEED_PAYROLL_GROUPS_2026,
    assetModules: assetModulesByScenario[activeStorageKey] ?? SEED_ASSET_MODULES_2026,
    updateLoanFacilityRate,
    updateLoanFacilityPrincipal,
    addLoanFacility,
    deleteLoanFacility,
    updateLoanDrawdown,
    resetLoanFacilitiesToDefault,
    updatePayrollBaseSalary,
    updatePayrollField,
    updateAssetModuleAmount,
    updateAssetModulePercentage,
    updateAssetModuleEconomicImpact,
    finalizeActiveScenario,
    unlockScenario,
    recordExportLog,
    auditLogs,
    exportLogs,
    canEditActiveScenario,
    canExport,
    isAdmin,
  };

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used inside FinanceProvider");
  return ctx;
}
