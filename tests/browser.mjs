import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const paths = new Map([
  ['/', 'panel/index.html'], ['/style.css', 'panel/style.css'], ['/app.mjs', 'panel/app.mjs'],
  ['/model.mjs', 'panel/model.mjs'], ['/browser-case.mjs', 'tests/browser-case.mjs'],
])
const chrome = process.env.MONITOR_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const server = createServer(async (request, response) => {
  const path = paths.get(request.url)
  if (!path) { response.writeHead(404).end(); return }
  const body = await readFile(path, 'utf8')
  const mime = path.endsWith('.mjs') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html'
  response.writeHead(200, { 'Content-Type': `${mime}; charset=utf-8` })
  response.end(request.url === '/' ? body.replace('src="./app.mjs"', 'src="./browser-case.mjs"') : body)
})
const profile = await mkdtemp(join(tmpdir(), 'session-monitor-browser-'))
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { stdout } = await run(chrome, [
    '--headless', '--no-first-run', '--disable-background-networking', '--disable-extensions',
    '--no-default-browser-check', `--user-data-dir=${profile}`, '--window-size=420,430',
    '--virtual-time-budget=7000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`,
  ], { timeout: 25_000, maxBuffer: 2_000_000 })
  const result = stdout.match(/<output id="test-result">([^<]*)<\/output>/)?.[1]
  assert.equal(result, 'PASS', result ?? 'Browser produced no test result')
  console.log('Chrome panel test passed: cached re-entry, DOM identity, delta add/remove/update, scroll, filters, live counts, avatar chunks and fallback.')
} finally {
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
