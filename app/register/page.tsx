"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AuthCard,
  authButtonClass,
  authInputClass,
  authLinkClass,
} from "@/components/auth/AuthCard";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFeedback(null);

    if (cooldown > 0) {
      setFeedback({
        ok: false,
        message: "Tunggu 60 detik sebelum mendaftar atau mengirim ulang konfirmasi.",
      });
      return;
    }

    if (password !== confirmation) {
      setFeedback({ ok: false, message: "Konfirmasi kata sandi tidak sama." });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
          confirmation,
        }),
      });
      const json = await res.json();

      if (res.ok || res.status === 429) {
        setCooldown(60);
      }

      if (!res.ok) {
        setFeedback({
          ok: false,
          message: json.error ?? "Pendaftaran gagal. Periksa kembali data Anda.",
        });
        return;
      }

      setFeedback({ ok: true, message: json.message });
      setPassword("");
      setConfirmation("");

      if (json.redirectTo) {
        setTimeout(() => {
          router.push(json.redirectTo);
          router.refresh();
        }, 1200);
      }
    } catch {
      setFeedback({ ok: false, message: "Koneksi terputus. Silakan coba kembali." });
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!email.trim() || cooldown > 0 || resending) return;
    setResending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/auth/resend-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, message: json.error ?? "Gagal mengirim ulang email konfirmasi." });
      } else {
        setFeedback({ ok: true, message: json.message });
        setCooldown(60);
      }
    } catch {
      setFeedback({ ok: false, message: "Koneksi terputus. Silakan coba kembali." });
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthCard title="Daftar akun">
      <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
        {feedback && (
          <p
            role={feedback.ok ? "status" : "alert"}
            className={`rounded-lg p-3 text-sm ${
              feedback.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
            }`}
          >
            {feedback.message}
          </p>
        )}

        <label className="block text-sm font-medium text-[#375143]">
          Nama
          <input
            type="text"
            required
            minLength={2}
            maxLength={120}
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={authInputClass}
          />
        </label>

        <label className="block text-sm font-medium text-[#375143]">
          Email
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
          />
        </label>

        <label className="block text-sm font-medium text-[#375143]">
          Kata sandi
          <input
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInputClass}
          />
        </label>

        <label className="block text-sm font-medium text-[#375143]">
          Ulangi kata sandi
          <input
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            className={authInputClass}
          />
        </label>

        <button type="submit" disabled={loading} className={authButtonClass}>
          {loading ? "Mendaftarkan..." : "Daftar"}
        </button>
      </form>

      <button
        type="button"
        disabled={!email.trim() || cooldown > 0 || resending || loading}
        onClick={handleResendConfirmation}
        className="mt-3 min-h-10 w-full rounded-lg border border-[#CFDAD4] bg-[#F5F8F6] px-3 text-xs font-semibold text-[#0F4C3A] transition hover:bg-[#EEF6F3] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {cooldown > 0
          ? `Kirim ulang email konfirmasi (${cooldown}d)`
          : "Kirim ulang email konfirmasi"}
      </button>

      <p className="mt-5 text-center text-sm text-[#476056]">
        Sudah punya akun?{" "}
        <Link href="/login" className={authLinkClass}>
          Masuk
        </Link>
      </p>
    </AuthCard>
  );
}
