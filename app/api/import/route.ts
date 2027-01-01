import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  MAX_IMPORT_FILE_BYTES,
  parseRealisasiCsv,
  parseRealisasiXlsx,
  parseStrictDatasetType,
  parseStrictInputMode,
  parseStrictUnit,
  type ImportDatasetType,
} from "@/lib/engine/importParser";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { AcceptedDatasets, DataCoverage, UserRole } from "@/lib/types/finance";

function sanitizeStorageFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export async function POST(request: NextRequest) {
  try {
    let actorId: string | null = null;
    let actorName = "Pengguna";

    // Server-side RBAC enforcement: only ACCOUNTING & ADMIN can import actuals
    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json(
            {
              valid: false,
              code: "UNAUTHORIZED",
              rows: [],
              errors: [{ rowNumber: 0, field: "auth", message: "Sesi login tidak ditemukan." }],
            },
            { status: 401 }
          );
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
              valid: false,
              code: "FORBIDDEN",
              rows: [],
              errors: [
                {
                  rowNumber: 0,
                  field: "auth",
                  message: "Hanya Accounting atau Admin yang dapat mengimpor realisasi.",
                },
              ],
            },
            { status: 403 }
          );
        }
        actorId = profile.id;
        actorName = profile.name;
      }
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const rawDatasetType = formData.get("datasetType")
      ? String(formData.get("datasetType"))
      : null;
    const rawMode = formData.get("inputMode") ? String(formData.get("inputMode")) : null;
    const rawUnit = formData.get("unit") ? String(formData.get("unit")) : null;
    const rawCutoff = formData.get("cutoffMonth") ? String(formData.get("cutoffMonth")).trim() : null;
    const autoAcceptRaw = formData.get("autoAccept")
      ? String(formData.get("autoAccept")).toLowerCase()
      : "false";
    const autoAccept = autoAcceptRaw === "true" || autoAcceptRaw === "1";
    const scenarioId = formData.get("scenarioId") ? String(formData.get("scenarioId")) : null;
    const fiscalYear = Number(formData.get("fiscalYear") ?? new Date().getFullYear());

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        {
          valid: false,
          code: "SOURCE_MISSING",
          rows: [],
          errors: [{ rowNumber: 0, field: "file", message: "File tidak ditemukan." }],
        },
        { status: 400 }
      );
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json(
        {
          valid: false,
          code: "FILE_TOO_LARGE",
          rows: [],
          errors: [
            { rowNumber: 0, field: "file", message: "Ukuran file melebihi batas maksimum 15 MB." },
          ],
        },
        { status: 413 }
      );
    }

    // G04: Strictly validate datasetType, inputMode, unit, and optional cutoffMonth (never silently coerce unknown values!)
    const datasetType = parseStrictDatasetType(rawDatasetType);
    if (!datasetType) {
      return NextResponse.json(
        {
          valid: false,
          code: "INVALID_DATASET_TYPE",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "datasetType",
              message: `datasetType "${rawDatasetType}" tidak valid. Gunakan GL_MOVEMENT, TB_CLOSING, atau CF_MOVEMENT.`,
            },
          ],
        },
        { status: 400 }
      );
    }

    const inputMode = parseStrictInputMode(rawMode, datasetType);
    if (!inputMode) {
      return NextResponse.json(
        {
          valid: false,
          code: "INVALID_INPUT_MODE",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "inputMode",
              message: `inputMode "${rawMode}" tidak valid. Gunakan MOVEMENT, YTD, atau BALANCE.`,
            },
          ],
        },
        { status: 400 }
      );
    }

    if (datasetType === "TB_CLOSING" && inputMode === "YTD") {
      return NextResponse.json(
        {
          valid: false,
          code: "INVALID_INPUT_MODE",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "inputMode",
              message: "Dataset TB_CLOSING wajib menggunakan mode BALANCE (saldo akhir), bukan YTD.",
            },
          ],
        },
        { status: 400 }
      );
    }

    const unit = parseStrictUnit(rawUnit);
    if (!unit) {
      return NextResponse.json(
        {
          valid: false,
          code: "INVALID_UNIT",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "unit",
              message: `unit "${rawUnit}" tidak valid. Gunakan IDR, THOUSAND, atau MILLION.`,
            },
          ],
        },
        { status: 400 }
      );
    }

    let cutoffMonth: number | undefined;
    if (rawCutoff !== null && rawCutoff !== "") {
      const parsedCut = Number(rawCutoff);
      if (!Number.isInteger(parsedCut) || parsedCut < 1 || parsedCut > 12) {
        return NextResponse.json(
          {
            valid: false,
            code: "INVALID_CUTOFF_MONTH",
            rows: [],
            errors: [
              {
                rowNumber: 0,
                field: "cutoffMonth",
                message: `cutoffMonth "${rawCutoff}" tidak valid. Wajib bilangan bulat 1..12.`,
              },
            ],
          },
          { status: 400 }
        );
      }
      cutoffMonth = parsedCut;
    }

    const nameLower = file.name.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const bytes = Buffer.from(arrayBuffer);
    const fileSha256 = crypto.createHash("sha256").update(bytes).digest("hex");

    let result;
    if (nameLower.endsWith(".csv")) {
      const text = new TextDecoder("utf-8").decode(arrayBuffer);
      result = parseRealisasiCsv(text, { datasetType, inputMode, unit, cutoffMonth });
    } else if (nameLower.endsWith(".xlsx")) {
      result = await parseRealisasiXlsx(arrayBuffer, {
        datasetType,
        inputMode,
        unit,
        cutoffMonth,
      });
    } else {
      return NextResponse.json(
        {
          valid: false,
          code: "UNSUPPORTED_FORMAT",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "file",
              message:
                "Format file tidak didukung. Gunakan .xlsx atau .csv (file .xlsm/macro ditolak).",
            },
          ],
        },
        { status: 400 }
      );
    }

    if (!result.valid) {
      return NextResponse.json({ ...result, fileSha256, datasetType }, { status: 422 });
    }

    // G02 & G03: Store raw bytes to private `imports` bucket + persist normalized_rows & staged lifecycle
    let isDuplicate = false;
    let importId: string | null = null;
    let rawStoragePath: string | null = null;
    let importStatus: "VALIDATED" | "PUBLISHED" = autoAccept ? "PUBLISHED" : "VALIDATED";
    let acceptedDatasets: AcceptedDatasets = {
      GL_MOVEMENT: datasetType === "GL_MOVEMENT" && autoAccept,
      TB_CLOSING: datasetType === "TB_CLOSING" && autoAccept,
      CF_MOVEMENT: datasetType === "CF_MOVEMENT" && autoAccept,
    };
    let serverDataCoverage: DataCoverage =
      acceptedDatasets.GL_MOVEMENT && acceptedDatasets.TB_CLOSING && acceptedDatasets.CF_MOVEMENT
        ? "FULL"
        : "PARTIAL_LR_ONLY";

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const { data: existing } = await supabase
          .from("actual_imports")
          .select("id, status, raw_storage_path")
          .eq("entity_code", "SIA")
          .eq("dataset_type", datasetType)
          .eq("fiscal_year", fiscalYear)
          .eq("file_sha256", fileSha256)
          .limit(1)
          .maybeSingle();

        if (existing) {
          isDuplicate = true;
          importId = existing.id;
          rawStoragePath = existing.raw_storage_path ?? null;
          importStatus = existing.status === "PUBLISHED" ? "PUBLISHED" : "VALIDATED";
        } else {
          const storagePath = `imports/${fiscalYear}/${datasetType}/${fileSha256.slice(0, 12)}_${sanitizeStorageFileName(file.name)}`;
          const contentType = nameLower.endsWith(".csv")
            ? "text/csv"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

          const { error: uploadErr } = await supabase.storage
            .from("imports")
            .upload(storagePath, bytes, { contentType, upsert: false });

          if (uploadErr && !uploadErr.message.toLowerCase().includes("already exists")) {
            console.error("Raw import upload failed:", uploadErr.message);
            return NextResponse.json(
              {
                valid: false,
                code: "IMPORT_STORAGE_FAILED",
                rows: [],
                errors: [
                  {
                    rowNumber: 0,
                    field: "storage",
                    message: `Gagal menyimpan file mentah ke penyimpanan arsip: ${uploadErr.message}`,
                  },
                ],
              },
              { status: 500 }
            );
          }

          rawStoragePath = storagePath;

          if (autoAccept) {
            await supabase
              .from("actual_imports")
              .update({ is_active: false })
              .eq("entity_code", "SIA")
              .eq("fiscal_year", fiscalYear)
              .eq("dataset_type", datasetType)
              .eq("is_active", true);
          }

          const nowIso = new Date().toISOString();
          const { data: inserted, error: insErr } = await supabase
            .from("actual_imports")
            .insert({
              entity_code: "SIA",
              scenario_id: scenarioId,
              dataset_type: datasetType,
              input_mode: inputMode === "BALANCE" ? "MOVEMENT" : inputMode,
              unit,
              fiscal_year: fiscalYear,
              cutoff_month: Math.max(1, cutoffMonth ?? result.detectedCutoffMonth ?? 1),
              file_name: file.name,
              file_sha256: fileSha256,
              file_size_bytes: file.size,
              row_count: result.rows.length,
              raw_storage_path: storagePath,
              normalized_rows: result.rows,
              status: importStatus,
              is_active: autoAccept,
              accepted_by: autoAccept ? actorId : null,
              accepted_at: autoAccept ? nowIso : null,
              created_by: actorId,
              created_by_name: actorName,
            })
            .select("id")
            .single();

          if (insErr) {
            console.error("Insert actual_imports failed:", insErr);
            return NextResponse.json(
              {
                valid: false,
                code: "DB_ERROR",
                rows: [],
                errors: [{ rowNumber: 0, field: "server", message: insErr.message }],
              },
              { status: 500 }
            );
          }
          importId = inserted.id;
        }

        // Recompute server-authoritative accepted_datasets & data_coverage across active datasets
        const { data: activeRows } = await supabase
          .from("actual_imports")
          .select("dataset_type")
          .eq("entity_code", "SIA")
          .eq("fiscal_year", fiscalYear)
          .eq("is_active", true);

        const activeSet = new Set<ImportDatasetType>(
          (activeRows ?? []).map((r) => r.dataset_type as ImportDatasetType)
        );
        acceptedDatasets = {
          GL_MOVEMENT: activeSet.has("GL_MOVEMENT"),
          TB_CLOSING: activeSet.has("TB_CLOSING"),
          CF_MOVEMENT: activeSet.has("CF_MOVEMENT"),
        };
        serverDataCoverage =
          acceptedDatasets.GL_MOVEMENT &&
          acceptedDatasets.TB_CLOSING &&
          acceptedDatasets.CF_MOVEMENT
            ? "FULL"
            : "PARTIAL_LR_ONLY";

        if (autoAccept && scenarioId) {
          await supabase
            .from("fiscal_scenarios")
            .update({
              accepted_datasets: acceptedDatasets,
              data_coverage: serverDataCoverage,
              actual_snapshot_id: importId,
            })
            .eq("id", scenarioId);
        }
      }
    }

    return NextResponse.json(
      {
        ...result,
        datasetType,
        importId,
        status: importStatus,
        rawStoragePath,
        fileSha256,
        isDuplicate,
        acceptedDatasets,
        serverDataCoverage,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Import error:", err);
    return NextResponse.json(
      {
        valid: false,
        code: "IMPORT_FAILED",
        rows: [],
        errors: [{ rowNumber: 0, field: "server", message: "Gagal memproses file impor." }],
      },
      { status: 500 }
    );
  }
}
