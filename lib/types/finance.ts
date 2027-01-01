export type UserRole = "SPECTATOR" | "ACCOUNTING" | "ADMIN";
export type ScenarioType = "PROGNOSA" | "RKAP";
export type ScenarioStatus = "DRAFT" | "FINAL";
export type DataCoverage = "FULL" | "PARTIAL_LR_ONLY";
export type DisplayUnit = "IDR" | "THOUSAND" | "MILLION";
export type StatementType = "PL" | "CF" | "NERACA";
export type CoaStatementType = "PL" | "NERACA";
export type NormalBalanceType = "DEBIT" | "CREDIT";
export type LineSectionType = "PL_ROUTINE" | "PL_NON_ROUTINE" | "CASH_OUT";
export type ProjectionMethod =
  | "ACTUAL_PLUS_SPLIT"
  | "FOLLOW_LAST_MONTH"
  | "FACTOR_MULTIPLIER"
  | "MANUAL"
  | "MODULE";
export type MonthlyValueType = "ACTUAL" | "PROJECTION" | "MANUAL";
export type AnnualDistributionMode = "EVEN" | "PROPORTIONAL" | "EVENT_MONTHS";
export type ReconciliationSeverity = "BLOCKER" | "WARNING" | "INFO";
export type VersionStatus = "PROCESSED" | "FINAL" | "SUPERSEDED";

export const ENGINE_VERSION = "2.0.0-sia-blueprint";

export const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

export const MONTH_FULL_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

export interface FundingPolicy {
  autoProposeShl: boolean;
  minCashRupiah: number; // Default: 0 (D03)
  drawIncrementRupiah: number; // Default: 500_000_000 (Rp 500 juta, D03)
}

export const DEFAULT_FUNDING_POLICY: FundingPolicy = {
  autoProposeShl: false,
  minCashRupiah: 0,
  drawIncrementRupiah: 500_000_000,
};

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole | null;
  is_active: boolean;
  email_verified_at?: string | null;
  role_assigned_at?: string | null;
  created_at?: string;
}

export interface CoaAccount {
  account_code: string; // 8-digit GL code
  account_name: string;
  statement_type: CoaStatementType;
  report_line: string | null;
  normal_balance: NormalBalanceType;
  is_active?: boolean;
}

export interface AcceptedDatasets {
  GL_MOVEMENT: boolean;
  TB_CLOSING: boolean;
  CF_MOVEMENT: boolean;
}

export interface BridgeEvidence {
  cashBridgeDocumented?: boolean;
  loanBridgeDocumented?: boolean;
  strictFinalGate?: boolean;
}

export interface JournalBalanceSummary {
  balanced: boolean;
  maxMonthlyImbalanceRupiah: number;
  eventCount: number;
  imbalancedEvents: string[];
}

export interface FiscalScenario {
  id: string;
  entity_code?: string; // Default: "SIA"
  name: string;
  year: number;
  type: ScenarioType;
  cutoff_month: number; // 0..12 (0 = belum ada realisasi aktual; 1..12 = bulan cut-off aktual)
  with_shl: boolean;
  status: ScenarioStatus;
  base_scenario_id: string | null;
  baseline_version_id?: string | null; // Lineage ke versi Prognosa/RKAP final sebelumnya
  actual_snapshot_id?: string | null; // Lineage ke snapshot aktual aktif
  assumption_version: number;
  revision?: number; // Optimistic concurrency revision
  data_coverage?: DataCoverage; // FULL vs PARTIAL_LR_ONLY
  accepted_datasets?: AcceptedDatasets;
  bridge_evidence?: BridgeEvidence;
  funding_policy?: FundingPolicy; // Auto-SHL policy
  operational_volume_ton?: number; // Sales volume driver in tons
  budget_locked?: boolean;
  budget_source_label?: string | null;
  locked_actual_through_month?: number; // 0..12: bulan 1..n sudah terkunci permanen
  created_by?: string | null;
  finalized_by?: string | null;
  finalized_at?: string | null;
  updated_at?: string;
}

export interface OpeningBalance {
  account_code: string;
  amount: number; // Full Rupiah
}

export interface MonthlyCell {
  month: number; // 1..12
  value_type: MonthlyValueType;
  amount: number; // Full Rupiah
  is_locked: boolean;
}

