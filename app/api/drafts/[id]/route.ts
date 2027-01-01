import { NextRequest, NextResponse } from "next/server";
import { draftSaveRequestSchema } from "@/lib/auth/engineSchemas";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types/finance";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/drafts/[id] — Load authoritative server-persisted scenario draft state (G01)
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "ID skenario tidak valid (wajib format UUID).", code: "INVALID_ID" },
        { status: 400 }
      );
    }

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json({ persisted: false, draft: null }, { status: 200 });
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ persisted: false, draft: null }, { status: 200 });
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
      return NextResponse.json({ error: "Akun belum aktif.", code: "FORBIDDEN" }, { status: 403 });
    }

    const { data: row, error } = await supabase
      .from("fiscal_scenarios")
      .select(
        "id, name, year, type, status, revision, data_coverage, accepted_datasets, baseline_version_id, actual_snapshot_id, draft_payload, updated_at"
      )
      .eq("id", id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message, code: "DB_ERROR" }, { status: 500 });
    }
    if (!row) {
      return NextResponse.json({ persisted: false, draft: null }, { status: 200 });
    }

    return NextResponse.json(
      {
        persisted: Boolean(row.draft_payload),
        revision: row.revision ?? 1,
        status: row.status,
        dataCoverage: row.data_coverage,
        acceptedDatasets: row.accepted_datasets,
        baselineVersionId: row.baseline_version_id,
        actualSnapshotId: row.actual_snapshot_id,
        draftPayload: row.draft_payload,
        updatedAt: row.updated_at,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("GET /api/drafts/[id] error:", err);
    return NextResponse.json({ error: "Gagal memuat draft skenario.", code: "SERVER_ERROR" }, { status: 500 });
  }
}

/**
 * PUT /api/drafts/[id] — Persist scenario working draft to Supabase with optimistic revision locking (G01 / G10)
 */
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "ID skenario tidak valid (wajib format UUID).", code: "INVALID_ID" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = draftSaveRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Payload draft skenario tidak valid.",
          code: "INVALID_PAYLOAD",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { expectedRevision, draftPayload } = parsed.data;
    if (draftPayload.scenario.id !== id) {
      return NextResponse.json(
        { error: "ID skenario pada URL tidak cocok dengan payload.", code: "ID_MISMATCH" },
        { status: 400 }
      );
    }

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json(
        {
          persisted: false,
          revision: (expectedRevision ?? 1) + 1,
          updatedAt: new Date().toISOString(),
        },
        { status: 200 }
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
      .select("id, name, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    const role = profile?.role as UserRole | null;
    if (!profile || !profile.is_active || (role !== "ACCOUNTING" && role !== "ADMIN")) {
      return NextResponse.json(
        { error: "Hanya Accounting atau Admin yang dapat menyimpan perubahan draft.", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const { data: existing } = await supabase
      .from("fiscal_scenarios")
      .select("id, status, revision")
      .eq("id", id)
      .maybeSingle();

    if (existing) {
      if (existing.status === "FINAL") {
        return NextResponse.json(
          {
            error: "Skenario berstatus FINAL terkunci. Minta Admin membuka kunci sebelum menyimpan perubahan.",
            code: "SCENARIO_LOCKED",
          },
          { status: 409 }
        );
      }

      const currentRev = existing.revision ?? 1;
      if (expectedRevision !== undefined && expectedRevision !== currentRev) {
        return NextResponse.json(
          {
            error: `Konflik revisi terdeteksi (revisi Anda: ${expectedRevision}, revisi server: ${currentRev}). Muat ulang data terbaru sebelum menyimpan.`,
            code: "STALE_REVISION",
            currentRevision: currentRev,
          },
          { status: 409 }
        );
      }

      const nextRev = currentRev + 1;
      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await supabase
        .from("fiscal_scenarios")
        .update({
          name: draftPayload.scenario.name,
          cutoff_month: draftPayload.scenario.cutoff_month,
          with_shl: draftPayload.scenario.with_shl,
          funding_policy: draftPayload.scenario.funding_policy,
          operational_volume_ton: draftPayload.scenario.operational_volume_ton ?? 0,
          baseline_version_id: draftPayload.scenario.baseline_version_id ?? null,
          actual_snapshot_id: draftPayload.scenario.actual_snapshot_id ?? null,
          draft_payload: draftPayload,
          revision: nextRev,
          updated_at: nowIso,
        })
        .eq("id", id)
        .eq("revision", currentRev)
        .select("revision, updated_at")
        .maybeSingle();

      if (updErr) {
        return NextResponse.json({ error: updErr.message, code: "DB_ERROR" }, { status: 500 });
      }
      if (!updated) {
        return NextResponse.json(
          {
            error: "Konflik revisi bersamaan saat menyimpan draft. Silakan muat ulang.",
            code: "STALE_REVISION",
          },
          { status: 409 }
        );
      }

      return NextResponse.json(
        { persisted: true, revision: updated.revision, updatedAt: updated.updated_at },
        { status: 200 }
      );
    }

    // Only persist new rows if ID is a valid UUID matching fiscal_scenarios.id schema
    const isUuid = /^[0-9a-f-]{36}$/i.test(id);
    if (!isUuid) {
      return NextResponse.json(
        {
          persisted: false,
          revision: (expectedRevision ?? 1) + 1,
          updatedAt: new Date().toISOString(),
        },
        { status: 200 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insErr } = await supabase
      .from("fiscal_scenarios")
      .insert({
        id,
        entity_code: draftPayload.scenario.entity_code ?? "SIA",
        name: draftPayload.scenario.name,
        year: draftPayload.scenario.year,
        type: draftPayload.scenario.type,
        cutoff_month: draftPayload.scenario.cutoff_month,
        with_shl: draftPayload.scenario.with_shl,
        status: "DRAFT",
        assumption_version: draftPayload.scenario.assumption_version ?? 1,
        revision: 1,
        data_coverage: draftPayload.scenario.data_coverage ?? "FULL",
        funding_policy: draftPayload.scenario.funding_policy,
        operational_volume_ton: draftPayload.scenario.operational_volume_ton ?? 0,
        baseline_version_id: draftPayload.scenario.baseline_version_id ?? null,
        actual_snapshot_id: draftPayload.scenario.actual_snapshot_id ?? null,
        draft_payload: draftPayload,
        created_by: profile.id,
        updated_at: nowIso,
      })
      .select("revision, updated_at")
      .single();

    if (insErr) {
      return NextResponse.json({ error: insErr.message, code: "DB_ERROR" }, { status: 500 });
    }

    return NextResponse.json(
      { persisted: true, revision: inserted.revision, updatedAt: inserted.updated_at },
      { status: 201 }
    );
  } catch (err) {
    console.error("PUT /api/drafts/[id] error:", err);
    return NextResponse.json({ error: "Gagal menyimpan draft skenario.", code: "SERVER_ERROR" }, { status: 500 });
  }
}
