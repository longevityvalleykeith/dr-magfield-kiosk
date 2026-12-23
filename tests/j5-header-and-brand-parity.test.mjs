/**
 * Headers and brand, checked on the built site without starting it.
 *
 * Headers: next.config.js is the only place they are set. When two of its rules set the same header for one
 * path, the last one wins, so these tests work out the effective result per path with the framework's own
 * route compiler. They do not read the config text. The same result is checked on a running server in
 * j5-live-csp-scripts.test.mjs.
 *
 * Brand: see OWN_BRAND in j5-site-rules.mjs for what the check can and cannot catch.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { DOORWAY_URL_CANON } from '../lib/standee.ts'
import { ADDRESS, EXPECTED, OWN_BRAND, PAGES, ROOT, brandErrors, headerErrors, inlineScripts, sourcePages } from './j5-site-rules.mjs'

const require = createRequire(import.meta.url)
const { default: loadCustomRoutes } = require('next/dist/lib/load-custom-routes.js')
const { buildCustomRoute } = require('next/dist/lib/build-custom-route.js')
const nextConfig = require('../next.config.js')

const MANIFEST = JSON.parse(readFileSync(join(ROOT, 'fe-parity-manifest.json'), 'utf8'))
const HOME_HTML = join(ROOT, '.next', 'server', 'app', 'index.html')
const homeHtml = () => {
  assert.ok(existsSync(HOME_HTML), 'expected built .next/server/app/index.html: run npm run build first')
  return readFileSync(HOME_HTML, 'utf8')
}

/** The headers `config` gives `pathname`: every matching rule in order, a later one replacing an earlier one. */
async function effectiveHeaders(pathname, config = nextConfig) {
  const { headers: rules } = await loadCustomRoutes(config)
  const out = {}
  for (const rule of rules) {
    if (!new RegExp(buildCustomRoute('header', rule).regex, 'i').test(pathname)) continue
    for (const { key, value } of rule.headers) out[key.toLowerCase()] = value
  }
  return out
}

const WELLNESS_ROUTES = readdirSync(join(ROOT, 'app', 'api', 'wellness')).map((name) => `/api/wellness/${name}`)
const PATHS = [
  ...Object.entries(PAGES),
  ['/no-such-page', 'site'],
  ['/scanner', 'site'], // starts like /scan but is not under it
  ['/api/no-such-route', 'site'],
  ['/api/wellness-other', 'site'],
  ['/scan/no-such-page', 'scan'],
  ['/scan/a/b', 'scan'],
  ['/api/wellness/no-such-route', 'wellnessApi'],
  ...WELLNESS_ROUTES.map((path) => [path, 'wellnessApi']),
]

test('1. The effective headers are right on every path', async () => {
  assert.ok(WELLNESS_ROUTES.length >= 5, `only ${WELLNESS_ROUTES.length} wellness routes found`)
  for (const [path, kind] of PATHS) {
    const headers = await effectiveHeaders(path)
    assert.deepEqual(headerErrors(path, kind, headers), [])
    if (kind === 'site') assert.equal(headers['cache-control'], undefined, `${path} must keep the framework's own caching`)
  }
})

