import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/**
 * Scanner-safe GET handler (AEMS pattern):
 * Never consumes token_hash on GET (protects against corporate email link scanners).
 * Redirects user to /auth/verify where they click a confirmation button (POST).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash") ?? "";
  const type = searchParams.get("type") ?? "signup";

  if (!tokenHash) {
    return NextResponse.redirect(`${origin}/login?confirmation=failed`, 303);
  }

  const verifyUrl = new URL("/auth/verify", origin);
  verifyUrl.searchParams.set("token_hash", tokenHash);
  verifyUrl.searchParams.set("type", type);
  return NextResponse.redirect(verifyUrl, 303);
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const tokenHash = String(formData.get("token_hash") ?? "").trim();
    const type = String(formData.get("type") ?? "signup").trim() as EmailOtpType;
    const origin = request.nextUrl.origin;

    if (!tokenHash) {
      return NextResponse.redirect(`${origin}/login?confirmation=failed`, 303);
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.redirect(`${origin}/login`, 303);
    }

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });

    if (error || !data.user) {
      return NextResponse.redirect(`${origin}/login?confirmation=failed`, 303);
    }

    if (type === "recovery") {
      return NextResponse.redirect(`${origin}/reset-password`, 303);
    }

    const reader = createAdminSupabaseClient() ?? supabase;
    const { data: profile } = await reader
      .from("profiles")
      .select("role, is_active")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profile?.role && profile.is_active) {
      return NextResponse.redirect(`${origin}/`, 303);
    }

    return NextResponse.redirect(`${origin}/pending-approval`, 303);
  } catch {
    return NextResponse.redirect(`${request.nextUrl.origin}/login?confirmation=failed`, 303);
  }
}
