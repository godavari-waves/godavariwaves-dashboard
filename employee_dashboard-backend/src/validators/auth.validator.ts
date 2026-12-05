import { z } from 'zod';

export const AUTH_EMAIL_ERRORS = {
  REQUIRED: 'Email is required.',
  NO_SPACES: 'Email cannot contain spaces.',
  MISSING_AT_OR_DOMAIN: "Email must contain '@' and a valid domain.",
  INVALID_FORMAT: 'Please enter a valid email address.',
} as const;

export const AUTH_PASSWORD_ERRORS = {
  REQUIRED: 'Password is required.',
  NO_SPACES: 'Password cannot contain spaces.',
  MIN_LENGTH: 'Password must contain at least 6 characters.',
  UPPERCASE: 'Password must include at least one uppercase letter.',
  LOWERCASE: 'Password must include at least one lowercase letter.',
  DIGIT: 'Password must include at least one numeric digit.',
  SPECIAL_CHAR: 'Password must include at least one special character.',
} as const;

export function validateLoginEmail(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string' || rawEmail.length === 0) {
    return AUTH_EMAIL_ERRORS.REQUIRED;
  }
  if (/\s/.test(rawEmail)) {
    return AUTH_EMAIL_ERRORS.NO_SPACES;
  }
  if (!rawEmail.includes('@')) {
    return AUTH_EMAIL_ERRORS.MISSING_AT_OR_DOMAIN;
  }
  const parts = rawEmail.split('@');
  if (parts.length !== 2) {
    return AUTH_EMAIL_ERRORS.INVALID_FORMAT;
  }
  const [local, domain] = parts;
  if (!local) {
    return AUTH_EMAIL_ERRORS.INVALID_FORMAT;
  }
  if (
    !domain ||
    !/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(domain) ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return AUTH_EMAIL_ERRORS.MISSING_AT_OR_DOMAIN;
  }
  if (
    !/^[a-zA-Z0-9._%+-]+$/.test(local) ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..')
  ) {
    return AUTH_EMAIL_ERRORS.INVALID_FORMAT;
  }
  return null;
}

export function validateLoginPassword(rawPassword: unknown): string | null {
  return validatePasswordStrength(rawPassword, 6);
}

export function validateAdminPassword(rawPassword: unknown): string | null {
  return validatePasswordStrength(rawPassword, 6);
}

export function validateStandardPassword(rawPassword: unknown): string | null {
  return validatePasswordStrength(rawPassword, 8);
}

function validatePasswordStrength(rawPassword: unknown, minimumLength: number): string | null {
  if (typeof rawPassword !== 'string' || rawPassword.length === 0) {
    return AUTH_PASSWORD_ERRORS.REQUIRED;
  }
  if (/\s/.test(rawPassword)) {
    return AUTH_PASSWORD_ERRORS.NO_SPACES;
  }
  if (rawPassword.length < minimumLength) {
    return `Password must contain at least ${minimumLength} characters.`;
  }
  if (!/[A-Z]/.test(rawPassword)) {
    return AUTH_PASSWORD_ERRORS.UPPERCASE;
  }
  if (!/[a-z]/.test(rawPassword)) {
    return AUTH_PASSWORD_ERRORS.LOWERCASE;
  }
  if (!/[0-9]/.test(rawPassword)) {
    return AUTH_PASSWORD_ERRORS.DIGIT;
  }
  if (!/[^A-Za-z0-9\s]/.test(rawPassword)) {
    return AUTH_PASSWORD_ERRORS.SPECIAL_CHAR;
  }
  return null;
}

export function validateAdminEmail(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string' || rawEmail.trim().length === 0 || /\s/.test(rawEmail)) {
    return 'Enter a valid company email address ending in .com.';
  }
  const email = rawEmail.trim();
  if (validateLoginEmail(email)) {
    return 'Enter a valid company email address ending in .com.';
  }
  const domain = email.split('@')[1];
  if (!domain.toLowerCase().endsWith('.com')) {
    return 'Company email must end in .com.';
  }
  return null;
}

export const loginSchema = z
  .object({
    email: z.unknown().optional(),
    password: z.unknown().optional(),
    portal: z.enum(['admin', 'employee']).optional(),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    const emailErr = validateLoginEmail(data.email);
    if (emailErr) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['email'], message: emailErr });
    }
    const passErr = validateLoginPassword(data.password);
    if (passErr) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: passErr });
    }
  });
