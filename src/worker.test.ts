import { assert, mountWorker, test } from 'orca/testing'
import { makeObservation, observedSession, observedWorker } from './fixtures.ts'
import * as worker from './worker.ts'
import { createMonitor } from './worker.ts'

const avatars = {
  scan: async () => new Map(),
  image: async () => null,
}

test('single-flight collection and stale snapshots survive failed and partial refreshes', async () => {
  let calls = 0
  const session = observedSession('sess', { activityAt: Date.now() })
  const ready = makeObservation({ sessions: [session] })
  const monitor = createMonitor({
    async collect() {
      calls++
      if (calls === 1) return ready
      if (calls === 2) throw new Error('read failed')
      if (calls === 3) return makeObservation({ complete: false, warnings: ['Agent 会话列表 读取失败'] })
      if (calls === 4) return makeObservation({
        complete: false, warnings: ['Worker 列表 读取失败'],
        sessions: [{ ...session, name: 'Updated' }],
      })
      return makeObservation({ sessions: [{ ...session, name: 'Updated' }] })
    },
  }, avatars)
  const [first, joined] = await Promise.all([monitor.get(), monitor.get()])
  assert.equal(first, joined)
  assert.equal(calls, 1)
  assert.deepEqual(await monitor.envelope(first.snapshot.generatedAt), { ok: false, error: 'Orca 未返回可用记录，等待后台重试' })
  const partial = await monitor.get()
  assert.equal(partial.ok, false)
  assert.equal(partial.snapshot, first.snapshot)
  const updated = await monitor.envelope(first.snapshot.generatedAt)
  assert.equal(updated.ok, true)
  assert.deepEqual(updated.warnings, ['Worker 列表 读取失败'])
  assert.ok('delta' in updated && updated.delta)
  assert.equal(updated.delta.base, first.snapshot.generatedAt)
  assert.deepEqual(updated.delta.upsert.map(row => row.name), ['Updated'])
  assert.deepEqual(updated.delta.remove, [])
})

test('avatar and page handlers reject unknown IDs and invalid offsets', async () => {
  const mounted = await mountWorker(worker)
  assert.equal(await mounted.request('board.page', { token: 3, offset: -1 }), null)
  assert.equal(await mounted.request('board.avatar', { id: 'missing', key: 'missing', offset: 0 }), null)
})

test('a verified target replaces its disabled reason on the next delta', async () => {
  const session = observedSession('project', { unavailableReason: '未取得可核验的本机聊天记录。' })
  const monitor = createMonitor({ collect: async () => makeObservation({ sessions: [session] }) }, avatars, undefined, true)
  const first = await monitor.get()
  const row = first.snapshot.roots[0].children[0]
  assert.equal(row.canView, false)
  assert.equal(row.openReason, session.unavailableReason)
  session.structuredWorkspace = 'verified'
  const next = await monitor.envelope(first.snapshot.generatedAt)
  assert.ok('delta' in next && next.delta)
  const update = next.delta.upsert.find(item => item.id === row.id)
  assert.equal(update?.canView, true)
  assert.equal(update?.openReason, undefined)
  assert.deepEqual(await monitor.target(row.id), { nativeChat: true, sessionId: 'project', worktreeId: 'verified' })
})

test('unlisted native Worker reports the host limit without opening its workspace', async () => {
  const child = observedWorker('child', { status: 'working', creatorSessionId: 'parent',
    assigneeSessionId: 'child-chat', structuredWorkspace: 'verified', terminalId: null })
  const parent = observedSession('parent', { status: 'working', chatId: 'parent',
    listedChat: true, botName: 'Dispatch Bot', title: 'Parent Chat' })
  const monitor = createMonitor({
    collect: async () => makeObservation({ workers: [child], sessions: [parent] }),
  }, avatars)
  const { snapshot } = await monitor.get()
  const find = (rows: typeof snapshot.roots): (typeof snapshot.roots)[number] | undefined => {
    for (const row of rows) {
      if (row.id === 'worker:child') return row
      const nested = find(row.children)
      if (nested) return nested
    }
  }
  const row = find(snapshot.roots)
  assert.equal(row?.canView, false)
  assert.ok(row?.openReason?.includes('原生聊天'))
  assert.deepEqual(row?.manualWorker, { bot: 'Dispatch Bot', chat: 'Parent Chat' })
  assert.equal(await monitor.target('worker:child'), undefined)
  const supported = createMonitor({
    collect: async () => makeObservation({ workers: [child], sessions: [parent] }),
  }, avatars, undefined, true)
  const enabled = find((await supported.get()).snapshot.roots)
  assert.equal(enabled?.canView, true)
  assert.equal(enabled?.openReason, undefined)
  assert.equal(enabled?.manualWorker, undefined)
  assert.deepEqual(await supported.target('worker:child'), {
    nativeChat: true, sessionId: 'child-chat', worktreeId: 'verified',
  })
})

test('delayed workspace publication restores once and leaves same-workspace hides alone', async () => {
  const seen = ['origin', null, 'origin', 'origin', 'destination']
  let shown = 0
  const show = async () => { shown++ }
  const wait = async () => {}
  assert.equal(await worker.restoreAfterSwitch('origin', true, async () => seen.shift() ?? null, () => true, show, wait), true)
  assert.equal(shown, 1)
  assert.equal(await worker.restoreAfterSwitch('origin', true, async () => 'origin', () => true, show, wait), false)
  assert.equal(await worker.restoreAfterSwitch('origin', false, async () => 'origin', () => true, show, wait), false)
  assert.equal(shown, 1)
})

test('a later visibility change cancels a pending sidebar restore, even during a read', async () => {
  let hidden = true
  const restored = await worker.restoreAfterSwitch('origin', true, async () => {
    hidden = false
    return 'destination'
  }, () => hidden, async () => { throw new Error('stale restore') })
  assert.equal(restored, false)
})
