export const FILTERS = ['recent', 'workspaces', 'waiting', 'working', 'pending', 'done']
export const RANGES = ['hour', 'today', 'yesterday', 'week']

export function rangeStart(range, now) {
  if (range === 'hour') return now - 3_600_000
  if (range === 'week') return now - 7 * 86_400_000
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - Number(range === 'yesterday')).getTime()
}

export function applyDelta(snapshot, delta) {
  if (!snapshot || snapshot.generatedAt !== delta.base) throw new Error('快照版本已变化')
  const rows = new Map()
  function index(node) {
    const { children, ...row } = node
    rows.set(row.id, { row, children: children.map(child => child.id), original: node })
    children.forEach(index)
  }
  snapshot.roots.forEach(index)
  delta.remove.forEach(id => rows.delete(id))
  for (const item of delta.upsert) {
    const { children, ...row } = item
    rows.set(row.id, { row, children })
  }
  function read(id) {
    const { row, children, original } = rows.get(id)
    const next = children.map(read)
    if (original && next.every((node, i) => node === original.children[i])) return original
    return { ...row, children: next }
  }
  return { workspaceUnread: delta.workspaceUnread === undefined ? snapshot.workspaceUnread : delta.workspaceUnread ?? undefined,
    generatedAt: delta.generatedAt, stats: delta.stats, roots: delta.roots.map(read) }
}

function isTask(node) {
  return node.kind === 'session' || node.kind === 'worker'
}

function activity(node) {
  if ('recencyAt' in node) return node.recencyAt ?? 0
  return Math.max(node.activityAt ?? 0, node.finishedAt ?? 0, node.startedAt ?? 0, node.createdAt ?? 0)
}

export function project(roots, view, now) {
  const counts = { recent: 0, waiting: 0, working: 0, pending: 0, done: 0 }
  const ids = new Set()
  const opened = view.filter === 'recent' && view.mode === 'opened'
  const cutoff = opened ? now - 12 * 3_600_000
    : typeof view.range === 'number' ? now - view.range * 3_600_000 : rangeStart(view.range, now)
  const query = view.query?.trim().toLowerCase()
  const agents = new Map()
  const unread = []
  let last = 0
  let since = 0
  let hits = 0
  const recent = view.filter === 'recent'
  // A sibling's own update orders it. Groups and context-only ancestors follow their newest visible task.
  const orderAt = item => item.match ? activity(item.node) : item.newest
  const sort = list => list.sort((a, b) => orderAt(b) - orderAt(a) || (recent ? a.node.id.localeCompare(b.node.id) : 0))

  const items = new Map()
  function visit(node, ancestorMatches = false, parent = null) {
    if (ids.has(node.id)) return null
    ids.add(node.id)
    const queryMatches = ancestorMatches || [node.name, node.agent, node.where, node.waitNote]
      .some(value => value?.toLowerCase().includes(query ?? ''))
    const children = node.children.map(child => visit(child, queryMatches, node.id)).filter(Boolean)
    const at = opened ? view.opened?.[node.id] ?? 0 : activity(node)
    const task = isTask(node)
    const status = node.status === 'waiting_external' || node.status === 'queued' ? 'pending' : node.status
    const provider = node.agent?.split(' · ')[0]
    if (task && provider) agents.set(provider, (agents.get(provider) ?? 0) + 1)
    const eligible = task && (!query || queryMatches) && (!view.agent || provider === view.agent)
    const recentMatch = at > 0 && at >= cutoff && at <= now
    const fresh = status === 'done' && node.finishedAt > Math.max(view.since ?? now, view.seen?.[node.id] ?? 0)
    if (eligible) {
      counts[status] += 1
      last = Math.max(last, activity(node))
      if (status === 'waiting' && node.waitingSince) since = Math.min(since || Infinity, node.waitingSince)
      if (fresh) unread.push(node)
      if (recentMatch) counts.recent += 1
    }
    const match = eligible && (view.filter !== 'done' || !view.unreadOnly || fresh) && (recent ? recentMatch : view.filter === 'all' || status === view.filter)
    if (match) hits++
    // Count before moving any Bot handoffs. Waiting ancestors may have running children.
    const running = new Set()
    for (const child of children) {
      const row = child.node
      if (row.crossBot) continue
      for (const key of child.running) running.add(key)
      if (row.kind === 'worker' && row.sessionKey && row.status === 'working' && row.selfRunning !== false && !row.finishedAt) {
        running.add(row.sessionKey)
      }
    }
    if (node.kind === 'session') running.delete(node.id.slice('session:'.length))
    if (node.sessionKey) running.delete(node.sessionKey)
    const item = { node, parent, match, children, newest: match ? activity(node) : 0, running, activeChildren: running.size }
    items.set(node.id, item)
    return item
  }

  const groups = roots.map(root => visit(root)).filter(Boolean)
  const tree = view.filter === 'working' && view.tree
  if (tree) {
    // Reject the entire cyclic path, including cycles through a Worker creator.
    const moves = []
    for (const item of items.values()) {
      const target = items.get(item.node.dependencyParent)
      if (!target || !item.parent || item.node.kind !== 'session' || !isTask(target.node)) continue
      const seen = new Set([item.node.id])
      let cursor = target
      while (cursor && !seen.has(cursor.node.id)) {
        seen.add(cursor.node.id)
        cursor = items.get(cursor.node.dependencyParent ?? cursor.parent)
      }
      if (!cursor) moves.push([item, target])
    }
    for (const [item, target] of moves) {
      const siblings = items.get(item.parent).children
      siblings.splice(siblings.indexOf(item), 1)
      target.children.push(item)
    }
  }
  function visible(item) {
    item.shown = sort(item.children.filter(visible))
    item.newest = Math.max(item.newest, ...item.shown.map(child => child.newest))
    return item.match || item.shown.length > 0
  }

  const rows = []
  function flatten(item, level, caller) {
    const node = item.node
    const group = items.get(item.parent)?.node
    const bot = tree && group?.kind === 'bot' ? group : undefined
    const expandable = item.shown.length > 0
    const defaultOpen = view.expandAll || !['recent', 'pending', 'done'].includes(view.filter)
    const expanded = expandable && (view.expanded[item.node.id] ?? defaultOpen)
    rows.push({ node, bot, caller, level, match: item.match, expandable, expanded, activeChildren: item.activeChildren })
    if (expanded) item.shown.forEach(child => flatten(child, level + 1, tree ? { name: node.name, identity: bot?.name ?? node.agent } : undefined))
  }
  // In tree view the Bot/project wrappers are invisible. Sort all actual roots together.
  const rootsOf = item => tree && (!isTask(item.node) || item.node.id.startsWith('session:unknown-'))
    ? item.shown.flatMap(rootsOf) : [item]
  sort(groups.filter(visible).flatMap(rootsOf)).forEach(root => flatten(root, 0))
  return { rows, ids, counts, agents, unread, last, since, hits }
}
