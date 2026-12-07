/**
 * Validates and normalizes an external URL, allowing only `http:` and `https:` protocols.
 * Prevents Stored XSS via `javascript:`, `data:`, `vbscript:`, or other unsafe URI schemes.
 */
export function sanitizeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
