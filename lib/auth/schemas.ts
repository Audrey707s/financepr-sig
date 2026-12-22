import { z } from "zod";

export const registerSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter.")
      .max(120, "Nama lengkap maksimal 120 karakter."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Format email tidak valid.")
      .max(254, "Email maksimal 254 karakter."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
    confirmation: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .strict()
  .refine((data) => data.password === data.confirmation, {
    message: "Konfirmasi kata sandi tidak sama.",
    path: ["confirmation"],
  });

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Format email tidak valid.").max(254),
    password: z.string().min(1, "Kata sandi wajib diisi.").max(128),
  })
  .strict();

export const resendConfirmationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Format email tidak valid.").max(254),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Format email tidak valid.").max(254),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Kata sandi baru minimal 8 karakter.")
      .max(128, "Kata sandi maksimal 128 karakter."),
    confirmation: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .strict()
  .refine((data) => data.password === data.confirmation, {
    message: "Konfirmasi kata sandi tidak sama.",
    path: ["confirmation"],
  });

export const adminUpdateUserSchema = z
  .object({
    userId: z.string().uuid("ID pengguna tidak valid."),
    role: z.enum(["SPECTATOR", "ACCOUNTING", "ADMIN"]).optional(),
    is_active: z.boolean().optional(),
    sendNotification: z.boolean().optional().default(true),
  })
  .strict()
  .refine((data) => data.role !== undefined || data.is_active !== undefined, {
    message: "Minimal role atau status aktif harus diubah.",
  });

export const adminResendNotificationSchema = z
  .object({
    userId: z.string().uuid("ID pengguna tidak valid."),
  })
  .strict();
