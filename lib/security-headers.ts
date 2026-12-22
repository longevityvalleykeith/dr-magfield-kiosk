/**
 * Route-aware Class 2 Next.js security header builder for DR MAGfield Kiosk.
 * Preserves camera=(self), no-store, no-referrer, and noindex on /scan* while
 * enforcing CSP (frame-ancestors 'none'), X-Frame-Options, nosniff, and
 * microphone=() across all routes.
 */

export function isScanOrWellnessRoute(pathname: string): boolean {
  return (
    pathname === '/scan' ||
    pathname.startsWith('/scan/') ||
    pathname.startsWith('/api/wellness/')
  )
}

export function buildContentSecurityPolicy(
  nonce: string,
  pathname = '/',
): string {
  const isScan = pathname === '/scan' || pathname.startsWith('/scan/')
  const styleSrc = isScan
    ? "style-src 'self' 'unsafe-inline'"
    : "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com"
  const fontSrc = isScan
    ? "font-src 'self'"
    : "font-src 'self' https://fonts.gstatic.com"

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    styleSrc,
    fontSrc,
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
