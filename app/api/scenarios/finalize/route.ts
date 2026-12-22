import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { CalculationEngineInput, UserRole } from "@/lib/types/finance";

const statusActionSchema = z.object({
  action: z.enum(["FINALIZE", "UNLOCK"]),
  scenarioId: z.string(),
  reason: z.string().optional(),
  engineInput: z.any().optional(),
  actorRole: z.enum(["SPECTATOR", "ACCOUNTING", "ADMIN"]).optional(),
  actorName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = statusActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Permintaan tidak valid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { action, scenarioId, reason, engineInput, actorRole, actorName } = parsed.data;
    let effectiveRole: UserRole = actorRole ?? "SPECTATOR";
    let effectiveActorId: string | null = null;
    let effectiveActorName = actorName ?? "Pengguna";

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json({ error: "Sesi tidak terautentikasi." }, { status: 401 });
        }
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id, name, role, is_active")
          .eq("id", user.id)
          .maybeSingle();
        if (profileError) {
          console.error("Finalize profile lookup error:", profileError);
          return NextResponse.json(
            { error: `Gagal membaca profil akun: ${profileError.message}` },
            { status: 403 }
          );
        }
        if (!profile) {
          return NextResponse.json(
            {
              error:
                "Profil akun belum terdaftar di tabel public.profiles. Sisipkan profil user Anda ke public.profiles terlebih dahulu.",
            },
            { status: 403 }
          );
        }
        if (!profile.is_active) {
          return NextResponse.json({ error: "Akun Anda berstatus nonaktif." }, { status: 403 });
        }
        effectiveRole = profile.role as UserRole;
        effectiveActorId = profile.id;
        effectiveActorName = profile.name;
      }
    }

    if (action === "FINALIZE") {
      if (effectiveRole !== "ACCOUNTING" && effectiveRole !== "ADMIN") {
        return NextResponse.json(
          { error: "Akses ditolak: Hanya Accounting atau Admin yang dapat memfinalkan skenario." },
          { status: 403 }
        );
      }

      if (engineInput) {
        const result = runCalculationEngine(engineInput as CalculationEngineInput);
        if (!result.isBalanced) {
          return NextResponse.json(
            {
              error: `Finalisasi ditolak: Selisih Neraca tidak nol (${result.balanceDiffMillions.toFixed(2)} jt). Perbaiki input terlebih dahulu.`,
            },
            { status: 422 }
          );
        }
        if (result.unmappedAccounts.length > 0) {
          return NextResponse.json(
            {
              error: `Finalisasi ditolak: Masih terdapat ${result.unmappedAccounts.length} akun GL yang belum di-mapping.`,
            },
            { status: 422 }
          );
        }
      }

      if (isServerSupabaseConfigured()) {
        const supabase = await createServerSupabaseClient();
        if (supabase) {
          const { error: updErr } = await supabase
            .from("fiscal_scenarios")
            .update({
              status: "FINAL",
              finalized_by: effectiveActorId,
              finalized_at: new Date().toISOString(),
            })
            .eq("id", scenarioId)
            .eq("status", "DRAFT");

          if (updErr) {
            return NextResponse.json({ error: updErr.message }, { status: 400 });
          }

          await supabase.from("audit_logs").insert({
            actor_id: effectiveActorId,
            actor_name: effectiveActorName,
            action: "Finalisasi Skenario",
            object: scenarioId,
            old_value: { status: "DRAFT" },
            new_value: { status: "FINAL" },
          });
        }
      }

      return NextResponse.json({ status: "FINAL", message: "Skenario berhasil difinalkan dan dikunci." });
    }

    // UNLOCK action: ONLY ADMIN, mandatory reason
    if (effectiveRole !== "ADMIN") {
      return NextResponse.json(
        { error: "Akses ditolak: Hanya Admin yang dapat membuka kunci skenario Final." },
        { status: 403 }
      );
    }

    if (!reason || reason.trim().length < 5) {
      return NextResponse.json(
        { error: "Alasan pembukaan kunci wajib diisi (minimal 5 karakter)." },
        { status: 422 }
      );
    }

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const { error: updErr } = await supabase
          .from("fiscal_scenarios")
          .update({ status: "DRAFT" })
          .eq("id", scenarioId)
          .eq("status", "FINAL");

        if (updErr) {
          return NextResponse.json({ error: updErr.message }, { status: 400 });
        }

        await supabase.from("audit_logs").insert({
          actor_id: effectiveActorId,
          actor_name: effectiveActorName,
          action: "Buka Kunci Final",
          object: scenarioId,
          old_value: { status: "FINAL" },
          new_value: { status: "DRAFT" },
          reason: reason.trim(),
        });
      }
    }

    return NextResponse.json({
      status: "DRAFT",
      message: "Skenario berhasil dibuka kembali menjadi Draft dan tercatat pada Audit Log.",
    });
  } catch (err) {
    console.error("Finalize/unlock error:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
