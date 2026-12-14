// Client-side checks that mirror the API's rules (server/src/controllers/auth.controller.ts), so most
// mistakes are caught before a request; the server still validates everything.
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailError(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'Enter your email address.';
  if (value.length > 254 || !EMAIL_RE.test(value)) return 'Enter a valid email address.';
}

export function newPasswordError(password: string): string | undefined {
  if (!password) return 'Choose a password.';
  if (password.length < 8) return 'Use at least 8 characters.';
  // bcrypt on the server reads 72 bytes; the server also refuses common passwords and ones containing the email
  if (new TextEncoder().encode(password).length > 72) return 'Use 72 bytes or fewer (about 72 plain characters).';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Use at least one letter and one number.';
}
