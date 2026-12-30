import { createHash } from 'node:crypto'
import { str, type JsonObject } from './orca-values.ts'
import type { WorkspaceUnread } from './protocol.ts'

export type UnreadIndex = { summary: WorkspaceUnread; targets: Map<string, string> }

// worktree ps exposes the workspace flag, not the renderer's Dock membership.
// Never infer unread from task state, timestamps, open chats or agent count.
export function unreadIndex(page: JsonObject, projects: JsonObject | null): UnreadIndex | undefined {
  if (!Array.isArray(page?.worktrees) || !Array.isArray(projects?.repos)) return
  const hidden = new Set(projects.repos.filter((p: JsonObject) => typeof p?.hiddenAt === 'number').map((p: JsonObject) => p.id))
  const targets = new Map<string, string>()
  const rows: WorkspaceUnread['rows'] = []
  let partial = Boolean(page.truncated || page.totalCount > page.worktrees.length || projects.truncated)
  const ambiguous = new Set<string>()
  const seen = new Set<string>()
  for (const row of page.worktrees) {
    if (!row?.hostId) partial = true
    if (row?.hostId !== 'local') ambiguous.add(row?.worktreeId)
  }
  for (const row of [...page.worktrees].sort((a, b) => (b?.lastActivityAt ?? 0) - (a?.lastActivityAt ?? 0))) {
    if (row?.hostId !== 'local' || row.isArchived || hidden.has(row.repoId)) continue
    const folder = row.workspaceKind === 'folder-workspace'
    const id = str(row.worktreeId)
    if (!id || typeof row.unread !== 'boolean' || (!folder && row.workspaceKind !== 'git')) {
      partial = true
      continue
    }
    if (!row.unread) continue
    if (folder !== id.startsWith('folder:')) { partial = true; continue }
    const identity = !folder && str(row.identity?.key)
    const target = identity ? 'identity:' + identity : id
    if (seen.has(id)) continue
    seen.add(id)
    const key = 'workspace:' + createHash('sha256').update(target).digest('hex')
    if (targets.has(key)) continue
    const canOpen = Boolean(identity || !ambiguous.has(id))
    if (canOpen) targets.set(key, target)
    rows.push({
      id: key, name: str(row.displayName) ?? str(row.branch) ?? str(row.repo) ?? 'Workspace',
      project: str(row.repo), canOpen,
      kind: !folder ? 'git' : str(row.repoId)?.startsWith('folder-workspace:thread-home-') ? 'thread' : 'folder',
    })
  }
  return { summary: { rows, partial }, targets }
}
