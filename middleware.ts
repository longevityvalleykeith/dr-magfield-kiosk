import { NextResponse, type NextRequest } from 'next/server'
import { buildSecurityHeaders, isScanPageRoute } from '@/lib/security-headers'

function generateNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const nonce = generateNonce()
  const securityHeaders = buildSecurityHeaders(pathname, nonce)

  const requestHeaders = new Headers(request.headers)
  if (isScanPageRoute(pathname)) {
    requestHeaders.set('x-nonce', nonce)
    requestHeaders.set('content-security-policy', securityHeaders['content-security-policy'])
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  for (const [key, value] of Object.entries(securityHeaders)) {
    response.headers.set(key, value)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
