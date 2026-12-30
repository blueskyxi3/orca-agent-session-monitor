// Requires the local Orca runtime to be already running. Prints counts and sizes only.
import { strict as assert } from 'node:assert'
import { project } from '../panel/model.mjs'
import activate from '../src/worker.ts'

const handlers = new Map()
activate({
  log() {},
  storage: { get: async () => null, set: async () => {} },
  panels: { post() {}, handle: (key, fn) => handlers.set(key, fn) },
})

async function board(since) {
  let packet = await handlers.get('board.get')({ since })
  let json = packet.part
  let pages = 1
  while (packet.next !== null) {
    packet = await handlers.get('board.page')({ token: packet.token, offset: packet.next })
    assert.ok(packet)
    json += packet.part
    pages++
  }
  const value = JSON.parse(json)
  assert.ok(value.ok, value.error ?? value.warnings?.[0]?.split('：')[0])
  return { value, pages, bytes: Buffer.byteLength(json) }
}

const started = Date.now()
const full = await board()
assert.ok(full.value.snapshot)
const snapshot = full.value.snapshot
const counts = {}
let depth = 0
let linked = 0
function count(node, level) {
  if (node.dependencyParent) linked++
  counts[node.kind] = (counts[node.kind] ?? 0) + 1
  depth = Math.max(depth, level)
  node.children.forEach(child => count(child, level + 1))
}
snapshot.roots.forEach(node => count(node, 1))
const running = tree => project(snapshot.roots, { filter: 'working', expanded: {}, tree }, Date.now()).rows
  .filter(row => row.match).map(row => row.node.id).sort()
const ids = running(false)
assert.deepEqual(running(true), ids)
assert.equal(new Set(ids).size, ids.length)
const images = { png: 0, webp: 0, chunked: 0 }
for (const bot of snapshot.roots.filter(node => node.avatar && !node.avatar.emoji)) {
  const input = { id: bot.id.slice(4), key: bot.avatar.key, offset: 0 }
  let page = await handlers.get('board.avatar')(input)
  if (!page) continue
  if (page.part.startsWith('data:image/png;')) images.png++
  if (page.part.startsWith('data:image/webp;')) images.webp++
  if (page.next !== null) images.chunked++
  while (page.next !== null) {
    page = await handlers.get('board.avatar')({ ...input, offset: page.next })
    assert.ok(page)
  }
}
const live = await board(snapshot.generatedAt)
assert.equal(live.value.delta?.base, snapshot.generatedAt)
console.log(JSON.stringify({
  elapsedMs: Date.now() - started,
  full: {
    rows: counts, depth, linked, running: ids.length, pages: full.pages, bytes: full.bytes, warnings: full.value.warnings?.length,
    loadingWorkerHistory: full.value.warnings?.some(warning => warning.startsWith('正在读取历史 Worker')),
  },
  delta: { pages: live.pages, bytes: live.bytes, addedOrChanged: live.value.delta.upsert.length, removed: live.value.delta.remove.length },
  images,
}, null, 2))
