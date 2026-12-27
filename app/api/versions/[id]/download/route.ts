import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  buildExportFileName,
  generateFinanceWorkbookBuffer,
} from "@/lib/export/excelGenerator";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { CalculationEngineInput } from "@/lib/types/finance";

/**
 * GET /api/versions/[id]/download — Authorized Download of Exact Immutable Historical XLSX Artifact (FR-17 / D08)
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: "ID versi tidak valid.", code: "INVALID_ID" }, { status: 400 });
    }

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json(
        { error: "Download arsip historis memerlukan koneksi Supabase.", code: "NOT_CONFIGURED" },
        { status: 503 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase tidak tersedia.", code: "NOT_CONFIGURED" }, { status: 503 });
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
      return NextResponse.json({ error: "Akun Anda belum memiliki akses aktif.", code: "FORBIDDEN" }, { status: 403 });
    }

    const { data: ver, error: verErr } = await supabase
      .from("scenario_versions")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (verErr || !ver) {
      return NextResponse.json({ error: "Versi tidak ditemukan.", code: "NOT_FOUND" }, { status: 404 });
    }

    const fileName =
      ver.artifact_file_name ??
      buildExportFileName(
        (ver.snapshot_payload as CalculationEngineInput).scenario,
        ver.version_code
      );

    // 1. Serve exact archived immutable bytes from Private Supabase Storage
    if (ver.artifact_storage_path) {
      const { data: fileBlob, error: dlErr } = await supabase.storage
        .from("exports")
        .download(ver.artifact_storage_path);

      if (!dlErr && fileBlob) {
        const ab = await fileBlob.arrayBuffer();
        const bytes = Buffer.from(ab);
        const actualSha = crypto.createHash("sha256").update(bytes).digest("hex");

        return new NextResponse(new Uint8Array(bytes), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="${fileName}"`,
            "X-Artifact-SHA256": actualSha,
            "X-Artifact-Verified": String(!ver.artifact_sha256 || actualSha === ver.artifact_sha256),
            "Cache-Control": "private, no-store",
          },
        });
      }
    }

    // 2. Fallback: deterministic rebuild from exact archived snapshot_payload (labeled regenerated per §7.2)
    const archivedInput = ver.snapshot_payload as CalculationEngineInput;
    const result = runCalculationEngine(archivedInput);
    const regenerated = await generateFinanceWorkbookBuffer({
      scenario: archivedInput.scenario,
      result,
      sheets: ["ALL"],
      engineInput: archivedInput,
      versionCode: ver.version_code,
      inputHash: ver.input_hash,
    });
    const regenSha = crypto.createHash("sha256").update(regenerated).digest("hex");

    return new NextResponse(new Uint8Array(regenerated), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "X-Artifact-SHA256": regenSha,
        "X-Artifact-Regenerated": "true",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/versions/[id]/download error:", err);
    return NextResponse.json({ error: "Gagal mengunduh arsip versi.", code: "DOWNLOAD_FAILED" }, { status: 500 });
  }
}
