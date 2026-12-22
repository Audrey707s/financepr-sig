# FinancePR (Versi R.02)

Sistem Penyusunan **Prognosa** dan **RKAP** berbasis **Next.js (App Router, TypeScript, Tailwind CSS)**, **Supabase (PostgreSQL + RLS + Auth + Storage)**, **`@tanstack/react-table`**, dan **`exceljs`**.

## 1. Setup Database Supabase (`financepr-sig`)

1. Buka Dashboard Supabase untuk project **`financepr-sig`**.
2. Jalankan file migrasi secara berurutan di **SQL Editor** (atau via Supabase CLI `supabase db push`):
   - `supabase/migrations/0001_initial_schema.sql` — Skema tabel Blueprint R.02, trigger profil (`SPECTATOR` default), dan **Row Level Security (RLS)** untuk 3 role (`SPECTATOR`, `ACCOUNTING`, `ADMIN`) serta penguncian skenario `FINAL`.
   - `supabase/migrations/0002_storage_buckets.sql` — Bucket Storage privat `imports` dan `exports` beserta RLS.
   - `supabase/migrations/0003_seed_financepr_data.sql` — Master COA 8-digit, skenario Prognosa 2026 & RKAP 2027, fasilitas SHL/NP, modul aset, dan asumsi awal.
3. Salin `.env.example` menjadi `.env.local` dan isi kredensial dari **Project Settings → API** pada `financepr-sig`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_SERVICE_ROLE_KEY=...
   ```

## 2. Menjalankan Secara Lokal

```bash
npm install
npm test
npm run typecheck
npm run dev
```

Buka `http://localhost:3000`. Jika `.env.local` belum diisi, aplikasi berjalan dalam **Mode Pratinjau Lokal** lengkap dengan simulasi perpindahan role (`Admin`, `Accounting`, `Spectator`) dan seluruh fitur kalkulasi serta export `.xlsx`.
