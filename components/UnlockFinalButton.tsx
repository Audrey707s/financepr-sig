"use client";

import React, { useState } from "react";
import { Unlock, ShieldCheck, X, Lock } from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";

interface UnlockFinalButtonProps {
  onResult?: (res: { ok: boolean; message: string }) => void;
}

export function UnlockFinalButton({ onResult }: UnlockFinalButtonProps) {
  const { activeScenario, isAdmin, unlockScenario } = useFinance();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (activeScenario.status !== "FINAL") {
    return null;
  }

  // Non-Admin users only see a read-only locked indicator
  if (!isAdmin) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F0F4F2] border border-[#DDE5E1] text-xs font-medium text-[#476056]">
        <Lock className="w-3.5 h-3.5 text-[#5E826E]" />
        Final (Hanya Admin dapat membuka kunci)
      </span>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) {
      setLocalError("Alasan pembukaan kunci wajib diisi minimal 5 karakter.");
      return;
    }
    setLocalError(null);
    setSubmitting(true);
    try {
      const res = await unlockScenario(activeScenario.id, reason.trim());
      if (!res.ok) {
        setLocalError(res.message);
        onResult?.(res);
        return;
      }
      setOpen(false);
      setReason("");
      onResult?.(res);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLocalError(null);
          setOpen(true);
        }}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#FEF7E6] text-[#9A6700] border border-[#F3D99B] text-xs font-semibold hover:bg-[#FDECC4] transition-colors"
      >
        <Unlock className="w-3.5 h-3.5" />
        Buka Kunci Final (Admin)
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xl bg-[#FEF7E6] text-[#9A6700]">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0B2E24]">
                    Buka Kunci Skenario Final
                  </h3>
                  <p className="text-xs text-[#5E826E] mt-0.5">
                    Khusus <strong>Admin</strong> — mengembalikan{" "}
                    <strong>{activeScenario.name}</strong> dari <strong>FINAL</strong> ke{" "}
                    <strong>DRAFT</strong>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg hover:bg-[#F0F4F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F241D] mb-1.5">
                  Alasan Pembukaan Kunci <span className="text-[#B42318]">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Revisi realisasi bulan Agustus sesuai koreksi audit internal..."
                  className="w-full text-xs rounded-lg border border-[#CFDAD4] px-3 py-2 text-[#0F241D] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
                />
                <p className="text-[11px] text-[#5E826E] mt-1">
                  Minimal 5 karakter. Aksi & alasan akan otomatis dicatat di <strong>Audit Log</strong>.
                </p>
              </div>

              {localError && (
                <div className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2 text-xs text-[#B42318]">
                  {localError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-[#F0F4F2] text-xs font-semibold text-[#375143] hover:bg-[#E2EAE5]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  {submitting ? "Membuka kunci..." : "Konfirmasi Buka Kunci"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
