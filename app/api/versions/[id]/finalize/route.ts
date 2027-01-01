import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types/finance";

const finalizeVersionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

/**
 * POST /api/versions/[id]/finalize — Single-Transaction Atomic Finalization via Postgres RPC (G20)
 * - Uses advisory lock `pg_advisory_xact_lock` inside `public.finalize_scenario_version_atomic`
 * - Blocks if data_coverage !== 'FULL', artifact missing, or any BLOCKER reconciliation issue exists
 * - Marks previous FINAL version as SUPERSEDED and updates final_scenario_pointers in one transaction
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: "ID versi tidak valid.", code: "INVALID_ID" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = finalizeVersionSchema.safeParse(body);
    const reason = parsed.success ? parsed.data.reason ?? null : null;

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json(
        { status: "FINAL", message: "Versi ditetapkan sebagai Final (mode lokal)." },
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
        {
          error:
            "Akses ditolak: Hanya Accounting atau Admin yang dapat menetapkan versi Final.",
          code: "FORBIDDEN",
        },
        { status: 403 }
      );
    }

    const adminClient = createAdminSupabaseClient();
    if (!adminClient) {
      return NextResponse.json(
        {
          error:
            "Konfigurasi Service Role server belum aktif untuk menjalankan transaksi finalisasi atomik.",
          code: "SERVICE_ROLE_MISSING",
        },
        { status: 503 }
      );
    }

    const { data: rpcData, error: rpcErr } = await adminClient.rpc(
      "finalize_scenario_version_atomic",
      {
        p_version_id: id,
        p_actor_id: profile.id,
        p_actor_name: profile.name,
        p_reason: reason,
      }
    );

    if (rpcErr) {
      const msg = rpcErr.message || "Gagal menetapkan versi Final.";
      if (msg.startsWith("NOT_FOUND:")) {
        return NextResponse.json({ error: msg.replace("NOT_FOUND:", "").trim(), code: "NOT_FOUND" }, { status: 404 });
      }
      if (msg.startsWith("PARTIAL_ACTUAL_COVERAGE:")) {
        return NextResponse.json(
          { error: msg.replace("PARTIAL_ACTUAL_COVERAGE:", "").trim(), code: "PARTIAL_ACTUAL_COVERAGE" },
          { status: 422 }
        );
      }
      if (msg.startsWith("ARTIFACT_MISSING:")) {
        return NextResponse.json(
          { error: msg.replace("ARTIFACT_MISSING:", "").trim(), code: "ARTIFACT_MISSING" },
          { status: 422 }
        );
      }
      if (msg.startsWith("RECONCILIATION_BLOCKER:")) {
        return NextResponse.json(
          { error: msg.replace("RECONCILIATION_BLOCKER:", "").trim(), code: "RECONCILIATION_BLOCKER" },
          { status: 422 }
        );
      }
      return NextResponse.json({ error: msg, code: "DB_ERROR" }, { status: 500 });
    }

    const payload = rpcData as {
      status: string;
      active_version_id: string;
      superseded_version_id: string | null;
      version_code: string;
      idempotent: boolean;
    };

    return NextResponse.json(
      {
        status: payload.status,
        activeVersionId: payload.active_version_id,
        supersededVersionId: payload.superseded_version_id,
        idempotent: payload.idempotent,
        message: `Versi ${payload.version_code} ditetapkan sebagai Final aktif${
          payload.superseded_version_id
            ? " (versi Final sebelumnya diarsipkan sebagai SUPERSEDED secara atomik)"
            : ""
        }.`,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/versions/[id]/finalize error:", err);
    return NextResponse.json({ error: "Gagal memfinalkan versi.", code: "SERVER_ERROR" }, { status: 500 });
  }
}
