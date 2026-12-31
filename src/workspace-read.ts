import { randomUUID } from 'node:crypto'
import type { OrcaCli } from './orca-cli.ts'
import { asArray, type JsonObject } from './orca-values.ts'

// This is an explicit, whole-workspace action. Never derive the target from a
// completion, the current workspace, a display name or a panel-supplied CLI flag.
export function workspaceRead(cli: OrcaCli, mark: (selector: string) => Promise<unknown>) {
  let generation = 0
  const pending = new Map<string, { selector: string; revision: string }>()
  async function list() {
    const page = await cli.run('worktreePs') as JsonObject
    if (!Array.isArray(page.worktrees)) throw new Error('Workspace list unavailable')
    const rows = asArray<JsonObject>(page.worktrees)
    return rows.flatMap(row => {
      const id = row.worktreeId
      if (row.hostId !== 'local' || row.address?.environment !== 'local' || typeof id !== 'string'
        || !id || rows.filter(other => other.worktreeId === id).length !== 1) return []
      const selector = row.address.worktree
      const key = row.identity?.key
      const identity = typeof key === 'string' && /^wt2:local:[\w-]+$/.test(key)
        && row.identity.executionHostId === 'local' && selector === 'identity:' + key
      const folder = /^folder:[\w-]+$/.test(id) && selector === id
      const project = !key && /^[\w-]+::.+$/.test(id) && selector === 'id:' + id
      if (!identity && !folder && !project) return []
      const label = [row.repo, row.displayName, row.path || id].filter(Boolean).join(' · ')
      const revision = JSON.stringify([id, label, row.lastActivityAt, row.lastOutputAt, row.liveTerminalCount, row.agents])
      return [{ selector, revision, label, unread: row.unread }]
    })
  }
  return {
    async choices() {
      pending.clear()
      const current = ++generation
      const rows = await list()
      if (current !== generation) return []
      return rows.filter(row => row.unread === true).map(row => {
        const token = randomUUID()
        pending.set(token, { selector: row.selector, revision: row.revision })
        return { token, label: row.label }
      })
    },
    async confirm(token: string) {
      const chosen = pending.get(token)
      if (!chosen) return 'changed'
      pending.clear()
      const current = ++generation
      const latest = await list().catch(() => null)
      if (!latest) return 'unavailable'
      const matches = latest.filter(row => row.selector === chosen.selector)
      if (current !== generation || matches.length !== 1 || matches[0].unread !== true
        || matches[0].revision !== chosen.revision) return 'changed'
      // Orca has no atomic compare-and-clear. Observe the result once, never
      // retry a write if activity arrives during or after the command.
      await mark(chosen.selector)
      const after = (await list()).filter(row => row.selector === chosen.selector)
      if (after.length !== 1) return 'unknown'
      return after[0].unread === false ? 'clear' : after[0].unread === true ? 'unread' : 'unknown'
    },
  }
}
