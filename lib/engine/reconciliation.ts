import type {
  CFStatement,
  CoaAccount,
  FiscalScenario,
  JournalBalanceSummary,
  LineItem,
  LoanFacility,
  NeracaStatement,
  PLStatement,
  ReconciliationIssue,
  TrialBalanceRow,
} from "@/lib/types/finance";

export interface ReconciliationCheckInput {
  scenario: FiscalScenario;
  coaAccounts: CoaAccount[];
  calculatedLineItems: LineItem[];
  loanFacilities: LoanFacility[];
  trialBalance: TrialBalanceRow[];
  unmappedAccounts: TrialBalanceRow[];
  pl: PLStatement;
  cf: CFStatement;
  neraca: NeracaStatement;
  fundingShortfallMonths: number[];
  limitBreachMonths?: number[];
  journalBalance?: JournalBalanceSummary;
}

/**
 * Evaluates all Blueprint §7 & §9 reconciliation checks without inserting artificial plugs.
 * Any BLOCKER issue prevents full scenario finalization.
 */
export function evaluateReconciliation(
  input: ReconciliationCheckInput
): ReconciliationIssue[] {
  const issues: ReconciliationIssue[] = [];
  const {
    scenario,
    coaAccounts,
    calculatedLineItems,
    loanFacilities,
    trialBalance,
    unmappedAccounts,
    cf,
    neraca,
    fundingShortfallMonths,
    limitBreachMonths = [],
    journalBalance,
  } = input;

  // 0. Per-event & monthly double-entry debit = credit check (G17)
  if (journalBalance && !journalBalance.balanced) {
    issues.push({
      code: "JOURNAL_UNBALANCED",
      severity: "BLOCKER",
      title: `Ditemukan jurnal satu sisi atau ketidakseimbangan mutasi bulanan (selisih maks Rp ${Math.round(journalBalance.maxMonthlyImbalanceRupiah).toLocaleString("id-ID")})`,
      expected: 0,
      observed: journalBalance.maxMonthlyImbalanceRupiah,
      difference: journalBalance.maxMonthlyImbalanceRupiah,
      source:
        journalBalance.imbalancedEvents.length > 0
          ? `Pos: ${journalBalance.imbalancedEvents.join(", ")}`
          : "Posting Jurnal Bulanan",
      recommendedAction:
        "Lengkapi pasangan akun GL Debet dan Kredit pada setiap pos sebelum memfinalkan skenario.",
    });
  }

  // 1. §7.1 Canonical COA Uniqueness Guard (prevents 6 duplicate GL bug Rp 3.605.811.094,33)
  const seenCoa = new Set<string>();
  const duplicateCoas: string[] = [];
  for (const acc of coaAccounts) {
    if (seenCoa.has(acc.account_code)) {
      duplicateCoas.push(acc.account_code);
    } else {
      seenCoa.add(acc.account_code);
    }
  }
  if (duplicateCoas.length > 0) {
    issues.push({
      code: "DUPLICATE_COA_DETECTED",
      severity: "BLOCKER",
      title: `Ditemukan ${duplicateCoas.length} akun GL duplikat di Master COA (${duplicateCoas.join(", ")})`,
      expected: 0,
      observed: duplicateCoas.length,
      difference: duplicateCoas.length,
      source: "Master COA / Trial Balance",
      recommendedAction:
        "Hapus definisi baris GL duplikat pada Master COA agar mutasi tidak terhitung ganda.",
    });
  }

  // 2. Balance Sheet Equation Check (A = L + E)
  if (!neraca.isBalanced) {
    issues.push({
      code: "BALANCE_SHEET_UNBALANCED",
      severity: "BLOCKER",
      title: "Neraca tidak seimbang (Aset ≠ Liabilitas + Ekuitas)",
      expected: neraca.totalAset,
      observed: neraca.totalLiabilitasDanEkuitas,
      difference: neraca.balanceDiffRupiah,
      source: "Laporan Neraca",
      recommendedAction:
        "Periksa pasangan jurnal Debet/Kredit dan saldo awal TB agar selisih Neraca menjadi Rp 0.",
    });
  }

  // 3. Trial Balance Total Debit = Credit Check
  const tbTotalClosing = trialBalance.reduce((s, r) => s + r.closing_balance, 0);
  if (Math.abs(tbTotalClosing) >= 1) {
    issues.push({
      code: "TB_UNBALANCED",
      severity: "BLOCKER",
      title: "Trial Balance tidak seimbang (Total Debet ≠ Total Kredit)",
      expected: 0,
      observed: tbTotalClosing,
      difference: tbTotalClosing,
      source: "Trial Balance",
      recommendedAction:
        "Periksa saldo awal dan setiap pasangan akun Debet/Kredit pada pos kertas kerja.",
    });
  }

  // 4. Unmapped GL Accounts Check
  if (unmappedAccounts.length > 0) {
    issues.push({
      code: "UNMAPPED_GL",
      severity: "BLOCKER",
      title: `${unmappedAccounts.length} akun GL belum di-mapping ke pos Laporan Keuangan`,
      expected: 0,
      observed: unmappedAccounts.length,
      difference: unmappedAccounts.length,
      source: `GL: ${unmappedAccounts.map((u) => u.account_code).join(", ")}`,
      recommendedAction:
        "Lengkapi mapping pos laporan (report_line) di menu Administrasi → Master COA.",
    });
  }

  // 5. D02 Partial Actual Coverage Guard (blocks full RKAP/Prognosa finalization if only P&L uploaded)
  if (scenario.data_coverage === "PARTIAL_LR_ONLY") {
    issues.push({
      code: "PARTIAL_ACTUAL_COVERAGE",
      severity: "BLOCKER",
      title: "Cakupan data aktual masih parsial (hanya Laba Rugi; TB & CF cut-off belum lengkap)",
      source: "Validasi Kelengkapan Data Aktual",
      recommendedAction:
        "Lengkapi upload TB closing dan Cash Flow aktual sesuai cut-off sebelum memfinalkan versi lengkap.",
    });
  }

  // 6. D03 Funding Shortfall / Facility Limit Breach Check
  if (fundingShortfallMonths.length > 0 || limitBreachMonths.length > 0) {
    const monthsText = Array.from(
      new Set([...fundingShortfallMonths, ...limitBreachMonths])
    )
      .sort((a, b) => a - b)
      .join(", ");
    issues.push({
      code: "FUNDING_SHORTFALL",
      severity: "BLOCKER",
      title: `Defisit kas / batas limit fasilitas pendanaan terlewati pada bulan ke-${monthsText}`,
      source: "Engine Pendanaan SHL/NP",
      recommendedAction:
        "Aktifkan Auto-SHL, sesuaikan limit fasilitas SHL, tambahkan drawdown NP/SHL manual, atau tinjau jadwal pengeluaran kas.",
    });
  }

  // 7. Cash TB vs CF Closing Bridge Check (strict blocker when strictFinalGate is enabled and undocumented; never inserts plugs!)
  const bridgeEv = scenario.bridge_evidence;
  if (Math.abs(cf.cashTbCfGapMillions) > 0.01) {
    const severity = bridgeEv?.cashBridgeDocumented
      ? "INFO"
      : bridgeEv?.strictFinalGate
        ? "BLOCKER"
        : "WARNING";
    issues.push({
      code: "CASH_TB_CF_BRIDGE",
      severity,
      title: bridgeEv?.cashBridgeDocumented
        ? "Selisih bridge Saldo Kas TB vs Kas Akhir Cash Flow telah terdokumentasi"
        : "Terdapat selisih bridge antara Saldo Kas TB dan Kas Akhir Cash Flow",
      expected: cf.tbCashClosingMillions,
      observed: cf.yearEndCash,
      difference: cf.cashTbCfGapMillions,
      source: "Rekonsiliasi Kas TB vs CF",
      recommendedAction:
        "Verifikasi saldo kas awal (termasuk deposito 11135127/kas dibatasi) dan jadwal penerimaan/pembayaran tanpa membuat jurnal plug.",
    });
  }

  // 8. Loan Principal GL 21421049 vs SHL Facilities Sum Bridge Check
  const shlTbRow = trialBalance.find((r) => r.account_code === "21421049");
  if (shlTbRow && loanFacilities.some((f) => f.facility_type === "SHL")) {
    const glShlLiability = Math.max(0, -shlTbRow.closing_balance);
    const existingFacilitySum = loanFacilities
      .filter((f) => f.facility_type === "SHL" && f.is_existing)
      .reduce((s, f) => s + f.principal, 0);
    const effectiveNewShlRp = cf.effectiveShlDraw.reduce((s, v) => s + v * 1_000_000, 0);
    const scheduleShlSum = existingFacilitySum + effectiveNewShlRp;
    const gapRp = glShlLiability - scheduleShlSum;

    if (Math.abs(gapRp) >= 1_000_000) {
      const severity = bridgeEv?.loanBridgeDocumented
        ? "INFO"
        : bridgeEv?.strictFinalGate
          ? "BLOCKER"
          : "WARNING";
      issues.push({
        code: "LOAN_PRINCIPAL_GL_BRIDGE",
        severity,
        title: bridgeEv?.loanBridgeDocumented
          ? "Selisih bridge pokok GL 21421049 vs jadwal fasilitas SHL telah terdokumentasi"
          : "Selisih saldo pokok GL 21421049 vs total jadwal fasilitas SHL",
        expected: scheduleShlSum,
        observed: glShlLiability,
        difference: gapRp,
        source: "Rekonsiliasi Pokok SHL",
        recommendedAction:
          "Rekonsiliasi opening principal per tranche (termasuk SHL VI / pihak berelasi) terhadap TB closing yang disetujui.",
      });
    }
  }

  // 9. Over-Budget Warning for RESIDUAL_BUDGET (ACTUAL_PLUS_SPLIT) items
  if (scenario.type === "PROGNOSA") {
    const cutoff = Math.max(0, Math.min(12, scenario.cutoff_month));
    if (cutoff > 0) {
      for (const item of calculatedLineItems) {
        if (item.section === "CASH_OUT" || item.projection_method !== "ACTUAL_PLUS_SPLIT") continue;
        if (item.annual_budget <= 0) continue;
        let ytd = 0;
        for (let m = 0; m < cutoff; m++) {
          ytd += item.monthly[m] ?? 0;
        }
        if (ytd > item.annual_budget + 1) {
          issues.push({
            code: "OVER_BUDGET",
            severity: "WARNING",
            title: `Realisasi YTD "${item.item_name}" melebihi anggaran tahunan`,
            expected: item.annual_budget,
            observed: ytd,
            difference: ytd - item.annual_budget,
            source: `Pos ${item.item_name} (GL ${item.debit_account ?? "-"})`,
            recommendedAction:
              "Sisa bulan di-set Rp 0 otomatis (tidak menciptakan biaya negatif). Lakukan override manual jika masih ada estimasi biaya sisa tahun.",
          });
        }
      }
    }
  }

  return issues;
}
