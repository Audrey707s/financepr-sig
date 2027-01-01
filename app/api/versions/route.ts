import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createVersionRequestSchema } from "@/lib/auth/engineSchemas";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  buildExportFileName,
  generateFinanceWorkbookBuffer,
} from "@/lib/export/excelGenerator";
import { validateGeneratedWorkbook } from "@/lib/export/workbookValidator";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import {
  ENGINE_VERSION,
  type CalculationEngineInput,
  type CalculationEngineOutput,
  type UserRole,
  type VersionReportSummary,
} from "@/lib/types/finance";

function buildReportSummary(result: CalculationEngineOutput): VersionReportSummary {
  const utangShlM =
    result.neraca.liabilitasLancar.find((l) => l.key === "utang_shl")?.amountMillions ?? 0;
  const totalShlDrawM = result.cf.effectiveShlDraw.reduce((s, v) => s + v, 0);
  const blockerCount = result.reconciliationIssues.filter((i) => i.severity === "BLOCKER").length;
  const warningCount = result.reconciliationIssues.filter((i) => i.severity === "WARNING").length;

  return {
    penjualanNettoM: Number(result.pl.penjualanNetto.toFixed(4)),
    hppM: Number(result.pl.hpp.toFixed(4)),
    labaKotorM: Number(result.pl.labaKotor.toFixed(4)),
    bebanUsahaM: Number(result.pl.bebanUsaha.toFixed(4)),
    bebanBungaM: Number(result.pl.bebanBunga.toFixed(4)),
    labaSetelahPajakM: Number(result.pl.labaSetelahPajak.toFixed(4)),
    ebitdaM: Number(result.pl.ebitda.toFixed(4)),
    ebitdaMarginPct: result.pl.ebitdaMarginPct,
    volumeTon: result.pl.volumeTon,
    yearEndCashM: Number(result.cf.yearEndCash.toFixed(4)),
    totalAsetM: Number(result.neraca.totalAset.toFixed(4)),
    utangShlM: Number(utangShlM.toFixed(4)),
    totalShlDrawM: Number(totalShlDrawM.toFixed(4)),
    balanceDiffRupiah: Number(result.balanceDiffRupiah.toFixed(2)),
    isBalanced: result.isBalanced,
    blockerCount,
    warningCount,
  };
}

/**
 * GET /api/versions — List immutable processed versions (filter by year, type, scenarioId)
 */