export interface LineItem {
  id: string;
  scenario_id: string;
  section: LineSectionType;
  category: string;
  sub_category?: string | null;
  lr_category?: string | null;
  item_name: string;
  sort_order: number;
  annual_budget: number; // Full Rupiah
  prior_year_amount: number; // Full Rupiah (e.g. RKAP 2026 or Prog 2026)
  projection_method: ProjectionMethod;
  projection_factor: number;
  rounding_digits: number; // e.g. -4 for kelipatan 10.000
  cash_lag_months: number; // 0..12
  debit_account: string | null; // 8-digit GL
  credit_account: string | null; // 8-digit GL
  cf_category?: string | null;
  module_ref?: string | null;
  linked_pl_item_id?: string | null;
  activity_id?: string | null; // Canonical stable GL-to-Activity mapping ID
  cash_timing_offsets?: number[]; // Length 12 generic cash timing adjustments in Full Rupiah
  monthly: number[]; // Length 12 (index 0 = Jan .. 11 = Des), Effective Full Rupiah
  monthly_types?: MonthlyValueType[]; // Length 12
  auto_monthly?: number[]; // Length 12: auto-computed values prior to manual override (D06)
  manual_overrides?: (number | null)[]; // Length 12: explicit override (0 is valid; null = use auto) (D06)
  override_reasons?: (string | null)[]; // Length 12: audit reason for manual overrides
}

export interface AssumptionItem {
  id: string;
  scenario_id: string;
  key: string;
  label: string;
  value: number;
  unit: string;
  version: number;
  updated_at?: string;
  updated_by_name?: string;
}

export interface LoanRateSegment {
  effective_date: string; // YYYY-MM-DD
  annual_rate: number; // decimal e.g. 0.0644
}

export interface LoanEvent {
  date: string; // YYYY-MM-DD (if omitted on LoanDrawdown, defaults to 1st of month per D04)
  type: "DRAW" | "REPAY";
  amount: number; // Full Rupiah (positive)
}

export interface LoanFacility {
  id: string;
  scenario_id: string;
  facility_name: string;
  contract_no?: string | null;
  facility_type: "SHL" | "NP";
  is_existing: boolean;
  principal: number; // Full Rupiah
  limit_amount?: number | null; // Optional facility cap in Full Rupiah (D03)
  annual_rate: number; // e.g. 0.0644
  day_basis: 360;
  start_date?: string | null;
  end_date?: string | null;
  rate_segments?: LoanRateSegment[]; // Optional date-segmented rates (D04)
  monthly_extra_fees?: Record<number, number>; // 1-based month -> explicit approved adjustment in Full Rupiah
}

export interface LoanDrawdown {
  facility_id: string;
  month: number; // 1..12
  amount: number; // Full Rupiah (positive = draw, negative = repayment)
  transaction_date?: string | null; // YYYY-MM-DD; defaults to YYYY-MM-01 (D04)
  event_type?: "DRAW" | "REPAY"; // Default "DRAW" (if negative amount, treated as repayment)
  is_manual_override?: boolean; // True if user explicitly overrode auto-SHL for this month
}

export interface PayrollGroup {
  id: string;
  scenario_id: string;
  group_name: "PENGURUS" | "KARYAWAN" | "MARKETING" | "KEAMANAN";
  role_name: string;
  base_salary: number; // Full Rupiah
  allowance: number; // Full Rupiah
  ptkp: number; // Full Rupiah
  tax_rate: number; // e.g. 0.05 or 0.15
  months_per_year: 12 | 13;
  thr_multiplier: number;
  jamsostek_rate: number; // e.g. 0.06
}

export interface AssetModule {
  id: string;
  scenario_id: string;
  module_type:
    | "AMORTISASI_SERTIFIKAT"
    | "PENYUSUTAN_IUP"
    | "QUARRY_INFRA"
    | "JAMREK"
    | "CAPEX"
    | "DAMPAK_SHL";
  commodity?: string | null;
  item_name: string;
  amount: number; // Full Rupiah
  economic_impact: number; // Full Rupiah
  useful_life_months: number;
  percentage: number;
  schedule?: Record<string, number>;
}

export interface WhatIfAdjustments {
  globalPct?: number; // e.g. 0.03 for +3%
  categoryPct?: Record<string, number>; // e.g. { "Gaji": 0.03, "Keamanan": 0.03, "PNBP": 0.05 }
  itemPct?: Record<string, number>; // line_item_id -> pct
}

export interface ReconciliationIssue {
  code: string;
  severity: ReconciliationSeverity;
  title: string;
  expected?: number | null;
  observed?: number | null;
  difference?: number | null;
  source: string;
  recommendedAction: string;
}

