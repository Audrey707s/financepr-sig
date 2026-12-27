"use client";

import React, { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  AuthCard,
  authButtonClass,
  authInputClass,
  authLinkClass,
} from "@/components/auth/AuthCard";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFeedback(null);

    const supabase = createClient();
    if (!supabase) {
      setFeedback({ ok: false, message: "Supabase belum dikonfigurasi." });
      return;
    }

    setLoading(true);
    try {
      const origin = window.location.origin;
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        {
          redirectTo: `${origin}/auth/callback?next=/reset-password`,
        }
      );
      if (resetErr) {
        setFeedback({ ok: false, message: resetErr.message });
      } else {
        setFeedback({
          ok: true,
          message: `Tautan reset kata sandi telah dikirim ke ${email.trim().toLowerCase()}.`,
        });
      }
    } catch {
      setFeedback({ ok: false, message: "Koneksi terputus. Silakan coba kembali." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Lupa kata sandi?">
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

        <button type="submit" disabled={loading} className={authButtonClass}>
          {loading ? "Memproses..." : "Kirim tautan reset"}
        </button>
      </form>

      <p className="mt-5 text-center text-sm">
        <Link href="/login" className={authLinkClass}>
          Kembali ke masuk
        </Link>
      </p>
    </AuthCard>
  );
}