export async function GET(request: NextRequest) {
  try {
    if (!isServerSupabaseConfigured()) {
      return NextResponse.json({ versions: [], pointers: [] }, { status: 200 });
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ versions: [], pointers: [] }, { status: 200 });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sesi tidak terautentikasi.", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile || !profile.is_active || !profile.role) {
      return NextResponse.json({ error: "Akun belum disetujui Admin.", code: "FORBIDDEN" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const typeParam = searchParams.get("type");
    const scenarioIdParam = searchParams.get("scenarioId");

    let query = supabase
      .from("scenario_versions")
      .select(
        "id, entity_code, scenario_id, scenario_type, fiscal_year, cutoff_month, version_number, version_code, label, parent_version_id, status, data_coverage, input_hash, engine_version, report_summary, reconciliation_issues, artifact_file_name, artifact_storage_path, artifact_sha256, artifact_size_bytes, formula_count, created_by_name, approved_by_name, approved_at, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(100);

    if (yearParam && Number.isFinite(Number(yearParam))) {
      query = query.eq("fiscal_year", Number(yearParam));
    }
    if (typeParam === "PROGNOSA" || typeParam === "RKAP") {
      query = query.eq("scenario_type", typeParam);
    }
    if (scenarioIdParam) {
      query = query.eq("scenario_id", scenarioIdParam);
    }

    const [{ data: versions, error: vErr }, { data: pointers }] = await Promise.all([
      query,
      supabase.from("final_scenario_pointers").select("*"),
    ]);

    if (vErr) {
      console.error("GET /api/versions error:", vErr);
      return NextResponse.json({ error: "Gagal memuat riwayat versi.", code: "DB_ERROR" }, { status: 500 });
    }

    return NextResponse.json(
      { versions: versions ?? [], pointers: pointers ?? [] },
      { status: 200 }
    );
  } catch (err) {
    console.error("GET /api/versions exception:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server.", code: "SERVER_ERROR" }, { status: 500 });
  }
}

/**
 * POST /api/versions — Process & Publish an Immutable Scenario Version + Verified Live-Formula XLSX Artifact (G10 / G19)
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createVersionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Payload penyimpanan versi tidak valid.",
          code: "INVALID_PAYLOAD",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const engineInput = parsed.data.engineInput as CalculationEngineInput;
    const label = parsed.data.label;
    const parentVersionId = parsed.data.parentVersionId ?? null;
    const expectedRevision = parsed.data.expectedRevision;

    let actorId: string | null = null;
    let actorName = "Pengguna";

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json({ error: "Sesi tidak terautentikasi.", code: "UNAUTHORIZED" }, { status: 401 });
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, name, role, is_active")
          .eq("id", user.id)
          .maybeSingle();

        const role = profile?.role as UserRole | null;
        if (!profile || !profile.is_active || (role !== "ACCOUNTING" && role !== "ADMIN")) {
          return NextResponse.json(
            {
              error:
                "Hanya Accounting atau Admin yang dapat memproses dan menyimpan versi snapshot.",
              code: "FORBIDDEN",
            },
            { status: 403 }
          );
        }
        actorId = profile.id;
        actorName = profile.name;

        // G03/G10: Verify authoritative server coverage & optimistic revision if scenario exists in DB
        if (/^[0-9a-f-]{36}$/i.test(engineInput.scenario.id)) {
          const { data: dbScenario } = await supabase
            .from("fiscal_scenarios")
            .select("revision, data_coverage")
            .eq("id", engineInput.scenario.id)
            .maybeSingle();

          if (dbScenario) {
            if (
              expectedRevision !== undefined &&
              dbScenario.revision &&
              expectedRevision !== dbScenario.revision
            ) {
              return NextResponse.json(
                {
                  error: `Konflik revisi terdeteksi (revisi Anda: ${expectedRevision}, revisi server: ${dbScenario.revision}).`,
                  code: "STALE_REVISION",
                  currentRevision: dbScenario.revision,
                },
                { status: 409 }
              );
            }
            if (
              dbScenario.data_coverage === "PARTIAL_LR_ONLY" &&
              engineInput.scenario.data_coverage === "FULL"
            ) {
              return NextResponse.json(
                {
                  error:
                    "Cakupan data aktual pada server masih PARTIAL_LR_ONLY (belum ada TB & CF aktual yang disetujui).",
                  code: "COVERAGE_MISMATCH",
                },
                { status: 422 }
              );
            }
          }
        }
      }
    }

    // 1. Deterministic server calculation & input fingerprint
    const inputHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(engineInput))
      .digest("hex");
    const result = runCalculationEngine(engineInput);
    const reportSummary = buildReportSummary(result);

    const sc = engineInput.scenario;
    const prefix =
      sc.type === "PROGNOSA"
        ? `P${sc.year}-${String(sc.cutoff_month).padStart(2, "0")}`
        : `RKAP-${sc.year}`;

    let versionNumber = 1;
    let versionCode = `${prefix}-v01`;

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const { data: latestRows } = await supabase
          .from("scenario_versions")
          .select("version_number")
          .eq("entity_code", sc.entity_code ?? "SIA")
          .eq("fiscal_year", sc.year)
          .eq("scenario_type", sc.type)
          .eq("cutoff_month", sc.cutoff_month)
          .order("version_number", { ascending: false })
          .limit(1);

        const maxNum = latestRows?.[0]?.version_number ?? 0;
        versionNumber = maxNum + 1;
        versionCode = `${prefix}-v${String(versionNumber).padStart(2, "0")}`;
      }
    }

    // 2. Generate & QA-validate full 14-sheet live-formula Excel artifact BEFORE committing version
    const fileName = buildExportFileName(sc, versionCode);
    const buffer = await generateFinanceWorkbookBuffer({
      scenario: sc,
      result,
      sheets: ["ALL"],
      engineInput,
      versionCode,
      inputHash,
    });

    const qa = await validateGeneratedWorkbook(buffer, { requireMinFormulas: 100 });
    if (!qa.valid) {
      return NextResponse.json(
        {
          error: `Publikasi versi ditolak: validasi Excel formula gagal (${qa.reasons.join(" ")})`,
          code: "ARTIFACT_VALIDATION_FAILED",
          validation: qa,
        },
        { status: 422 }
      );
    }

    const storagePath = `versions/${sc.year}/${versionCode}_${qa.sha256.slice(0, 10)}.xlsx`;

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        // G19: Strict artifact upload gate — NEVER commit PROCESSED without a verified archived artifact!
        const { error: uploadErr } = await supabase.storage
          .from("exports")
          .upload(storagePath, buffer, {
            contentType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            upsert: false,
          });

        if (uploadErr) {
          if (uploadErr.message.toLowerCase().includes("already exists")) {
            // Verify existing object matches exact SHA-256 before proceeding
            const { data: existingBlob, error: verifyDlErr } = await supabase.storage
              .from("exports")
              .download(storagePath);

            if (verifyDlErr || !existingBlob) {
              return NextResponse.json(
                {
                  error:
                    "Gagal memverifikasi arsip Excel yang sudah ada di penyimpanan. Publikasi versi dibatalkan.",
                  code: "ARTIFACT_UPLOAD_FAILED",
                },
                { status: 500 }
              );
            }
            const existingBytes = Buffer.from(await existingBlob.arrayBuffer());
            const existingSha = crypto
              .createHash("sha256")
              .update(existingBytes)
              .digest("hex");
            if (existingSha !== qa.sha256) {
              return NextResponse.json(
                {
                  error:
                    "Checksum SHA-256 arsip Excel di penyimpanan tidak cocok. Publikasi versi dibatalkan demi integritas arsip.",
                  code: "ARTIFACT_UPLOAD_FAILED",
                },
                { status: 500 }
              );
            }
          } else {
            console.error("Artifact upload failed (aborting version commit):", uploadErr.message);
            return NextResponse.json(
              {
                error: `Gagal mengunggah arsip Excel ke penyimpanan (${uploadErr.message}). Versi tidak disimpan agar integritas arsip terjaga.`,
                code: "ARTIFACT_UPLOAD_FAILED",
              },
              { status: 500 }
            );
          }
        }

        const { data: inserted, error: insErr } = await supabase
          .from("scenario_versions")
          .insert({
            entity_code: sc.entity_code ?? "SIA",
            scenario_id: sc.id,
            scenario_type: sc.type,
            fiscal_year: sc.year,
            cutoff_month: sc.cutoff_month,
            version_number: versionNumber,
            version_code: versionCode,
            label,
            parent_version_id: parentVersionId,
            status: "PROCESSED",
            data_coverage: result.dataCoverage,
            input_hash: inputHash,
            engine_version: ENGINE_VERSION,
            snapshot_payload: engineInput,
            report_summary: reportSummary,
            reconciliation_issues: result.reconciliationIssues,
            artifact_file_name: fileName,
            artifact_storage_path: storagePath,
            artifact_sha256: qa.sha256,
            artifact_size_bytes: qa.sizeBytes,
            formula_count: qa.formulaCount,
            created_by: actorId,
            created_by_name: actorName,
          })
          .select(
            "id, entity_code, scenario_id, scenario_type, fiscal_year, cutoff_month, version_number, version_code, label, parent_version_id, status, data_coverage, input_hash, engine_version, report_summary, reconciliation_issues, artifact_file_name, artifact_storage_path, artifact_sha256, artifact_size_bytes, formula_count, created_by_name, approved_by_name, approved_at, created_at"
          )
          .single();

        if (insErr) {
          console.error("Insert scenario_versions error:", insErr);
          return NextResponse.json(
            { error: `Gagal menyimpan versi snapshot: ${insErr.message}`, code: "DB_ERROR" },
            { status: 500 }
          );
        }

        await supabase.from("audit_logs").insert({
          actor_id: actorId,
          actor_name: actorName,
          action: "Simpan Versi Snapshot",
          object: versionCode,
          old_value: null,
          new_value: {
            version_id: inserted.id,
            label,
            artifact_sha256: qa.sha256,
            formula_count: qa.formulaCount,
            blocker_count: reportSummary.blockerCount,
          },
        });

        return NextResponse.json({ version: inserted, validation: qa }, { status: 201 });
      }
    }

    // Local preview fallback without Supabase
    return NextResponse.json(
      {
        version: {
          id: crypto.randomUUID(),
          entity_code: sc.entity_code ?? "SIA",
          scenario_id: sc.id,
          scenario_type: sc.type,
          fiscal_year: sc.year,
          cutoff_month: sc.cutoff_month,
          version_number: versionNumber,
          version_code: versionCode,
          label,
          parent_version_id: parentVersionId,
          status: "PROCESSED",
          data_coverage: result.dataCoverage,
          input_hash: inputHash,
          engine_version: ENGINE_VERSION,
          report_summary: reportSummary,
          reconciliation_issues: result.reconciliationIssues,
          artifact_file_name: fileName,
          artifact_storage_path: storagePath,
          artifact_sha256: qa.sha256,
          artifact_size_bytes: qa.sizeBytes,
          formula_count: qa.formulaCount,
          created_by_name: actorName,
          created_at: new Date().toISOString(),
        },
        validation: qa,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/versions error:", err);
    return NextResponse.json({ error: "Gagal memproses versi baru.", code: "SERVER_ERROR" }, { status: 500 });
  }
}