export interface SupportModulesResult {
  payroll: {
    pengurusMonthlySalary: number;
    pengurusMonthlyTaxAllowance: number;
    pengurusThr: number;
    karyawanMonthlySalary: number;
    karyawanMonthlyTaxAllowance: number;
    karyawanMonthlyJamsostek: number;
    karyawanThr: number;
    marketingMonthlySalary: number;
    marketingMonthlyTaxAllowance: number;
    marketingMonthlyJamsostek: number;
    marketingThr: number;
    keamananMonthly: number;
    rows: Array<{
      role_name: string;
      group_name: string;
      monthlyIncome: number;
      annualIncome: number;
      ptkp: number;
      pkp: number;
      monthlyPph: number;
      monthlyTaxAllowance: number;
      monthlyJamsostek: number;
      thr: number;
    }>;
  };
  amortisasi: {
    sertifikatMonthly: number;
    iupMonthly: number;
    totalMonthly: number;
    annualTotal: number;
  };
  quarryInfra: {
    totalCapex: number;
    monthlyDepreciation: number;
    annualDepreciation: number;
  };
  jamrek: {
    limestoneAnnual: number;
    siltstoneAnnual: number;
    totalAnnual: number;
  };
  capex: {
    totalAnnual: number;
  };
  dampakShl: {
    totalEconomicImpact: number;
    monthlyImpairmentRegular: number;
    decemberImpairmentImpact: number;
  };
}

export interface InterestFacilitySchedule {
  facility_id: string;
  facility_name: string;
  facility_type: "SHL" | "NP";
  principal: number;
  limit_amount?: number | null;
  annual_rate: number;
  day_basis: 360;
  monthlyBalanceRupiah: number[]; // length 12 ending principal per month
  monthlyInterestRupiah: number[]; // length 12
  monthlyInterestMillions: number[]; // length 12
  totalInterestRupiah: number;
  totalInterestMillions: number;
}

export interface IterativeInterestResult {
  facilities: InterestFacilitySchedule[];
  monthlyTotalRupiah: number[]; // length 12
  monthlyTotalMillions: number[]; // length 12
  totalInterestRupiah: number;
  totalInterestMillions: number;
  iterationsUsed: number;
  lastDiffRupiah: number;
  converged: boolean;
}

export interface TrialBalanceRow {
  account_code: string;
  account_name: string;
  statement_type: CoaStatementType;
  report_line: string | null;
  opening_balance: number; // Full Rupiah
  monthly_mutations: number[]; // length 12, Full Rupiah
  closing_balance: number; // Full Rupiah
  is_unmapped: boolean;
  source_items: Array<{ item_id: string; item_name: string; side: "DEBIT" | "CREDIT"; total: number }>;
}

export interface DetilLRRow {
  category: string;
  monthly: number[]; // length 12, Full Rupiah
  total: number; // Full Rupiah
}

export interface StatementLine {
  key: string;
  label: string;
  isSubtotal?: boolean;
  isTotal?: boolean;
  indent?: number;
  amountMillions: number; // Current scenario in Jutaan Rupiah
  comparisonMillions?: number; // Prior / RKAP comparison in Jutaan Rupiah
  realPriorMillions?: number; // Realisasi prior year in Jutaan Rupiah
  monthlyMillions?: number[]; // length 12, Jutaan Rupiah
  glAccounts?: string[];
  sourceItemIds?: string[];
}

export interface PLStatement {
  lines: StatementLine[];
  volumeTon: number;
  weightedAspRupiah: number | null; // null = N/A when volume = 0 (§5.2)
  grossMarginPct: number | null; // null = N/A when revenue = 0 (§7.5)
  ebitdaMarginPct: number | null; // null = N/A when revenue = 0 (§7.5)
  penjualanNetto: number;
  hpp: number;
  labaKotor: number;
  bebanUsaha: number;
  labaUsahaSebelumBunga: number;
  bebanBunga: number;
  labaUsahaSetelahBunga: number;
  pendapatanBebanLain: number;
  pendapatanBunga: number;
  selisihKurs: number;
  labaSebelumPajak: number;
  pphBadan: number;
  labaSetelahPajak: number;
  penyusutan: number;
  ebitda: number;
}

