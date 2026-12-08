/**
 * Where to send someone after sign-in. Only same-site paths are allowed: anything that a
 * browser could read as another host ("//evil.com", "/\evil.com", "/\t/evil.com") falls
 * back, so a sign-in link can't be used to bounce people to a look-alike site.
 */
export function safeRedirectPath(next: unknown, fallback = "/continue"): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  // Browsers treat "\" like "/" and drop tabs and newlines, so either can turn a path into a host.
  if (next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  const base = "https://nexora.invalid";
  try {
    const url = new URL(next, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
