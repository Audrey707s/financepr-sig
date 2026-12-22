import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resendConfirmationSchema } from "@/lib/auth/schemas";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = resendConfirmationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Email tidak valid." },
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

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      request.nextUrl.origin;

    const { error } = await supabase.auth.resend({
      type: "signup",
      email: parsed.data.email,
      options: {
        emailRedirectTo: `${origin}/auth/callback`,
      },
    });

    if (error) {
      if (error.status === 429 || error.message.toLowerCase().includes("rate limit")) {
        return NextResponse.json(
          { error: "Harap tunggu 60 detik sebelum mengirim ulang email konfirmasi." },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      message: "Email konfirmasi telah dikirim ulang. Periksa inbox atau folder spam Anda.",
    });
  } catch (err) {
    console.error("Resend confirmation error:", err);
    return NextResponse.json(
      { error: "Gagal mengirim ulang email konfirmasi." },
      { status: 500 }
    );
  }
}
