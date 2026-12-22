/**
 * Live built-server CSP vs served inline <script> verification for DR MAGfield Kiosk.
 * Starts `next start` against `.next`, fetches every page route, and verifies that
 * every executable inline <script> in the served HTML is permitted by that same
 * HTTP response's Content-Security-Policy header.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE_ROUTES = ['/', '/rabbit-cup', '/rabbit-cup/success', '/scan', '/scan/enroll']
const CAMERA_ALLOWED = new Set(['/scan', '/scan/enroll'])

function parseCspDirectives(cspHeader) {
  const directives = new Map()
  for (const part of cspHeader.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const [name, ...values] = trimmed.split(/\s+/)
    directives.set(name.toLowerCase(), values)
  }
  return directives
}

export function findBlockedInlineScripts(html, cspHeader) {
  const directives = parseCspDirectives(cspHeader)
  const effective = directives.get('script-src') ?? directives.get('default-src') ?? null
  const blocked = []

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let match
  let idx = 0
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] ?? ''
    if (/\bsrc\s*=/i.test(attrs)) continue
    const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i)
    const scriptType = (typeMatch?.[1] ?? '').trim().toLowerCase()
    if (scriptType === 'application/json' || scriptType === 'application/ld+json') {
      continue
    }

    idx += 1
    if (!effective) continue

    const nonceTokens = new Set(
      effective
        .filter((token) => /^'nonce-[^']+'$/i.test(token))
        .map((token) => token.slice("'nonce-".length, -1)),
    )
    const hasHash = effective.some((token) => /^'sha(256|384|512)-[^']+'$/i.test(token))
    const allowsUnsafeInlineWithoutNonceOrHash =
      effective.includes("'unsafe-inline'") && nonceTokens.size === 0 && !hasHash

    const attrNonceMatch = attrs.match(/\bnonce\s*=\s*["']([^"']+)["']/i)
    const attrNonce = attrNonceMatch?.[1] ?? ''

    const allowedByNonce = attrNonce.length > 0 && nonceTokens.has(attrNonce)
    if (!allowedByNonce && !allowsUnsafeInlineWithoutNonceOrHash) {
      blocked.push({
        index: idx,
        hasAttrNonce: attrNonce.length > 0,
        snippet: (match[2] ?? '').slice(0, 80),
      })
    }
  }
  return blocked
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })
}

async function waitForServer(baseUrl, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/`, { redirect: 'manual' })
      if (res.status >= 200 && res.status < 500) return
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`Timed out waiting for built Next server at ${baseUrl}`)
}

test('Live built server: every served route permits all its inline scripts under its own CSP and enforces J5 headers', async () => {
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const nextBin = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
  const logs = []
  const child = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => logs.push(chunk.toString('utf8')))
  child.stderr?.on('data', (chunk) => logs.push(chunk.toString('utf8')))

  try {
    await waitForServer(baseUrl)
    for (const route of PAGE_ROUTES) {
      const res = await fetch(`${baseUrl}${route}`, { redirect: 'manual' })
      assert.equal(res.status, 200, `expected 200 on ${route}, got ${res.status}; logs: ${logs.join('')}`)
      const html = await res.text()
      const csp = res.headers.get('content-security-policy') ?? ''
      assert.ok(csp.length > 0, `missing CSP on ${route}`)
      assert.match(csp, /\bframe-ancestors\s+'none'/, `missing frame-ancestors 'none' on ${route}`)
      assert.match(csp, /\bobject-src\s+'none'/, `missing object-src 'none' on ${route}`)
      assert.match(csp, /\bbase-uri\s+'self'/, `missing base-uri 'self' on ${route}`)
      assert.match(csp, /\bform-action\s+'self'/, `missing form-action 'self' on ${route}`)
      assert.equal(res.headers.get('x-frame-options'), 'DENY', `missing XFO DENY on ${route}`)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `missing nosniff on ${route}`)

      const pp = res.headers.get('permissions-policy') ?? ''
      assert.match(pp, /\bmicrophone=\(\)/, `missing microphone=() on ${route}`)
      if (CAMERA_ALLOWED.has(route)) {
        assert.match(pp, /\bcamera=\(self\)/, `missing camera=(self) on ${route}`)
        assert.equal(res.headers.get('cache-control'), 'no-store', `missing no-store on ${route}`)
        assert.equal(res.headers.get('referrer-policy'), 'no-referrer', `missing no-referrer on ${route}`)
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', `missing noindex on ${route}`)
      } else {
        assert.match(pp, /\bcamera=\(\)/, `missing camera=() on ${route}`)
        assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', `missing referrer-policy on ${route}`)
      }

      const blocked = findBlockedInlineScripts(html, csp)
      assert.deepEqual(
        blocked,
        [],
        `route ${route} served ${blocked.length} inline script(s) blocked by its own CSP (${csp}): ${JSON.stringify(blocked)}`,
      )
    }
  } finally {
    child.kill('SIGTERM')
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
})
