import { assert, test } from 'orca/testing'
import { unreadIndex } from './unread.ts'
import { createMonitor } from './worker.ts'
import { makeObservation } from './fixtures.ts'

const git = { hostId: 'local', workspaceKind: 'git', unread: true, worktreeId: 'project::/example', repoId: 'project',
  identity: { key: 'wt2:example' }, displayName: 'Feature', agents: [{}, {}] }
const folder = { hostId: 'local', workspaceKind: 'folder-workspace', worktreeId: 'folder:a', unread: true, displayName: 'Inbox' }
const projects = { repos: [{ id: 'hidden', hiddenAt: 100 }] }

test('local workspace flags deduplicate independently of agent count, state and Dock preferences', () => {
  const worktrees = [git, git, folder, folder,
    { ...folder, worktreeId: 'folder:t', repoId: 'folder-workspace:thread-home-example', lastActivityAt: 100 },
    { ...folder, worktreeId: 'folder:r', unread: false, status: 'permission' },
    { ...folder, worktreeId: 'folder:b', isArchived: true },
    { ...git, worktreeId: 'other', identity: { key: 'other' }, repoId: 'hidden' },
    { ...git, worktreeId: 'remote', hostId: 'ssh:other' }]
  for (const dockUnreadBadge of [true, false]) {
    const index = unreadIndex({ worktrees, dockUnreadBadge, floatingTerminalHasUnread: true }, projects)!
    assert.deepEqual(index.summary.rows.map(row => row.kind), ['thread', 'git', 'folder'])
    assert.deepEqual([...index.targets.values()], ['folder:t', 'identity:wt2:example', 'folder:a'])
    assert.ok(!JSON.stringify(index.summary).includes('/example'))
  }
})

test('unknowns, conflicts, truncated reads and missing metadata cannot silently become a complete zero', () => {
  assert.equal(unreadIndex({}, projects), undefined)
  assert.equal(unreadIndex({ worktrees: [] }, null), undefined)
  const index = unreadIndex({ truncated: true, worktrees: [folder, { ...folder, hostId: 'ssh:second' }, {}] }, projects)!
  assert.equal(index.summary.partial, true)
  assert.equal(index.summary.rows[0].canOpen, false)
  assert.equal(index.targets.size, 0)
  assert.equal(unreadIndex({ worktrees: [] }, projects)?.summary.partial, false)
})

test('host read and unread changes update deltas and invalidate stale navigation without any sessions', async () => {
  let current = unreadIndex({ worktrees: [git] }, projects)
  const monitor = createMonitor({ collect: async () => ({ ...makeObservation({}), unreadIndex: current }) },
    { scan: async () => new Map(), image: async () => null })
  const first = (await monitor.get()).snapshot
  const id = first.workspaceUnread!.rows[0].id
  assert.equal((await monitor.target(id))?.structuredWorkspace, 'identity:wt2:example')
  current = unreadIndex({ worktrees: [{ ...git, unread: false }] }, projects)
  const second = await monitor.envelope(first.generatedAt)
  assert.ok('delta' in second && second.delta)
  assert.equal(second.delta.workspaceUnread?.rows.length, 0)
  assert.equal(await monitor.target(id), undefined)
  current = unreadIndex({ worktrees: [git] }, projects)
  const third = await monitor.envelope(second.delta.generatedAt)
  assert.ok('delta' in third && third.delta)
  assert.equal(third.delta.workspaceUnread?.rows[0].id, id)
  current = undefined
  const missing = await monitor.envelope(third.delta.generatedAt)
  assert.ok('delta' in missing && missing.delta)
  assert.equal(missing.delta.workspaceUnread, null)
})
