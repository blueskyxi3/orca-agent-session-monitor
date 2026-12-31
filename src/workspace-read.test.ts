import { assert, test } from 'orca/testing'
import { workspaceRead } from './workspace-read.ts'

const shared = {
  hostId: 'local', worktreeId: 'repo::/project', repo: 'Atlas', displayName: 'main',
  address: { environment: 'local', worktree: 'identity:wt2:local:one' },
  identity: { executionHostId: 'local', key: 'wt2:local:one' },
  unread: true, lastActivityAt: 10, lastOutputAt: 12, liveTerminalCount: 2,
  agents: [{ id: 'shown' }, { id: 'outside-filter' }],
}
const other = { hostId: 'local', worktreeId: 'folder:two', address: { environment: 'local', worktree: 'folder:two' }, unread: true }

test('only an explicit, single-use choice clears the whole selected workspace', async () => {
  let rows = [shared, other]
  const writes: string[] = []
  const action = workspaceRead({ run: async () => ({ worktrees: rows }) }, async selector => {
    writes.push(selector)
    rows = [{ ...shared, unread: false }, other]
  })
  const choices = await action.choices()
  assert.equal(choices.length, 2)
  assert.equal(await action.confirm('folder:two'), 'changed')
  assert.equal(writes.length, 0)
  assert.equal(await action.confirm(choices[0].token), 'clear')
  assert.equal(await action.confirm(choices[0].token), 'changed')
  assert.equal(writes.length, 1)
  assert.equal(writes[0], shared.address.worktree)
  assert.equal(rows[1].unread, true)
})

test('reject ambiguous, remote, stale and changed activity before writing', async () => {
  let rows = [shared, shared, { ...shared, hostId: 'remote', worktreeId: 'elsewhere' }]
  let writes = 0
  const action = workspaceRead({ run: async () => ({ worktrees: rows }) }, async () => ++writes)
  assert.equal((await action.choices()).length, 0)
  for (const update of [{ lastActivityAt: 11 }, { lastOutputAt: 14 }, { unread: false }, { agents: [{ id: 'new' }] }]) {
    rows = [shared]
    const [choice] = await action.choices()
    rows = [{ ...shared, ...update }]
    assert.equal(await action.confirm(choice.token), 'changed')
  }
  assert.equal(writes, 0)
})

test('new unread during write, missing readback and failures never trigger a second write', async () => {
  for (const outcome of ['unread', 'unknown', 'failed']) {
    let writes = 0
    const action = workspaceRead({ run: async () => ({ worktrees: writes && outcome === 'unknown' ? [] : [shared] }) },
      async () => {
        writes++
        if (outcome === 'failed') throw new Error('timeout')
      })
    const [choice] = await action.choices()
    assert.equal(await action.confirm(choice.token).catch(() => 'failed'), outcome)
    assert.equal(await action.confirm(choice.token), 'changed')
    assert.equal(writes, 1)
  }
})
