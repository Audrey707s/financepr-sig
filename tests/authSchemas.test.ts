import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  registerSchema,
  loginSchema,
  adminUpdateUserSchema,
  adminResendNotificationSchema,
  resetPasswordSchema,
} from "../lib/auth/schemas";
import {
  isRoleEmailConfigured,
  sendRoleAssignedEmail,
  getRoleLabel,
} from "../lib/email/roleNotification";

describe("AEMS-aligned Auth & Role Validation Schemas", () => {
  it("accepts valid registration payload and normalizes email", () => {
    const res = registerSchema.safeParse({
      full_name: "  Huda Akuntansi  ",
      email: "  HUDA.SIG@Example.COM ",
      password: "PasswordKu123",
      confirmation: "PasswordKu123",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.full_name).toBe("Huda Akuntansi");
      expect(res.data.email).toBe("huda.sig@example.com");
    }
  });

  it("rejects mismatched password confirmation, short password, and extra fields (strict)", () => {
    const mismatch = registerSchema.safeParse({
      full_name: "Budi",
      email: "budi@example.com",
      password: "PasswordKu123",
      confirmation: "BedaBanget123",
    });
    expect(mismatch.success).toBe(false);

    const shortPw = registerSchema.safeParse({
      full_name: "Budi",
      email: "budi@example.com",
      password: "1234567",
      confirmation: "1234567",
    });
    expect(shortPw.success).toBe(false);

    // Prevent self-assigning role during registration
    const privilegeEscalation = registerSchema.safeParse({
      full_name: "Budi",
      email: "budi@example.com",
      password: "PasswordKu123",
      confirmation: "PasswordKu123",
      role: "ADMIN",
    });
    expect(privilegeEscalation.success).toBe(false);
  });

  it("validates login and reset password schemas", () => {
    expect(
      loginSchema.safeParse({ email: "admin@sig.id", password: "secret" }).success
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        password: "NewPassword123",
        confirmation: "NewPassword123",
      }).success
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        password: "NewPassword123",
        confirmation: "Mismatch",
      }).success
    ).toBe(false);
  });

  it("validates adminUpdateUserSchema strictly", () => {
    const validId = "550e8400-e29b-41d4-a716-446655440000";

    const ok = adminUpdateUserSchema.safeParse({
      userId: validId,
      role: "ACCOUNTING",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.sendNotification).toBe(true);
    }

    const emptyUpdate = adminUpdateUserSchema.safeParse({
      userId: validId,
    });
    expect(emptyUpdate.success).toBe(false);

    const invalidRole = adminUpdateUserSchema.safeParse({
      userId: validId,
      role: "SUPERADMIN",
    });
    expect(invalidRole.success).toBe(false);

    expect(
      adminResendNotificationSchema.safeParse({ userId: validId }).success
    ).toBe(true);
    expect(
      adminResendNotificationSchema.safeParse({ userId: "not-a-uuid" }).success
    ).toBe(false);
  });
});

describe("Role Assignment Email Helper", () => {
  const originalUser = process.env.GMAIL_USER;
  const originalPass = process.env.GMAIL_APP_PASSWORD;

  beforeEach(() => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
  });

  afterEach(() => {
    if (originalUser !== undefined) process.env.GMAIL_USER = originalUser;
    else delete process.env.GMAIL_USER;
    if (originalPass !== undefined) process.env.GMAIL_APP_PASSWORD = originalPass;
    else delete process.env.GMAIL_APP_PASSWORD;
  });

  it("reports unconfigured gracefully when GMAIL_USER / GMAIL_APP_PASSWORD are unset", async () => {
    expect(isRoleEmailConfigured()).toBe(false);

    const result = await sendRoleAssignedEmail({
      recipientEmail: "user@example.com",
      recipientName: "Staf Keuangan",
      assignedRole: "ACCOUNTING",
      assignedByName: "Admin FinancePR",
      loginUrl: "http://localhost:3000/login",
    });

    expect(result.sent).toBe(false);
    expect(result.configured).toBe(false);
    expect(result.error).toContain("GMAIL_USER");
  });

  it("recognizes valid Gmail SMTP configuration and formats role labels", () => {
    process.env.GMAIL_USER = "sender@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
    expect(isRoleEmailConfigured()).toBe(true);
    expect(getRoleLabel("ADMIN")).toContain("Admin");
    expect(getRoleLabel("ACCOUNTING")).toContain("Accounting");
    expect(getRoleLabel("SPECTATOR")).toContain("Spectator");
  });
});
