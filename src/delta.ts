import type { BoardSnapshot, BoardViewNode, BoardDelta, RowRecord } from './protocol.ts'

function records(roots: BoardViewNode[]): Map<string, RowRecord> {
  const map = new Map<string, RowRecord>()
  function visit(node: BoardViewNode) {
    const { children, ...row } = node
    map.set(node.id, { ...row, children: children.map(child => child.id) })
    children.forEach(visit)
  }
  roots.forEach(visit)
  return map
}

export function delta(previous: BoardSnapshot, next: BoardSnapshot): BoardDelta {
  const before = records(previous.roots)
  const after = records(next.roots)
  return {
    base: previous.generatedAt,
    generatedAt: next.generatedAt,
    stats: next.stats,
    ...(JSON.stringify(previous.workspaceUnread) === JSON.stringify(next.workspaceUnread)
      ? {} : { workspaceUnread: next.workspaceUnread ?? null }),
    roots: next.roots.map(row => row.id),
    upsert: [...after.values()].filter(row => JSON.stringify(row) !== JSON.stringify(before.get(row.id))),
    remove: [...before.keys()].filter(id => !after.has(id)),
  }
}
