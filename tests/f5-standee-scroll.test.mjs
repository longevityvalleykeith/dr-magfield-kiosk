/**
 * F5 — Lounge standee (/) must allow vertical scrolling on portrait / compact screens
 * so the primary WhatsApp button stays reachable instead of clipped below 100% height.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const GLOBALS_CSS = join(ROOT, 'app', 'globals.css')
const STANDEE_CSS = join(ROOT, 'app', 'standee.module.css')

function extractRuleBody(css, selectorPattern) {
  const match = css.match(new RegExp(`${selectorPattern}\\s*\\{([^}]*)\\}`, 'm'))
  assert.ok(match, `expected CSS rule matching ${selectorPattern}`)
  return match[1]
}

test('F5: html, body in app/globals.css allows vertical scrolling and does not clip at height: 100%', () => {
  const css = readFileSync(GLOBALS_CSS, 'utf8')
  const htmlBodyRule = extractRuleBody(css, 'html,\\s*body')

  assert.equal(/\boverflow\s*:\s*hidden\b/.test(htmlBodyRule), false, 'html, body must not set overflow: hidden')
  assert.equal(/\boverflow-y\s*:\s*hidden\b/.test(htmlBodyRule), false, 'html, body must not set overflow-y: hidden')
  assert.equal(/(?:^|[;\s])height\s*:\s*100%/.test(htmlBodyRule), false, 'html, body must not lock height: 100%')
  assert.match(htmlBodyRule, /\bmin-height\s*:\s*100%/, 'html, body should use min-height: 100%')
  assert.match(htmlBodyRule, /\boverflow-y\s*:\s*(auto|scroll)\b/, 'html, body must permit vertical scroll')
})

test('F5: .standee preserves min-height: 100dvh and permits vertical scroll', () => {
  const css = readFileSync(STANDEE_CSS, 'utf8')
  const standeeRule = extractRuleBody(css, '\\.standee')

  assert.match(standeeRule, /\bmin-height\s*:\s*100dvh\b/)
  assert.equal(/\boverflow(?:-y)?\s*:\s*hidden\b/.test(standeeRule), false)
})
