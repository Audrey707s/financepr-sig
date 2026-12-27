"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  AuthCard,
  authButtonClass,
  authInputClass,
  authLinkClass,
} from "@/components/auth/AuthCard";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (searchParams.get("confirmation") === "failed") {
      setError(
        "Tautan konfirmasi sudah digunakan atau kedaluwarsa. Masukkan email lalu kirim ulang konfirmasi."
      );
      setNeedsConfirmation(true);
    } else if (searchParams.get("reset") === "success") {
      setInfo("Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setInfo(null);
    setNeedsConfirmation(false);

    if (!configured) {
      router.push("/");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      if (!supabase) {
        router.push("/");
        return;
      }

      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authErr) {
        const msg = authErr.message.toLowerCase();
        if (msg.includes("email not confirmed")) {
          setNeedsConfirmation(true);
          setError("Email Anda belum dikonfirmasi. Cek inbox atau kirim ulang email konfirmasi.");
        } else if (msg.includes("invalid login credentials")) {
          setError("Email atau kata sandi salah.");
        } else {
          setError(authErr.message);
        }
        return;
      }

      if (data.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role, is_active")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!profile || !profile.role || !profile.is_active) {
          router.push("/pending-approval");
          router.refresh();
          return;
        }
      }

      const redirectedFrom = searchParams.get("redirectedFrom");
      const safeTarget =
        redirectedFrom && redirectedFrom.startsWith("/") && !redirectedFrom.startsWith("//")
          ? redirectedFrom
          : "/";
      router.push(safeTarget);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!email.trim() || cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/auth/resend-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal mengirim ulang email konfirmasi.");
      } else {
        setInfo(json.message);
        setCooldown(60);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthCard title="Masuk">
      <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5" aria-busy={loading}>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {info && (
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            {info}
          </p>
        )}

        <label className="block text-xs font-semibold text-[#375143]">
          Email
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
          />
        </label>

        <label className="block text-xs font-semibold text-[#375143]">
          Kata sandi
          <input
            type="password"
            required
            maxLength={128}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInputClass}
          />
        </label>

        <button type="submit" disabled={loading} className={authButtonClass}>
          {loading ? "Memproses..." : "Masuk"}
        </button>
      </form>

      {needsConfirmation && (
        <button
          type="button"
          disabled={!email.trim() || cooldown > 0 || resending}
          onClick={handleResendConfirmation}
          className="mt-3 min-h-10 w-full rounded-lg border border-[#CFDAD4] bg-[#F5F8F6] px-3 text-xs font-semibold text-[#0F4C3A] transition hover:bg-[#EEF6F3] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {cooldown > 0
            ? `Kirim ulang email konfirmasi (${cooldown}d)`
            : "Kirim ulang email konfirmasi"}
        </button>
      )}

      <div className="mt-5 flex flex-wrap justify-center gap-4 text-sm">
        <Link href="/register" className={authLinkClass}>
          Daftar akun
        </Link>
        <Link href="/forgot-password" className={authLinkClass}>
          Lupa kata sandi?
        </Link>
      </div>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-white text-sm text-[#5E826E]">
          Memuat...
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
