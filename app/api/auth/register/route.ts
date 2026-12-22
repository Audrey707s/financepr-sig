import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { registerSchema } from "@/lib/auth/schemas";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message ?? "Data pendaftaran tidak valid." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase belum dikonfigurasi pada server." },
        { status: 503 }
      );
    }

    const { full_name, email, password } = parsed.data;
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      request.nextUrl.origin;

    const { data, error: signUpErr } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          name: full_name,
          full_name,
        },
        emailRedirectTo: `${origin}/auth/callback`,
      },
    });

    if (signUpErr) {
      const msg = signUpErr.message.toLowerCase();
      if (msg.includes("already registered") || msg.includes("already exists")) {
        return NextResponse.json(
          { error: "Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi." },
          { status: 409 }
        );
      }
      if (msg.includes("rate limit") || signUpErr.status === 429) {
        return NextResponse.json(
          { error: "Terlalu banyak percobaan pendaftaran. Silakan tunggu 60 detik dan coba lagi." },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }
      return NextResponse.json({ error: signUpErr.message }, { status: 400 });
    }

    // Supabase returns empty identities when email already exists and confirmations are on
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { error: "Email ini sudah terdaftar. Silakan masuk atau klik Kirim Ulang Konfirmasi." },
        { status: 409 }
      );
    }

    // Ensure newly registered user starts PENDING approval (never auto-granted active access)
    const adminClient = createAdminSupabaseClient();
    if (adminClient && data.user?.id) {
      // First attempt AEMS-style NULL role (requires migration 0005)
      const { error: upsertNullRoleErr } = await adminClient
        .from("profiles")
        .upsert(
          {
            id: data.user.id,
            name: full_name,
            email,
            role: null,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );

      if (upsertNullRoleErr) {
        // Fallback if migration 0005 has not been executed yet (profiles.role still NOT NULL):
        // mark is_active = false so user is strictly gated at /pending-approval until Admin assigns role!
        await adminClient.from("profiles").upsert(
          {
            id: data.user.id,
            name: full_name,
            email,
            role: "SPECTATOR",
            is_active: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
      }
    }

    const requiresEmailConfirmation = !data.session;
    if (data.session) {
      // Keep user logged in so client can redirect straight to /pending-approval
      return NextResponse.json(
        {
          ok: true,
          requiresEmailConfirmation: false,
          redirectTo: "/pending-approval",
          message:
            "Pendaftaran berhasil! Akun Anda saat ini menunggu penetapan role oleh Admin. Anda akan menerima notifikasi email setelah Admin menetapkan role Anda.",
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        requiresEmailConfirmation,
        message:
          "Pendaftaran berhasil! Silakan buka email Anda dan klik tautan konfirmasi. Setelah terverifikasi, akun Anda akan menunggu penetapan role oleh Admin dan Anda akan menerima email notifikasi.",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Register API error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mendaftarkan akun." },
      { status: 500 }
    );
  }
}
