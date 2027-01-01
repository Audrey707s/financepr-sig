export const MAPPING_REGISTRY_VERSION = "2026.1";

export interface CanonicalMappingRule {
  activity_id: string;
  account_code: string;
  activity_label: string;
  cost_group?: string;
  matchers: string[]; // case-insensitive substrings on item_name / cost_group
  line_item_suffix: string;
  lr_category: string;
  split_group?: string;
  split_pct?: number; // 0..100; if split_group is set, sum per split_group must equal 100
}

export interface MappingValidationIssue {
  code: "DUPLICATE_ACTIVITY_ID" | "INVALID_SPLIT_TOTAL" | "AMBIGUOUS_RULE";
  message: string;
  account_code?: string;
  activity_ids?: string[];
}

export interface MappingResolutionResult {
  matched: boolean;
  reason?: "UNMAPPED" | "AMBIGUOUS";
  rule?: CanonicalMappingRule;
  candidates: CanonicalMappingRule[];
}

/**
 * Canonical versioned SIA GL-to-Activity mapping registry.
 * Explicitly disambiguates shared GL 63130011 across THR Pengurus, THR Karyawan, and THR Marketing.
 */
export const CANONICAL_SIA_MAPPING_RULES: CanonicalMappingRule[] = [
  { activity_id: "PENJUALAN_DOMESTIK", account_code: "41210001", activity_label: "Penjualan Domestik", cost_group: "REV", matchers: ["penjualan", "domestik"], line_item_suffix: "p-pl-1", lr_category: "Domestik" },
  { activity_id: "HPP_BAHAN", account_code: "51110001", activity_label: "HPP / Jasa Tambang", cost_group: "COGS", matchers: ["hpp", "tambang", "bahan"], line_item_suffix: "p-pl-2", lr_category: "Beban Pokok HPP" },
  { activity_id: "GAJI_KARYAWAN", account_code: "63110001", activity_label: "Gaji Karyawan", cost_group: "GA", matchers: ["gaji", "karyawan"], line_item_suffix: "p-pl-3", lr_category: "Tenaga Kerja" },
  { activity_id: "TUNJ_PAJAK_KARYAWAN", account_code: "63110017", activity_label: "Tunjangan Pajak Karyawan", cost_group: "GA", matchers: ["tunjangan pajak", "pajak karyawan"], line_item_suffix: "p-pl-4", lr_category: "Tenaga Kerja" },
  { activity_id: "JAMSOSTEK_KARYAWAN", account_code: "63120001", activity_label: "Jamsostek / BPJS Karyawan", cost_group: "GA", matchers: ["jamsostek", "bpjs"], line_item_suffix: "p-pl-5", lr_category: "Tenaga Kerja" },
  // GL 63130011 intentionally split by stable activity_id + disambiguating matchers
  { activity_id: "THR_KARYAWAN", account_code: "63130011", activity_label: "THR Karyawan", cost_group: "GA", matchers: ["thr karyawan", "karyawan"], line_item_suffix: "p-pl-6", lr_category: "Tenaga Kerja" },
  { activity_id: "THR_PENGURUS", account_code: "63130011", activity_label: "THR Pengurus", cost_group: "GA", matchers: ["thr pengurus", "pengurus", "direksi", "komisaris"], line_item_suffix: "p-pl-9", lr_category: "Tenaga Kerja" },
  { activity_id: "THR_MARKETING", account_code: "63130011", activity_label: "THR Marketing", cost_group: "MKT", matchers: ["thr marketing", "marketing", "pemasaran"], line_item_suffix: "p-pl-35", lr_category: "Tenaga Kerja Pasar" },
  { activity_id: "HONOR_PENGURUS", account_code: "63110002", activity_label: "Honorarium Pengurus", cost_group: "GA", matchers: ["honor", "pengurus"], line_item_suffix: "p-pl-7", lr_category: "Tenaga Kerja" },
  { activity_id: "TUNJ_PAJAK_PENGURUS", account_code: "63110018", activity_label: "Tunjangan Pajak Pengurus", cost_group: "GA", matchers: ["pajak pengurus", "tunjangan pajak pengurus"], line_item_suffix: "p-pl-8", lr_category: "Tenaga Kerja" },
  { activity_id: "BIAYA_LISTRIK", account_code: "62210001", activity_label: "Biaya Listrik", cost_group: "GA", matchers: ["listrik"], line_item_suffix: "p-pl-11", lr_category: "Energi Listrik" },
  { activity_id: "BIAYA_INTERNET", account_code: "67510001", activity_label: "Biaya Internet", cost_group: "GA", matchers: ["internet", "telekomunikasi"], line_item_suffix: "p-pl-12", lr_category: "Urusan Umum dan Administrasi Kantor" },
  { activity_id: "PEMAKAIAN_OLI", account_code: "65410001", activity_label: "Pemakaian Oli & Pemeliharaan", cost_group: "GA", matchers: ["oli", "pemeliharaan"], line_item_suffix: "p-pl-13", lr_category: "Pemeliharaan" },
  { activity_id: "JASA_AUDIT", account_code: "64230009", activity_label: "Jasa Audit Umum Lainnya", cost_group: "GA", matchers: ["audit"], line_item_suffix: "p-pl-14", lr_category: "Urusan Umum dan Administrasi Kantor" },
  { activity_id: "SEWA_KANTOR", account_code: "67710002", activity_label: "Sewa Kantor", cost_group: "GA", matchers: ["sewa kantor", "sewa"], line_item_suffix: "p-pl-19", lr_category: "Urusan Umum dan Administrasi Kantor" },
  { activity_id: "ADM_BANK", account_code: "67810001", activity_label: "Administrasi Bank", cost_group: "GA", matchers: ["bank", "adm bank"], line_item_suffix: "p-pl-20", lr_category: "Urusan Umum dan Administrasi Kantor" },
  { activity_id: "PBB_LAHAN", account_code: "68110001", activity_label: "PBB", cost_group: "GA", matchers: ["pbb"], line_item_suffix: "p-pl-26", lr_category: "Pajak & Asuransi" },
  { activity_id: "PNBP_SILTSTONE", account_code: "68110002", activity_label: "PNBP Siltstone", cost_group: "GA", matchers: ["siltstone"], line_item_suffix: "p-pl-27", lr_category: "Pajak & Asuransi" },
  { activity_id: "PNBP_LIMESTONE", account_code: "68110003", activity_label: "PNBP Limestone", cost_group: "GA", matchers: ["limestone"], line_item_suffix: "p-pl-28", lr_category: "Pajak & Asuransi" },
  { activity_id: "AMORTISASI_SERTIFIKAT_IUP", account_code: "66210001", activity_label: "Amortisasi Sertifikat & IUP", cost_group: "DA", matchers: ["amortisasi", "penyusutan"], line_item_suffix: "p-pl-29", lr_category: "Deplesi, Penyusutan & Amortisasi" },
  { activity_id: "BEBAN_BUNGA_SHL", account_code: "71110001", activity_label: "Beban Bunga SHL / NP", cost_group: "FIN", matchers: ["bunga shl", "beban bunga"], line_item_suffix: "p-nr-1", lr_category: "Beban Bunga" },
  { activity_id: "PENDAPATAN_BUNGA", account_code: "72110001", activity_label: "Pendapatan Bunga Jasa Giro", cost_group: "FIN", matchers: ["pendapatan bunga", "giro"], line_item_suffix: "p-nr-2", lr_category: "Pendapatan Bunga" },
  { activity_id: "IMPAIRMENT_ASET", account_code: "73110001", activity_label: "Beban Impairment / Dampak SHL", cost_group: "OTH", matchers: ["impairment", "dampak shl"], line_item_suffix: "p-nr-4", lr_category: "Pendapatan Lain-Lain" },
];

