/**
 * What this site must serve, written out once for the header and brand tests beside this file.
 *
 * The values are literals, not read from next.config.js, so a wrong rule there shows up as a difference.
 */
import { readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ADDRESS = 'https://dr-magfield-kiosk-krpm.vercel.app/'

// ── Headers ──────────────────────────────────────────────────────────
/** No script-src or default-src on purpose: the prebuilt pages start with inline scripts, and nothing here may block one. */
const CONTENT_POLICY = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"

const SITE = {
  'content-security-policy': CONTENT_POLICY,
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'x-robots-tag': null, // must be absent: the public pages stay in search
}
const WELLNESS_API = {
  ...SITE,
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
}
/** The only paths allowed the camera. The microphone stays off here too. */
const SCAN = { ...WELLNESS_API, 'permissions-policy': 'camera=(self), microphone=(), geolocation=()' }

export const EXPECTED = { site: SITE, scan: SCAN, wellnessApi: WELLNESS_API }

/** Every page of the site and the rule set it must get. Compared with the source tree, so a new page fails until it is listed. */
export const PAGES = {
  '/': 'site',
  '/rabbit-cup': 'site',
  '/rabbit-cup/success': 'site',
  '/scan': 'scan',
  '/scan/enroll': 'scan',
}

/** The pages under app/, as routes. A dynamic segment comes out as `[name]`, which PAGES cannot match, so it fails too. */
export function sourcePages() {
  const out = []
  const walk = (dir, route) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p, /^\(.*\)$/.test(name) ? route : `${route}/${name}`)
      else if (/^page\.(tsx|ts|jsx|js)$/.test(name)) out.push(route || '/')
    }
  }
  walk(join(ROOT, 'app'), '')
  return out.sort()
}

/** Every difference between what a path must carry and `headers` (lower-case names). Empty means correct. */
export function headerErrors(path, kind, headers) {
  const errors = []
  for (const [name, want] of Object.entries(EXPECTED[kind])) {
    const got = headers[name] ?? null
    // The framework puts its own words next to no-store on some pages, so only that word is required.
    const ok = name === 'cache-control' ? (got ?? '').split(',').some((v) => v.trim() === 'no-store') : got === want
    if (!ok) errors.push(`${path}: ${name} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`)
  }
  return errors
}

// ── Inline scripts ───────────────────────────────────────────────────
/** The executable inline scripts in `html`, and those `policy` would block. */
export function inlineScripts(html, policy) {
  const directives = new Map()
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/)
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), values)
  }
  const rule = directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src') ?? null
  const nonces = new Set((rule ?? []).filter((v) => /^'nonce-.+'$/i.test(v)).map((v) => v.slice("'nonce-".length, -1)))
  const hasHash = (rule ?? []).some((v) => /^'sha(256|384|512)-/i.test(v))
  const openToInline = rule === null || (rule.includes("'unsafe-inline'") && nonces.size === 0 && !hasHash)

  let count = 0
  const blocked = []
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(attrs)) continue
    const type = (attrs.match(/\btype\s*=\s*["']([^"']*)["']/i)?.[1] ?? '').trim().toLowerCase()
    if (type === 'application/json' || type === 'application/ld+json') continue
    count += 1
    const nonce = attrs.match(/\bnonce\s*=\s*["']([^"']+)["']/i)?.[1]
    if (!openToInline && !(nonce && nonces.has(nonce))) blocked.push(body.slice(0, 80))
  }
  return { count, blocked }
}

// ── Brand ────────────────────────────────────────────────────────────
/**
 * The only text the brand-bearing tags may hold: the brand alone, or the brand and one of the page labels
 * listed here. It is an allowlist. No other name is written down, because this repository is public.
 *
 * It catches: any other text at all, so any other name, in a <title>, a description, an og: or twitter:
 * title or description, the site or app name, or an image's alt text, as served in the HTML of every page.
 * It cannot catch: a name in the visible text of a page, a name inside a picture, text the browser puts in
 * after the page loads, a value set by the deployment's own settings (such as the QR address), or a name that
 * somebody adds to this list. Those need a person to look.
 */
export const OWN_BRAND = /^DR MAGfield(?: — (?:Wellness check|Set up this tablet))?$/
const OWN_ALT = /^(?:|DR MAGfield|QR code for https:\/\/dr-magfield-kiosk-krpm\.vercel\.app\/\S*)$/

const REQUIRED_TAGS = ['description', 'og:site_name', 'og:title', 'og:description', 'twitter:title', 'twitter:description']
const OTHER_BRAND_TAGS = ['application-name', 'apple-mobile-web-app-title', 'author', 'creator', 'publisher', 'keywords', 'og:image:alt', 'twitter:image:alt']

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1] ?? null

export function brandErrors(html) {
  const errors = []
  const check = (what, value) => { if (!OWN_BRAND.test(value)) errors.push(`${what} is ${JSON.stringify(value)}`) }

  const titles = [...html.matchAll(/<title[^>]*>([^<]*)<\/title>/gi)].map((m) => m[1])
  if (titles.length === 0) errors.push('<title> is missing')
  for (const t of titles) check('<title>', t)

  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => [attr(tag, 'property') ?? attr(tag, 'name'), attr(tag, 'content') ?? ''])
  for (const name of REQUIRED_TAGS) if (!metas.some(([n]) => n === name)) errors.push(`${name} is missing`)
  for (const [name, content] of metas) if (REQUIRED_TAGS.includes(name) || OTHER_BRAND_TAGS.includes(name)) check(name, content)

  for (const [img] of html.matchAll(/<img\b[^>]*>/gi)) {
    const alt = attr(img, 'alt')
    if (alt === null || !OWN_ALT.test(alt)) errors.push(`image alt is ${JSON.stringify(alt)}`)
  }

  const canonical = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag).filter((tag) => attr(tag, 'rel') === 'canonical').map((tag) => attr(tag, 'href'))
  const ogUrl = metas.filter(([n]) => n === 'og:url').map(([, content]) => content)
  for (const [what, urls] of [['canonical', canonical], ['og:url', ogUrl]]) {
    if (urls.length !== 1 || !URL.canParse(urls[0]) || new URL(urls[0]).href !== ADDRESS) errors.push(`${what} is ${JSON.stringify(urls)}`)
  }
  return errors
}
