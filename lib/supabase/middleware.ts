import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_AUTH_PATHS = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/pending-approval",
  "/auth",
];

function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Allow local preview mode when financepr-sig env vars are not yet configured
  if (!url || !key || url.includes("YOUR_FINANCEPR_SIG")) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith("/api");
  const isAuthPage = isPublicAuthPath(pathname);

  if (isApiRoute) {
    return supabaseResponse;
  }

  // 1. Unauthenticated users visiting protected pages -> redirect to /login?redirectedFrom=...
  if (!user) {
    if (!isAuthPage) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      if (pathname !== "/") {
        loginUrl.searchParams.set("redirectedFrom", pathname);
      }
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  // 2. Authenticated users: allow /auth/* and /reset-password directly
  if (pathname.startsWith("/auth") || pathname === "/reset-password") {
    return supabaseResponse;
  }

  // 3. Check user profile approval status (exact AEMS lifecycle gate)
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .maybeSingle();

  const isApproved = Boolean(profile && profile.role && profile.is_active);

  if (!isApproved) {
    // Pending or deactivated accounts MUST stay on /pending-approval
    if (pathname !== "/pending-approval") {
      const pendingUrl = request.nextUrl.clone();
      pendingUrl.pathname = "/pending-approval";
      pendingUrl.search = "";
      return NextResponse.redirect(pendingUrl);
    }
    return supabaseResponse;
  }

  // 4. Approved users visiting /login, /register, /forgot-password, or /pending-approval -> home
  if (isAuthPage) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl);
  }

  return supabaseResponse;
}
