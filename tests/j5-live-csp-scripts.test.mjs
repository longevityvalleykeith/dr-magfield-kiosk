/**
 * Headers, brand and inline scripts, checked on the running built site.
 *
 * Starts `next start` against `.next` with no settings at all, so the wellness check is off and no outside
 * service can be called. Then asks for every page in app/, unknown addresses, and one wellness API address.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { PAGES, ROOT, brandErrors, headerErrors, inlineScripts, sourcePages } from './j5-site-rules.mjs'

let baseUrl = ''
let child = null
const logs = []

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })
}

async function waitForServer(timeoutMs = 20_000) {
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
  throw new Error(`Timed out waiting for the built server at ${baseUrl}; logs: ${logs.join('')}`)
}

before(async () => {
  const port = await getFreePort()
  baseUrl = `http://127.0.0.1:${port}`
  const nextBin = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
  child = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => logs.push(chunk.toString('utf8')))
  child.stderr?.on('data', (chunk) => logs.push(chunk.toString('utf8')))
  await waitForServer()
})

after(async () => {
  if (!child || child.exitCode !== null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve() }, 3000)
    child.once('exit', () => { clearTimeout(timer); resolve() })
  })
})

const get = (path) => fetch(`${baseUrl}${path}`, { redirect: 'manual' })

/** Headers as expected, and no executable inline script blocked by the policy served with it. */
async function checkHtml(path, kind, status) {
  const res = await get(path)
  assert.equal(res.status, status, `${path}; logs: ${logs.join('')}`)
  assert.deepEqual(headerErrors(path, kind, Object.fromEntries(res.headers)), [])
  const html = await res.text()
  const { count, blocked } = inlineScripts(html, res.headers.get('content-security-policy') ?? '')
  assert.ok(count > 0, `${path} has no inline script, so the script check looked at nothing`)
  assert.deepEqual(blocked, [], `${path} serves inline scripts that its own policy blocks`)
  return html
}

test('Live: the list of pages is the list in app/', () => {
  assert.deepEqual(sourcePages(), Object.keys(PAGES).sort())
})

for (const [path, kind] of Object.entries(PAGES)) {
  test(`Live: ${path} carries its headers, runs its scripts and names only DR MAGfield`, async () => {
    const html = await checkHtml(path, kind, 200)
    assert.deepEqual(brandErrors(html), [], path)
    if (kind === 'scan') assert.doesNotMatch(html, /fonts\.(?:googleapis|gstatic)\.com/, `${path} must load no third-party font`)
  })
}

for (const [path, kind] of [['/no-such-page', 'site'], ['/api/no-such-route', 'site'], ['/scan/no-such-page', 'scan']]) {
  test(`Live: the unknown address ${path} carries its headers too`, async () => {
    await checkHtml(path, kind, 404)
  })
}

test('Live: a wellness API address refuses while the check is off, and carries its headers', async () => {
  // The handler's gate answers before it reads the request or calls anyone.
  const path = '/api/wellness/booking'
  const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', redirect: 'manual' })
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { status: 'refused', code: 'CHECK_DISABLED' })
  assert.deepEqual(headerErrors(path, 'wellnessApi', Object.fromEntries(res.headers)), [])
})
