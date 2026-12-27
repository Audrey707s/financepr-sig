import type { DisplayUnit } from "@/lib/types/finance";

export function formatNumberID(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "0";
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(normalized);
}

export function formatRupiah(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const normalized = Math.abs(value) < 0.5 ? 0 : Math.round(value);
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(normalized);
}

export function formatMillions(value: number, decimals = 2): string {
  return formatNumberID(value, decimals);
}

/**
 * Formats an amount given in Jutaan Rupiah (Millions) into the selected display unit
 * without mutating the underlying full-Rupiah calculation basis (Blueprint §4.1 / §8).
 */
export function formatDisplayFromMillions(
  millionsValue: number,
  unit: DisplayUnit,
  decimalsForMillions = 2
): string {
  if (!Number.isFinite(millionsValue)) return "0";
  if (unit === "IDR") {
    return formatRupiah(millionsValue * 1_000_000);
  }
  if (unit === "THOUSAND") {
    return formatNumberID(millionsValue * 1_000, 0);
  }
  return formatNumberID(millionsValue, decimalsForMillions);
}

export function getDisplayUnitLabel(unit: DisplayUnit): string {
  if (unit === "IDR") return "Rupiah Penuh (Rp)";
  if (unit === "THOUSAND") return "Ribuan Rupiah (Rp Rb)";
  return "Jutaan Rupiah (Rp Jt)";
}

export function formatCompactRupiah(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 0.5) return "-";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}${formatNumberID(abs / 1_000_000_000, 2)} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${formatNumberID(abs / 1_000_000, 1)} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}${formatNumberID(abs / 1_000, 0)} rb`;
  }
  return `${sign}${formatRupiah(abs)}`;
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "N/A";
  return `${formatNumberID(value * 100, decimals)}%`;
}