export interface CFStatement {
  operatingReceipt: StatementLine[];
  operatingDisbursement: StatementLine[];
  totalOperating: number[]; // length 12, Jutaan Rupiah
  investingLines: StatementLine[];
  totalInvesting: number[]; // length 12, Jutaan Rupiah
  financingLines: StatementLine[];
  totalFinancing: number[]; // length 12, Jutaan Rupiah
  surplusDeficit: number[]; // length 12, Jutaan Rupiah
  beginningBalance: number[]; // length 12, Jutaan Rupiah
  endingBalance: number[]; // length 12, Jutaan Rupiah
  cashBeforeNewShl: number[]; // length 12, Jutaan Rupiah (D03)
  autoProposedShl: number[]; // length 12, Jutaan Rupiah (D03)
  effectiveShlDraw: number[]; // length 12, Jutaan Rupiah (D03)
  annualOperating: number;
  annualInvesting: number;
  annualFinancing: number;
  annualSurplusDeficit: number;
  yearEndCash: number;
  tbCashClosingMillions: number;
  cashTbCfGapMillions: number;
}

export interface NeracaStatement {
  asetLancar: StatementLine[];
  totalAsetLancar: number;
  asetTetap: StatementLine[];
  totalAsetTetap: number;
  asetLainLain: StatementLine[];
  totalAsetLainLain: number;
  totalAset: number;
  liabilitasLancar: StatementLine[];
  totalLiabilitasLancar: number;
  liabilitasJangkaPanjang: StatementLine[];
  totalLiabilitasJangkaPanjang: number;
  ekuitas: StatementLine[];
  totalEkuitas: number;
  totalLiabilitasDanEkuitas: number;
  balanceDiffMillions: number;
  balanceDiffRupiah: number;
  isBalanced: boolean;
}

export interface CalculationEngineInput {
  scenario: FiscalScenario;
  coaAccounts: CoaAccount[];
  openingBalances: OpeningBalance[];
  lineItems: LineItem[];
  loanFacilities: LoanFacility[];
  loanDrawdowns: LoanDrawdown[];
  payrollGroups: PayrollGroup[];
  assetModules: AssetModule[];
  beginningCashRupiah: number;
  whatIf?: WhatIfAdjustments;
  baselineExistingShlPrincipal?: number;
}

export interface CalculationEngineOutput {
  engineVersion: string;
  dataCoverage: DataCoverage;
  supportModules: SupportModulesResult;
  calculatedLineItems: LineItem[];
  interest: IterativeInterestResult;
  trialBalance: TrialBalanceRow[];
  unmappedAccounts: TrialBalanceRow[];
  detilLR: DetilLRRow[];
  pl: PLStatement;
  cf: CFStatement;
  neraca: NeracaStatement;
  balanceDiffRupiah: number;
  balanceDiffMillions: number;
  isBalanced: boolean;
  fundingShortfallMonths: number[];
  limitBreachMonths?: number[];
  journalBalance?: JournalBalanceSummary;
  reconciliationIssues: ReconciliationIssue[];
  hasBlockers: boolean;
}

export interface VersionReportSummary {
  penjualanNettoM: number;
  hppM: number;
  labaKotorM: number;
  bebanUsahaM: number;
  bebanBungaM: number;
  labaSetelahPajakM: number;
  ebitdaM: number;
  ebitdaMarginPct: number | null;
  volumeTon: number;
  yearEndCashM: number;
  totalAsetM: number;
  utangShlM: number;
  totalShlDrawM: number;
  balanceDiffRupiah: number;
  isBalanced: boolean;
  blockerCount: number;
  warningCount: number;
}

export interface ScenarioVersionRecord {
  id: string;
  entity_code: string;
  scenario_id: string;
  scenario_type: ScenarioType;
  fiscal_year: number;
  cutoff_month: number;
  version_number: number;
  version_code: string;
  label: string;
  parent_version_id?: string | null;
  status: VersionStatus;
  data_coverage: DataCoverage;
  input_hash: string;
  engine_version: string;
  report_summary: VersionReportSummary;
  reconciliation_issues: ReconciliationIssue[];
  artifact_file_name?: string | null;
  artifact_storage_path?: string | null;
  artifact_sha256?: string | null;
  artifact_size_bytes?: number | null;
  formula_count: number;
  created_by_name: string;
  approved_by_name?: string | null;
  approved_at?: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id?: string | null;
  actor_name: string;
  action: string;
  object: string;
  old_value: unknown;
  new_value: unknown;
  reason?: string | null;
  created_at: string;
}

export interface ExportLogEntry {
  id: string;
  scenario_id: string;
  export_type: ScenarioType;
  file_name: string;
  storage_path?: string | null;
  sheets_included: string[];
  sha256?: string | null;
  formula_count?: number;
  created_by?: string | null;
  created_by_name: string;
  created_at: string;
}