export function validateMappingRegistry(
  rules: CanonicalMappingRule[] = CANONICAL_SIA_MAPPING_RULES
): { valid: boolean; issues: MappingValidationIssue[] } {
  const issues: MappingValidationIssue[] = [];
  const seenIds = new Set<string>();
  const splitTotals = new Map<string, { sum: number; ids: string[]; gl: string }>();
  const byGl = new Map<string, CanonicalMappingRule[]>();

  for (const r of rules) {
    if (seenIds.has(r.activity_id)) {
      issues.push({
        code: "DUPLICATE_ACTIVITY_ID",
        message: `Activity ID duplikat "${r.activity_id}".`,
        account_code: r.account_code,
        activity_ids: [r.activity_id],
      });
    } else {
      seenIds.add(r.activity_id);
    }

    const list = byGl.get(r.account_code) ?? [];
    list.push(r);
    byGl.set(r.account_code, list);

    if (r.split_group) {
      const grp = splitTotals.get(r.split_group) ?? {
        sum: 0,
        ids: [],
        gl: r.account_code,
      };
      grp.sum += r.split_pct ?? 0;
      grp.ids.push(r.activity_id);
      splitTotals.set(r.split_group, grp);
    }
  }

  for (const [groupName, grp] of splitTotals.entries()) {
    if (Math.abs(grp.sum - 100) > 0.0001) {
      issues.push({
        code: "INVALID_SPLIT_TOTAL",
        message: `Grup split "${groupName}" pada GL ${grp.gl} memiliki total ${grp.sum}% (wajib tepat 100%).`,
        account_code: grp.gl,
        activity_ids: grp.ids,
      });
    }
  }

  for (const [gl, list] of byGl.entries()) {
    if (list.length > 1) {
      const missingMatchers = list.filter((r) => !r.matchers || r.matchers.length === 0);
      if (missingMatchers.length > 0) {
        issues.push({
          code: "AMBIGUOUS_RULE",
          message: `GL ${gl} memiliki beberapa aktivitas namun aturan tanpa disambiguator matcher.`,
          account_code: gl,
          activity_ids: missingMatchers.map((m) => m.activity_id),
        });
      }
    }
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Resolves a single imported GL row into a unique canonical activity rule.
 * Rejects ambiguous matches so shared GLs (such as 63130011) never collide silently.
 */
export function resolveCanonicalActivity(
  row: { account_code: string; item_name: string; cost_group?: string },
  rules: CanonicalMappingRule[] = CANONICAL_SIA_MAPPING_RULES
): MappingResolutionResult {
  const sameGl = rules.filter((r) => r.account_code === row.account_code);
  if (sameGl.length === 0) {
    return { matched: false, reason: "UNMAPPED", candidates: [] };
  }
  if (sameGl.length === 1) {
    return { matched: true, rule: sameGl[0], candidates: sameGl };
  }

  const hay = `${row.item_name} ${row.cost_group ?? ""}`.toLowerCase();
  const scored = sameGl
    .map((rule) => {
      const score = rule.matchers.reduce((acc, m) => {
        const needle = m.toLowerCase();
        if (!needle) return acc;
        if (hay.includes(needle)) {
          return acc + needle.length;
        }
        return acc;
      }, 0);
      const groupBonus =
        rule.cost_group &&
        row.cost_group &&
        rule.cost_group.toLowerCase() === row.cost_group.trim().toLowerCase()
          ? 2
          : 0;
      return { rule, score: score + groupBonus };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { matched: false, reason: "AMBIGUOUS", candidates: sameGl };
  }

  if (scored.length > 1 && scored[0].score === scored[1].score) {
    return {
      matched: false,
      reason: "AMBIGUOUS",
      candidates: scored.map((s) => s.rule),
    };
  }

  return { matched: true, rule: scored[0].rule, candidates: sameGl };
}
