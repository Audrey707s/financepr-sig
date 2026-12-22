export type UserRole = "SPECTATOR" | "ACCOUNTING" | "ADMIN";
export type ScenarioType = "PROGNOSA" | "RKAP";
export type ScenarioStatus = "DRAFT" | "FINAL";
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

export interface FiscalScenario {
  id: string;
  name: string;
  year: number;
  type: ScenarioType;
  cutoff_month: number; // 1..12
  with_shl: boolean;
  status: ScenarioStatus;
  base_scenario_id: string | null;
  assumption_version: number;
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
  monthly: number[]; // Length 12 (index 0 = Jan .. 11 = Des), Full Rupiah
  monthly_types?: MonthlyValueType[]; // Length 12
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

export interface LoanFacility {
  id: string;
  scenario_id: string;
  facility_name: string;
  contract_no?: string | null;
  facility_type: "SHL" | "NP";
  is_existing: boolean;
  principal: number; // Full Rupiah
  annual_rate: number; // e.g. 0.0644
  day_basis: 360;
  start_date?: string | null;
  end_date?: string | null;
  monthly_extra_fees?: Record<number, number>; // 1-based month -> extra fee/charge in Full Rupiah (e.g. Bunga 2026 NP +5 jt Okt & Nov)
}

export interface LoanDrawdown {
  facility_id: string;
  month: number; // 1..12
  amount: number; // Full Rupiah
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
  annual_rate: number;
  day_basis: 360;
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
  annualOperating: number;
  annualInvesting: number;
  annualFinancing: number;
  annualSurplusDeficit: number;
  yearEndCash: number;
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
  baselineExistingShlPrincipal?: number; // Initial existing + pre-cutoff SHL principal for live debt adjustment on deletion/edit
}

export interface CalculationEngineOutput {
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
  created_by?: string | null;
  created_by_name: string;
  created_at: string;
}
