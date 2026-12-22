/**
 * Route-aware Class 2 Next.js security header builder for DR MAGfield Kiosk.
 * - Pre-built static routes (/ , /rabbit-cup, /rabbit-cup/success) and non-/scan
 *   API routes receive the slim CSP (frame-ancestors 'none'; object-src 'none';
 *   base-uri 'self'; form-action 'self') with NO script-src/default-src so
 *   un-nonced Next.js static hydration scripts are never blocked.
 * - Dynamic /scan* routes receive per-request nonce CSP + 10-19 P3 font-src 'self'
 *   + camera=(self), no-store, no-referrer, and noindex, nofollow.
 */

export const SLIM_PREBUILT_CSP =
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"

export function isScanPageRoute(pathname: string): boolean {
  return pathname === '/scan' || pathname.startsWith('/scan/')
}

export function isScanOrWellnessRoute(pathname: string): boolean {
  return (
    isScanPageRoute(pathname) ||
    pathname.startsWith('/api/wellness/')
  )
}

export function buildContentSecurityPolicy(
  nonce: string,
  pathname = '/',
): string {
  if (!isScanPageRoute(pathname)) {
    return SLIM_PREBUILT_CSP
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self' https://*.longevityvalley.ai https://*.vercel.app",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function buildSecurityHeaders(
  pathname: string,
  nonce: string,
): Record<string, string> {
  const isScanPage = pathname === '/scan' || pathname.startsWith('/scan/')
  const isSensitive = isScanOrWellnessRoute(pathname)

  const headers: Record<string, string> = {
    'content-security-policy': buildContentSecurityPolicy(nonce, pathname),
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': isSensitive
      ? 'no-referrer'
      : 'strict-origin-when-cross-origin',
    'permissions-policy': isScanPage
      ? 'camera=(self), microphone=(), geolocation=()'
      : 'camera=(), microphone=(), geolocation=(), payment=()',
  }

  if (isSensitive) {
    headers['cache-control'] = 'no-store'
    headers['x-robots-tag'] = 'noindex, nofollow'
  }

  return headers
}
