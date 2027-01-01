import { z } from "zod";

const finiteNumber = z
  .number()
  .finite("Nilai numerik tidak valid (NaN/Infinity).");

const gl8Schema = z
  .string()
  .regex(/^[0-9]{8}$/, "Kode akun GL wajib tepat 8 digit angka.");

const nullableGl8Schema = gl8Schema.nullable().optional();

const monthly12Schema = z
  .array(finiteNumber)
  .length(12, "Array bulanan wajib berisi tepat 12 bulan.");

const manualOverrides12Schema = z
  .array(finiteNumber.nullable())
  .length(12, "Array manual_overrides wajib berisi 12 elemen.")
  .optional();

export const fundingPolicySchema = z.object({
  autoProposeShl: z.boolean(),
  minCashRupiah: finiteNumber.min(0, "Minimum kas tidak boleh negatif."),
  drawIncrementRupiah: finiteNumber.positive("Kelipatan penarikan SHL harus > 0."),
});

export const acceptedDatasetsSchema = z.object({
  GL_MOVEMENT: z.boolean(),
  TB_CLOSING: z.boolean(),
  CF_MOVEMENT: z.boolean(),
});

export const bridgeEvidenceSchema = z.object({
  cashBridgeDocumented: z.boolean().optional(),
  loanBridgeDocumented: z.boolean().optional(),
  strictFinalGate: z.boolean().optional(),
});

export const fiscalScenarioSchema = z.object({
  id: z.string().min(1).max(120),
  entity_code: z.string().min(1).max(32).optional(),
  name: z.string().trim().min(1).max(160),
  year: z.number().int().min(2020).max(2099),
  type: z.enum(["PROGNOSA", "RKAP"]),
  cutoff_month: z.number().int().min(0).max(12),
  with_shl: z.boolean(),
  status: z.enum(["DRAFT", "FINAL"]),
  base_scenario_id: z.string().nullable(),
  baseline_version_id: z.string().nullable().optional(),
  actual_snapshot_id: z.string().nullable().optional(),
  assumption_version: z.number().int().min(1),
  revision: z.number().int().min(1).optional(),
  data_coverage: z.enum(["FULL", "PARTIAL_LR_ONLY"]).optional(),
  accepted_datasets: acceptedDatasetsSchema.optional(),
  bridge_evidence: bridgeEvidenceSchema.optional(),
  funding_policy: fundingPolicySchema.optional(),
  operational_volume_ton: finiteNumber.min(0).optional(),
  budget_locked: z.boolean().optional(),
  budget_source_label: z.string().nullable().optional(),
  locked_actual_through_month: z.number().int().min(0).max(12).optional(),
  created_by: z.string().nullable().optional(),
  finalized_by: z.string().nullable().optional(),
  finalized_at: z.string().nullable().optional(),
  updated_at: z.string().optional(),
});

export const coaAccountSchema = z.object({
  account_code: gl8Schema,
  account_name: z.string().trim().min(1).max(200),
  statement_type: z.enum(["PL", "NERACA"]),
  report_line: z.string().nullable(),
  normal_balance: z.enum(["DEBIT", "CREDIT"]),
  is_active: z.boolean().optional(),
});

export const openingBalanceSchema = z.object({
  account_code: gl8Schema,
  amount: finiteNumber,
});

export const lineItemSchema = z.object({
  id: z.string().min(1).max(120),
  scenario_id: z.string().min(1).max(120),
  section: z.enum(["PL_ROUTINE", "PL_NON_ROUTINE", "CASH_OUT"]),
  category: z.string().max(160),
  sub_category: z.string().max(160).nullable().optional(),
  lr_category: z.string().max(160).nullable().optional(),
  item_name: z.string().min(1).max(240),
  sort_order: z.number().int(),
  annual_budget: finiteNumber,
  prior_year_amount: finiteNumber,
  projection_method: z.enum([
    "ACTUAL_PLUS_SPLIT",
    "FOLLOW_LAST_MONTH",
    "FACTOR_MULTIPLIER",
    "MANUAL",
    "MODULE",
  ]),
  projection_factor: finiteNumber,
  rounding_digits: z.number().int().min(-9).max(4),
  cash_lag_months: z.number().int().min(0).max(12),
  debit_account: nullableGl8Schema,
  credit_account: nullableGl8Schema,
  cf_category: z.string().max(120).nullable().optional(),
  module_ref: z.string().max(120).nullable().optional(),
  linked_pl_item_id: z.string().max(120).nullable().optional(),
  activity_id: z.string().max(120).nullable().optional(),
  cash_timing_offsets: z.array(finiteNumber).length(12).optional(),
  monthly: monthly12Schema,
  monthly_types: z.array(z.enum(["ACTUAL", "PROJECTION", "MANUAL"])).length(12).optional(),
  auto_monthly: monthly12Schema.optional(),
  manual_overrides: manualOverrides12Schema,
  override_reasons: z.array(z.string().max(300).nullable()).length(12).optional(),
});