test('2. Negative controls: rule order, each missing header and an added script rule are all caught', async () => {
  // The site-wide rule placed last would switch the camera off on /scan and put the wider referrer policy back.
  const rules = await nextConfig.headers()
  const siteWide = rules.filter((r) => r.source === '/:path*')
  assert.equal(siteWide.length, 1)
  const siteWideLast = { ...nextConfig, headers: async () => [...rules.filter((r) => r.source !== '/:path*'), ...siteWide] }
  const clobbered = headerErrors('/scan', 'scan', await effectiveHeaders('/scan', siteWideLast)).join('\n')
  assert.match(clobbered, /permissions-policy is "camera=\(\)/)
  assert.match(clobbered, /referrer-policy is "strict-origin-when-cross-origin"/)

  for (const kind of ['site', 'scan', 'wellnessApi']) {
    const path = { site: '/', scan: '/scan', wellnessApi: '/api/wellness/scan' }[kind]
    const good = await effectiveHeaders(path)
    for (const name of Object.keys(EXPECTED[kind]).filter((n) => EXPECTED[kind][n] !== null)) {
      const { [name]: _removed, ...rest } = good
      assert.equal(headerErrors(path, kind, rest).length, 1, `${path} without ${name}`)
    }
    const scripted = { ...good, 'content-security-policy': `script-src 'self'; ${good['content-security-policy']}` }
    assert.equal(headerErrors(path, kind, scripted).length, 1, `${path} with a script rule`)
  }
  assert.equal(headerErrors('/', 'site', { ...(await effectiveHeaders('/')), 'x-robots-tag': 'noindex' }).length, 1)
})

test('3. Nothing runs in front of the pages: no middleware in the source or in the build', () => {
  for (const dir of ['', 'src']) {
    for (const ext of ['ts', 'js', 'mjs', 'tsx', 'jsx']) assert.equal(existsSync(join(ROOT, dir, `middleware.${ext}`)), false, `${dir}/middleware.${ext}`)
  }
  const built = JSON.parse(readFileSync(join(ROOT, '.next', 'server', 'middleware-manifest.json'), 'utf8'))
  assert.deepEqual(Object.keys(built.middleware), [])
})

test('4. The prebuilt home names only DR MAGfield, points at its own address and carries the build stamp', () => {
  const html = homeHtml()
  assert.deepEqual(brandErrors(html), [])
  assert.match(html, /data-build="drm-standee/)
})

test('5. Negative controls (brand): another name in any one tag is caught', () => {
  const html = homeHtml()
  const other = 'Some Other Brand'
  const swapped = [html.replace(/(<title[^>]*>)[^<]*/i, `$1${other}`), html.replace(/(<title[^>]*>)[^<]*/i, `$1DR MAGfield | ${other}`)]
  for (const name of ['description', 'og:site_name', 'og:title', 'og:description', 'twitter:title', 'twitter:description', 'apple-mobile-web-app-title']) {
    swapped.push(html.replace(new RegExp(`(<meta (?:name|property)="${name}" content=")[^"]*`, 'i'), `$1${other}`))
  }
  swapped.push(html.replace('</body>', `<img src="/x.png" alt="${other}"></body>`))
  swapped.push(html.replace(/(<link rel="canonical" href=")[^"]*/i, '$1https://other.example/'))
  swapped.push(html.replace(/(<meta property="og:url" content=")[^"]*/i, '$1https://other.example/'))
  for (const [i, changed] of swapped.entries()) {
    assert.notEqual(changed, html, `control ${i} changed nothing`)
    assert.equal(brandErrors(changed).length, 1, `control ${i}: ${JSON.stringify(brandErrors(changed))}`)
  }
})

test('6. Image alt text in the source names only DR MAGfield', () => {
  // The one image is drawn by the browser after load, so its alt text is not in the served HTML.
  // Its text is the QR's address, and the default address is this site's own.
  const allowed = new Set(['{`QR code for ${DOORWAY_URL}`}'])
  assert.equal(new URL(DOORWAY_URL_CANON).origin, new URL(ADDRESS).origin)
  let images = 0
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) { walk(p); continue }
      if (!/\.(tsx|jsx)$/.test(name)) continue
      const src = readFileSync(p, 'utf8')
      const tags = (src.match(/<(?:img|Image)\b/g) ?? []).length
      const alts = [...src.matchAll(/\balt=(\{`[^`]*`\}|\{[^}]*\}|"[^"]*")/g)].map((m) => m[1])
      assert.equal(alts.length, tags, `${p}: ${tags} images, ${alts.length} alt texts`)
      for (const alt of alts) assert.ok(allowed.has(alt) || OWN_BRAND.test(alt.slice(1, -1)), `${p}: alt=${alt}`)
      images += tags
    }
  }
  walk(join(ROOT, 'app'))
  assert.ok(images >= 1, 'the QR image was not found, so this check looked at nothing')
})

test('7. The manifest says what the tests check', () => {
  const scanPages = Object.keys(PAGES).filter((p) => PAGES[p] === 'scan')
  assert.deepEqual(sourcePages(), Object.keys(PAGES).sort())
  assert.deepEqual([...MANIFEST.routes].sort(), Object.keys(PAGES).sort())
  assert.deepEqual([...MANIFEST.cameraAllowedRoutes].sort(), scanPages.sort())
  assert.equal(MANIFEST.approvedAddress, ADDRESS)
  assert.equal(MANIFEST.ownBrandPattern, OWN_BRAND.source)
  assert.equal(MANIFEST.headerAuthority, 'next.config.js')
})

test('8. The script check itself works: a policy with a nonce would block the prebuilt home', () => {
  const html = homeHtml()
  assert.ok(inlineScripts(html, "script-src 'self' 'nonce-abc'").blocked.length > 0)
  assert.deepEqual(inlineScripts(html, EXPECTED.site['content-security-policy']).blocked, [])
})

const TALK_OR_UNBUILT_RE =
  /\/api\/talk\b|api\/talk\.ts|talk\s+to\s+(?:ai|us|specialist)|live\s+voice|start\s+voice|\/checkout\b|\/voucher-wallet\b|\/order-again\b|elevenlabs|convai-widget/i

test('9. Zero /api/talk, unbuilt commerce, 3rd-party fonts, or microphone audio capture; public repo zero-leak', () => {
  assert.equal(existsSync(join(ROOT, 'app', 'api', 'talk')), false)
  const layoutSrc = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8')
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(layoutSrc), false)
  const kioskSrc = readFileSync(join(ROOT, 'app', 'scan', 'Kiosk.tsx'), 'utf8')
  assert.match(kioskSrc, /getUserMedia\(\{\s*audio:\s*false\b/)
  assert.equal(TALK_OR_UNBUILT_RE.test(homeHtml()), false)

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
