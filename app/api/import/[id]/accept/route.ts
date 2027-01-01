import { NextRequest, NextResponse } from "next/server";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { AcceptedDatasets, DataCoverage, UserRole } from "@/lib/types/finance";
import type { ImportDatasetType } from "@/lib/engine/importParser";

/**
 * POST /api/import/[id]/accept — Promote a validated staged import to PUBLISHED/ACTIVE
 * and recompute authoritative server data_coverage (GL_MOVEMENT + TB_CLOSING + CF_MOVEMENT = FULL).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json(
        { error: "ID impor tidak valid.", code: "INVALID_ID" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const scenarioIdOverride =
      typeof body?.scenarioId === "string" && body.scenarioId.trim()
        ? body.scenarioId.trim()
        : null;

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json(
        {
          id,
          status: "PUBLISHED",
          isActive: true,
          message: "Impor diterima pada mode lokal.",
        },
        { status: 200 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase tidak tersedia.", code: "NOT_CONFIGURED" },
        { status: 503 }
      );
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { error: "Sesi login tidak ditemukan.", code: "UNAUTHORIZED" },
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
          error: "Hanya Accounting atau Admin yang dapat menyetujui dan mengaktifkan dataset impor.",
          code: "FORBIDDEN",
        },
        { status: 403 }
      );
    }

    const { data: targetImport, error: fetchErr } = await supabase
      .from("actual_imports")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr || !targetImport) {
      return NextResponse.json(
        { error: "Dataset impor tidak ditemukan.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    if (targetImport.status === "REJECTED") {
      return NextResponse.json(
        { error: "Dataset yang telah ditolak tidak dapat diaktifkan.", code: "INVALID_STATE" },
        { status: 422 }
      );
    }

    // 1. Deactivate previous active import for same (entity, year, dataset_type)
    await supabase
      .from("actual_imports")
      .update({ is_active: false })
      .eq("entity_code", targetImport.entity_code)
      .eq("fiscal_year", targetImport.fiscal_year)
      .eq("dataset_type", targetImport.dataset_type)
      .eq("is_active", true)
      .neq("id", id);

    // 2. Activate target import
    const nowIso = new Date().toISOString();
    const { error: promoteErr } = await supabase
      .from("actual_imports")
      .update({
        status: "PUBLISHED",
        is_active: true,
        accepted_by: profile.id,
        accepted_at: nowIso,
      })
      .eq("id", id);

    if (promoteErr) {
      return NextResponse.json(
        { error: promoteErr.message, code: "DB_ERROR" },
        { status: 500 }
      );
    }

    // 3. Recompute server-authoritative accepted_datasets & data_coverage
    const { data: activeRows } = await supabase
      .from("actual_imports")
      .select("dataset_type")
      .eq("entity_code", targetImport.entity_code)
      .eq("fiscal_year", targetImport.fiscal_year)
      .eq("is_active", true);

    const activeSet = new Set<ImportDatasetType>(
      (activeRows ?? []).map((r) => r.dataset_type as ImportDatasetType)
    );
    const acceptedDatasets: AcceptedDatasets = {
      GL_MOVEMENT: activeSet.has("GL_MOVEMENT"),
      TB_CLOSING: activeSet.has("TB_CLOSING"),
      CF_MOVEMENT: activeSet.has("CF_MOVEMENT"),
    };
    const serverDataCoverage: DataCoverage =
      acceptedDatasets.GL_MOVEMENT &&
      acceptedDatasets.TB_CLOSING &&
      acceptedDatasets.CF_MOVEMENT
        ? "FULL"
        : "PARTIAL_LR_ONLY";

    const linkedScenarioId = scenarioIdOverride ?? targetImport.scenario_id ?? null;
    if (linkedScenarioId) {
      await supabase
        .from("fiscal_scenarios")
        .update({
          accepted_datasets: acceptedDatasets,
          data_coverage: serverDataCoverage,
          actual_snapshot_id: id,
        })
        .eq("id", linkedScenarioId);
    }

    await supabase.from("audit_logs").insert({
      actor_id: profile.id,
      actor_name: profile.name,
      action: "Aktifkan Dataset Impor Aktual",
      object: `${targetImport.dataset_type} (${targetImport.fiscal_year})`,
      old_value: { status: targetImport.status, is_active: targetImport.is_active },
      new_value: {
        import_id: id,
        status: "PUBLISHED",
        is_active: true,
        accepted_datasets: acceptedDatasets,
        data_coverage: serverDataCoverage,
      },
    });

    return NextResponse.json(
      {
        id,
        datasetType: targetImport.dataset_type,
        status: "PUBLISHED",
        isActive: true,
        acceptedDatasets,
        serverDataCoverage,
        normalizedRows: targetImport.normalized_rows ?? [],
        cutoffMonth: targetImport.cutoff_month,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/import/[id]/accept error:", err);
    return NextResponse.json(
      { error: "Gagal mengaktifkan dataset impor.", code: "SERVER_ERROR" },
      { status: 500 }
    );
  }
}