export const loanFacilitySchema = z.object({
  id: z.string().min(1).max(120),
  scenario_id: z.string().min(1).max(120),
  facility_name: z.string().trim().min(1).max(160),
  contract_no: z.string().max(120).nullable().optional(),
  facility_type: z.enum(["SHL", "NP"]),
  is_existing: z.boolean(),
  principal: finiteNumber.min(0, "Pokok fasilitas tidak boleh negatif."),
  limit_amount: finiteNumber.min(0).nullable().optional(),
  annual_rate: finiteNumber.min(0, "Bunga tahunan >= 0").max(1, "Bunga tahunan dalam desimal (<= 1.0)."),
  day_basis: z.literal(360),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  rate_segments: z
    .array(
      z.object({
        effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        annual_rate: finiteNumber.min(0).max(1),
      })
    )
    .optional(),
  monthly_extra_fees: z.record(z.string(), finiteNumber).optional(),
});

export const loanDrawdownSchema = z.object({
  facility_id: z.string().min(1).max(120),
  month: z.number().int().min(1).max(12),
  amount: finiteNumber,
  transaction_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format transaction_date wajib YYYY-MM-DD.")
    .nullable()
    .optional(),
  event_type: z.enum(["DRAW", "REPAY"]).optional(),
  is_manual_override: z.boolean().optional(),
});

export const payrollGroupSchema = z.object({
  id: z.string().min(1).max(120),
  scenario_id: z.string().min(1).max(120),
  group_name: z.enum(["PENGURUS", "KARYAWAN", "MARKETING", "KEAMANAN"]),
  role_name: z.string().trim().min(1).max(160),
  base_salary: finiteNumber.min(0),
  allowance: finiteNumber.min(0),
  ptkp: finiteNumber.min(0),
  tax_rate: finiteNumber.min(0).max(1),
  months_per_year: z.union([z.literal(12), z.literal(13)]),
  thr_multiplier: finiteNumber.min(0),
  jamsostek_rate: finiteNumber.min(0).max(1),
});

export const assetModuleSchema = z.object({
  id: z.string().min(1).max(120),
  scenario_id: z.string().min(1).max(120),
  module_type: z.enum([
    "AMORTISASI_SERTIFIKAT",
    "PENYUSUTAN_IUP",
    "QUARRY_INFRA",
    "JAMREK",
    "CAPEX",
    "DAMPAK_SHL",
  ]),
  commodity: z.string().max(120).nullable().optional(),
  item_name: z.string().trim().min(1).max(200),
  amount: finiteNumber.min(0),
  economic_impact: finiteNumber.min(0),
  useful_life_months: z.number().int().min(0),
  percentage: finiteNumber.min(0).max(100),
  schedule: z.record(z.string(), finiteNumber).optional(),
});

export const whatIfAdjustmentsSchema = z
  .object({
    globalPct: finiteNumber.min(-1).max(10).optional(),
    categoryPct: z.record(z.string(), finiteNumber.min(-1).max(10)).optional(),
    itemPct: z.record(z.string(), finiteNumber.min(-1).max(10)).optional(),
  })
  .optional();

export const calculationEngineInputSchema = z.object({
  scenario: fiscalScenarioSchema,
  coaAccounts: z.array(coaAccountSchema).min(1, "Master COA tidak boleh kosong."),
  openingBalances: z.array(openingBalanceSchema),
  lineItems: z.array(lineItemSchema).min(1, "Daftar pos kertas kerja tidak boleh kosong."),
  loanFacilities: z.array(loanFacilitySchema),
  loanDrawdowns: z.array(loanDrawdownSchema),
  payrollGroups: z.array(payrollGroupSchema),
  assetModules: z.array(assetModuleSchema),
  beginningCashRupiah: finiteNumber,
  whatIf: whatIfAdjustmentsSchema,
  baselineExistingShlPrincipal: finiteNumber.min(0).optional(),
});

export const createVersionRequestSchema = z.object({
  engineInput: calculationEngineInputSchema,
  label: z.string().trim().min(2, "Label versi minimal 2 karakter.").max(120),
  parentVersionId: z.string().uuid().nullable().optional(),
  expectedRevision: z.number().int().min(1).optional(),
});

export const draftSaveRequestSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  draftPayload: z.object({
    scenario: fiscalScenarioSchema,
    openingBalances: z.array(openingBalanceSchema),
    lineItems: z.array(lineItemSchema),
    loanFacilities: z.array(loanFacilitySchema),
    loanDrawdowns: z.array(loanDrawdownSchema),
    payrollGroups: z.array(payrollGroupSchema),
    assetModules: z.array(assetModuleSchema),
    beginningCashRupiah: finiteNumber,
    whatIf: whatIfAdjustmentsSchema,
  }),
});

export const finalizeScenarioActionSchema = z.object({
  action: z.enum(["FINALIZE", "UNLOCK"]),
  scenarioId: z.string().min(1).max(120),
  reason: z.string().trim().max(500).optional(),
  engineInput: calculationEngineInputSchema.optional(),
  actorRole: z.enum(["SPECTATOR", "ACCOUNTING", "ADMIN"]).optional(),
  actorName: z.string().max(120).optional(),
});
