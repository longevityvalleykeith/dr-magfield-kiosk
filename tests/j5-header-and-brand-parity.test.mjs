/**
 * J5 Header, Brand Metadata Parity, Route-Aware Camera, Zero-Font P3, and
 * Public-Repo Zero-Leak Tests for DR MAGfield Kiosk.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSecurityHeaders } from '../lib/security-headers.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = JSON.parse(readFileSync(join(ROOT, 'fe-parity-manifest.json'), 'utf8'))
const APPROVED_ADDRESS = MANIFEST.approvedAddress
const ROUTES = MANIFEST.routes

const OWN_BRAND_RE = /^DR MAGfield$/
const FOREIGN_OR_TAGLINE_RE =
  /\bBMW\s+Wellness\b|美康养身|美康养生|\bPing\s+Care\b|Experience Lounge|Turn Pain into Pure Performance|Bio-Energetic/i
const TALK_OR_UNBUILT_RE =
  /\/api\/talk\b|api\/talk\.ts|talk\s+to\s+(?:ai|us|specialist)|live\s+voice|start\s+voice|\/checkout\b|\/voucher-wallet\b|\/order-again\b|elevenlabs|convai-widget/i

function validateHeaders(route, headers) {
  const errors = []
  const csp = headers['content-security-policy'] ?? ''
  if (!csp) errors.push(`missing CSP on ${route}`)
  if (!/\bframe-ancestors\s+'none'/.test(csp)) errors.push(`missing frame-ancestors 'none' on ${route}`)
  if (!/\bobject-src\s+'none'/.test(csp)) errors.push(`missing object-src 'none' on ${route}`)
  if (!/\bbase-uri\s+'self'/.test(csp)) errors.push(`missing base-uri 'self' on ${route}`)
  if (!/\bform-action\s+'self'/.test(csp)) errors.push(`missing form-action 'self' on ${route}`)
  if (/unsafe-eval/.test(csp)) errors.push(`forbidden unsafe-eval on ${route}`)
  const isDynamicScan = (MANIFEST.dynamicRoutes ?? []).includes(route)
  if (isDynamicScan) {
    if (!/script-src\s+'self'\s+'nonce-[^';]+/.test(csp)) errors.push(`missing nonce script-src on ${route}`)
  } else {
    if (/\bscript-src\b|\bdefault-src\b/i.test(csp)) {
      errors.push(`prebuilt static route ${route} must not set script-src or default-src`)
    }
  }
  if (headers['x-frame-options'] !== 'DENY') errors.push(`missing XFO DENY on ${route}`)
  if (headers['x-content-type-options'] !== 'nosniff') errors.push(`missing nosniff on ${route}`)
  const pp = headers['permissions-policy'] ?? ''
  if (!/\bmicrophone=\(\)/.test(pp)) errors.push(`missing microphone=() on ${route}`)
  const expectsCameraSelf = MANIFEST.cameraAllowedRoutes.includes(route)
  if (expectsCameraSelf && !/\bcamera=\(self\)/.test(pp)) {
    errors.push(`expected camera=(self) on ${route}`)
  }
  if (!expectsCameraSelf && !/\bcamera=\(\)/.test(pp)) {
    errors.push(`expected camera=() on ${route}`)
  }
  if (MANIFEST.noThirdPartyFontsRoutes.includes(route)) {
    if (!/\bfont-src\s+'self'(?:;|$)/.test(csp)) {
      errors.push(`10-19 P3 requires font-src 'self' on ${route}`)
    }
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(csp)) {
      errors.push(`10-19 P3 forbids 3rd-party font origins in CSP on ${route}`)
    }
  }
  return errors
}

function parseBuiltMeta(html) {
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i)
  const canonicalMatch = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/i)
  const ogUrlMatch = html.match(/<meta[^>]*property="og:url"[^>]*content="([^"]*)"/i)
  const ogSiteNameMatch = html.match(/<meta[^>]*property="og:site_name"[^>]*content="([^"]*)"/i)
  const ogTitleMatch = html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i)
  const twTitleMatch = html.match(/<meta[^>]*name="twitter:title"[^>]*content="([^"]*)"/i)
  const descMatch = html.match(/<meta[^>]*name="description"[^>]*content="([^"]*)"/i)
  const ogDescMatch = html.match(/<meta[^>]*property="og:description"[^>]*content="([^"]*)"/i)
  const twDescMatch = html.match(/<meta[^>]*name="twitter:description"[^>]*content="([^"]*)"/i)
  return {
    title: (titleMatch?.[1] ?? '').trim(),
    canonical: canonicalMatch?.[1] ?? '',
    ogUrl: ogUrlMatch?.[1] ?? '',
    ogSiteName: (ogSiteNameMatch?.[1] ?? '').trim(),
    ogTitle: (ogTitleMatch?.[1] ?? '').trim(),
    twitterTitle: (twTitleMatch?.[1] ?? '').trim(),
    description: (descMatch?.[1] ?? '').trim(),
    ogDescription: (ogDescMatch?.[1] ?? '').trim(),
    twitterDescription: (twDescMatch?.[1] ?? '').trim(),
  }
}

function validateMetadata(meta, renderedTitle = meta.title) {
  const errors = []
  for (const [k, v] of [
    ['<title>', meta.title],
    ['rendered document.title', renderedTitle],
    ['og:site_name', meta.ogSiteName],
    ['og:title', meta.ogTitle],
    ['twitter:title', meta.twitterTitle],
    ['description', meta.description],
    ['og:description', meta.ogDescription],
    ['twitter:description', meta.twitterDescription],
  ]) {
    if (!OWN_BRAND_RE.test(v) || FOREIGN_OR_TAGLINE_RE.test(v)) {
      errors.push(`${k} failed own-brand check: ${JSON.stringify(v)}`)
    }
  }
  if (!meta.canonical || new URL(meta.canonical).href !== new URL(APPROVED_ADDRESS).href) {
    errors.push(`canonical mismatch: ${meta.canonical}`)
  }
  if (!meta.ogUrl || new URL(meta.ogUrl).href !== new URL(APPROVED_ADDRESS).href) {
    errors.push(`og:url mismatch: ${meta.ogUrl}`)
  }
  return errors
}

test('1. Healthy control: runtime headers, route-aware camera, prerendered HTML metadata, and EV-14 pass', () => {
  for (const route of ROUTES) {
    const h = buildSecurityHeaders(route, 'testnonce123')
    assert.deepEqual(validateHeaders(route, h), [])
  }
  const homeHtmlPath = join(ROOT, '.next', 'server', 'app', 'index.html')
  assert.ok(existsSync(homeHtmlPath), 'expected built .next/server/app/index.html — run npm run build first')
  const homeHtml = readFileSync(homeHtmlPath, 'utf8')
  const meta = parseBuiltMeta(homeHtml)
  assert.deepEqual(validateMetadata(meta), [])
  assert.match(homeHtml, /data-build="drm-standee/)
})

test('2a. Negative control (raw HTML): mixing <title> alone with healthy headers FAILS', () => {
  assert.deepEqual(validateHeaders('/', buildSecurityHeaders('/', 'testnonce123')), [])
  const homeHtml = readFileSync(join(ROOT, '.next', 'server', 'app', 'index.html'), 'utf8')
  const mutatedHtml = homeHtml.replace(/<title[^>]*>[^<]*<\/title>/i, '<title>DR MAGfield — Experience Lounge</title>')
  const errs = validateMetadata(parseBuiltMeta(mutatedHtml), 'DR MAGfield')
  assert.equal(errs.length, 1)
  assert.match(errs[0], /<title> failed own-brand check/)
})

test('2b. Negative control (rendered DOM): mutating runtime document.title alone FAILS', () => {
  const homeHtml = readFileSync(join(ROOT, '.next', 'server', 'app', 'index.html'), 'utf8')
  const meta = parseBuiltMeta(homeHtml)
  const errs = validateMetadata(meta, 'BMW Wellness | DR MAGfield')
  assert.equal(errs.length, 1)
  assert.match(errs[0], /rendered document\.title failed own-brand check/)
})

test('3. Negative controls (headers): removing any required header or inverting /scan camera policy FAILS', () => {
  const rootH = buildSecurityHeaders('/', 'testnonce123')
  const noCsp = { ...rootH }; delete noCsp['content-security-policy']
  assert.ok(validateHeaders('/', noCsp).some((e) => /missing CSP/.test(e)))

  const noFrameAnc = { ...rootH, 'content-security-policy': rootH['content-security-policy'].replace(/(^|;\s*)frame-ancestors\s+'none'(;|$)/, '$2') }
  assert.ok(validateHeaders('/', noFrameAnc).some((e) => /frame-ancestors 'none'/.test(e)))

  const noXfo = { ...rootH }; delete noXfo['x-frame-options']
  assert.ok(validateHeaders('/', noXfo).some((e) => /missing XFO DENY/.test(e)))

  const noNosniff = { ...rootH }; delete noNosniff['x-content-type-options']
  assert.ok(validateHeaders('/', noNosniff).some((e) => /missing nosniff/.test(e)))

  const noMicDeny = { ...rootH, 'permissions-policy': 'camera=(), geolocation=(), payment=()' }
  assert.ok(validateHeaders('/', noMicDeny).some((e) => /missing microphone=\(\)/.test(e)))

  const clobberedScan = { ...buildSecurityHeaders('/scan', 'testnonce123'), 'permissions-policy': 'camera=(), microphone=(), geolocation=()' }
  assert.ok(validateHeaders('/scan', clobberedScan).some((e) => /expected camera=\(self\)/.test(e)))

  const blockingStaticScript = { ...rootH, 'content-security-policy': `script-src 'self'; ${rootH['content-security-policy']}` }
  assert.ok(validateHeaders('/', blockingStaticScript).some((e) => /must not set script-src/.test(e)))
})

test('4. Restored controls pass cleanly across all routes', () => {
  for (const route of ROUTES) {
    assert.deepEqual(validateHeaders(route, buildSecurityHeaders(route, 'restorednonce')), [])
  }
  const homeHtml = readFileSync(join(ROOT, '.next', 'server', 'app', 'index.html'), 'utf8')
  assert.deepEqual(validateMetadata(parseBuiltMeta(homeHtml), 'DR MAGfield'), [])
})

test('5. Zero /api/talk, unbuilt commerce, 3rd-party fonts, or microphone audio capture; public repo zero-leak', () => {
  assert.equal(existsSync(join(ROOT, 'app', 'api', 'talk')), false)
  const layoutSrc = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8')
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(layoutSrc), false)
  const kioskSrc = readFileSync(join(ROOT, 'app', 'scan', 'Kiosk.tsx'), 'utf8')
  assert.match(kioskSrc, /getUserMedia\(\{\s*audio:\s*false\b/)

  const homeHtml = readFileSync(join(ROOT, '.next', 'server', 'app', 'index.html'), 'utf8')
  assert.equal(TALK_OR_UNBUILT_RE.test(homeHtml), false)

  const forbiddenPublic = [
    /\bgh[ops]_[A-Za-z0-9]{10,}/,
    /\b[CUWBT]0[0-9A-Z]{7,}\b/,
    /\/Users\/[a-z]+\//i,
  ]
  const checkDirs = ['lib', 'app', 'tests', '.github']
  for (const dir of checkDirs) {
    const stack = [join(ROOT, dir)]
    while (stack.length) {
      const cur = stack.pop()
      for (const name of readdirSync(cur)) {
        const p = join(cur, name)
        if (statSync(p).isDirectory()) stack.push(p)
        else if (/\.(ts|tsx|mjs|yml|json)$/.test(name)) {
          const content = readFileSync(p, 'utf8')
          for (const pat of forbiddenPublic) {
            assert.equal(pat.test(content), false, `public-repo forbidden pattern ${pat} in ${p}`)
          }
        }
      }
    }
  }
})
