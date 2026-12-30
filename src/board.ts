// The board: rebuilt from one Orca observation on every refresh. Nothing here depends on what earlier refreshes happened to see, except the
// optional in-process BoardMemory that only refines displayed durations and ordering fallbacks.
import type {
  BoardSnapshot,
  BoardStats,
  BoardViewNode,
  NodeKind,
  NodeStatus,
  TodayStats,
  WaitItemTarget,
} from './protocol.ts'
import type { Observation, ObservedSession, ObservedWorker } from './collector.ts'
import { agentModelLabel, botInitial } from './collector.ts'
import type { Handoff } from './handoffs.ts'
import { RETENTION_MS } from './retention.ts'

export const PSEUDO_ROOT_ID = 'pseudo:workspaces'

/** 优先使用 Orca 的工作区 ID，避免显示名称变化时丢失折叠状态。 */
function directWorkspaceKey(session: ObservedSession | undefined): string {
  if (session?.worktreeId) return `id:${session.worktreeId}`
  if (session?.workspacePath) return `path:${session.workspacePath}`
  return `name:${session?.workspace?.trim() || '工作区'}`
}

export type BoardNode = {
  projectName?: string
  dependencyParent?: string
  sessionKey?: string
  crossBot?: boolean
  id: string
  kind: NodeKind
  parentId: string | null
  name: string
  status: NodeStatus
  selfRunning?: boolean
  waitNote: string | null
  waitItem: WaitItemTarget | null
  where: string | null
  agentLabel: string | null
  /** Real task/session creation time used for stable chronological ordering. */
  createdAt: number
  /** Latest activity (epoch ms): of the session, or of a live worker's agent; a finished worker's finish. */
  activityAt: number | null
  recencyAt?: number | null
  startedAt: number | null
  /** Shown instead of `startedAt` while waiting externally; not a start, so it never makes a duration. */
  waitingSince: number | null
  finishedAt: number | null
  durationSec: number | null
  botId: string | null
  botName: string | null
  chatId: string | null
  worktreeId: string | null
  terminalId: string | null
}

export type Board = {
  nodes: Record<string, BoardNode>
  /** False when some history could not be read, so finished tasks may be missing. */
  complete: boolean
}

type SessionMemory = { createdAt: number; startedAt: number | null; finishedAt: number | null }

/** Per-process refinement only: losing it never adds or removes a task. */
export type BoardMemory = { sessions: Map<string, SessionMemory> }

export function createBoardMemory(): BoardMemory {
  return { sessions: new Map() }
}

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function makeNode(partial: Partial<BoardNode> & { id: string; kind: NodeKind; name: string }): BoardNode {
  return {
    parentId: null,
    status: 'done',
    waitNote: null,
    waitItem: null,
    where: null,
    agentLabel: null,
    createdAt: 0,
    activityAt: null,
    startedAt: null,
    waitingSince: null,
    finishedAt: null,
    durationSec: null,
    botId: null,
    botName: null,
    chatId: null,
    worktreeId: null,
    terminalId: null,
    ...partial,
  }
}

function compareNodes(a: BoardNode, b: BoardNode): number {
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id)
}

function compareRoots(a: BoardNode, b: BoardNode): number {
  const pseudoRank = (node: BoardNode): number => (node.kind === 'pseudo' ? 0 : 1)
  return pseudoRank(a) - pseudoRank(b) || compareNodes(a, b)
}

function childrenOf(board: Board): Map<string, BoardNode[]> {
  const map = new Map<string, BoardNode[]>()
  for (const node of Object.values(board.nodes)) {
    if (!node.parentId) continue
    const list = map.get(node.parentId)
    if (list) list.push(node)
    else map.set(node.parentId, [node])
  }
  return map
}

/** The node followed by its ancestors, nearest first. */
function pathUp(nodes: Record<string, BoardNode>, id: string): BoardNode[] {
  const path: BoardNode[] = []
  const seen = new Set<string>()
  let current: BoardNode | undefined = nodes[id]
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.push(current)
    current = current.parentId ? nodes[current.parentId] : undefined
  }
  return path
}

function subtreeOf(children: Map<string, BoardNode[]>, rootId: string): string[] {
  const out = new Set<string>()
  const visit = (id: string): void => {
    if (out.has(id)) return
    out.add(id)
    for (const child of children.get(id) ?? []) visit(child.id)
  }
  visit(rootId)
  return [...out]
}

function seconds(from: number, to: number): number {
  return Math.max(0, Math.round((to - from) / 1000))
}

export function buildBoard(
  observation: Observation,
  now: number,
  memory: BoardMemory = createBoardMemory(),
  handoffs: Handoff[] = [],
): Board {
  const nodes: Record<string, BoardNode> = {}
  const botsById = new Map(observation.bots.map((bot) => [bot.id, bot]))

  const directGroups = new Map<string, ObservedSession>()
  const seenDirectSessions = new Set<string>()
  for (const session of observation.sessions) {
    if (session.botId || seenDirectSessions.has(session.orcaSessionId)) continue
    seenDirectSessions.add(session.orcaSessionId)
    directGroups.set(directWorkspaceKey(session), session)
  }
  const groupedDirectWorkspaces = directGroups.size > 1
  const workspaceNameCounts = new Map<string, number>()
  for (const session of directGroups.values()) {
    const name = session.workspace?.trim() || '工作区'
    workspaceNameCounts.set(name, (workspaceNameCounts.get(name) ?? 0) + 1)
  }

  const ensureRoot = (session: ObservedSession | undefined): string => {
    if (!session?.botId) {
      nodes[PSEUDO_ROOT_ID] ??= makeNode({ id: PSEUDO_ROOT_ID, kind: 'pseudo', name: '直接工作区（非 Bot）' })
      const key = directWorkspaceKey(session)
      const workspace = directGroups.get(key) ?? session
      const name = workspace?.workspace?.trim() || '工作区'
      const project = workspace?.project
      let parentId = PSEUDO_ROOT_ID
      if (project) {
        parentId = `pseudo:project:${encodeURIComponent(project.id)}`
        nodes[parentId] ??= makeNode({ id: parentId, kind: 'pseudo', parentId: PSEUDO_ROOT_ID, name: project.name })
        if (project.name === name) return parentId
      }
      if (workspace?.worktreeId || workspace?.workspacePath || (workspace && groupedDirectWorkspaces) || parentId !== PSEUDO_ROOT_ID) {
        const id = `pseudo:workspace:${encodeURIComponent(key)}`
        if (!nodes[id]) {
          // 同名时优先展示实际路径，工作区资料缺失时用 ID 保留区分线索。
          const where = (workspaceNameCounts.get(name) ?? 0) > 1
            ? workspace?.workspacePath ?? workspace?.worktreeId ?? null
            : null
          nodes[id] = makeNode({
            id, kind: 'pseudo', parentId, name, where,
          })
        }
        return id
      }
      return PSEUDO_ROOT_ID
    }
    const id = `bot:${session.botId}`
    if (!nodes[id]) {
      const meta = botsById.get(session.botId)
      const name = meta?.name ?? session.botName ?? `Bot ${session.botId.slice(0, 8)}`
      nodes[id] = makeNode({
        id, kind: 'bot', name, botId: session.botId, botName: name, chatId: meta?.homeChatId ?? session.chatId,
      })
    }
    return id
  }

  const addSession = (sessionId: string, session: ObservedSession | undefined): BoardNode => {
    const id = `session:${sessionId}`
    return nodes[id] ??= makeNode({
      id,
      kind: 'session',
      parentId: ensureRoot(session),
      name: session?.name ?? `会话 ${sessionId.slice(0, 8)}`,
      status: session?.status ?? 'done',
      selfRunning: session?.selfRunning ?? session?.status === 'working',
      waitNote: session?.waitNote ?? null,
      waitItem: session?.waitItem ?? null,
      projectName: session?.project?.name,
      where: session?.where ?? 'workspace · 工作区',
      agentLabel: session ? agentModelLabel(session.agent, session.model) : null,
      createdAt: positive(session?.createdAt) ?? 0,
      activityAt: positive(session?.activityAt),
      recencyAt: positive(Math.max(session?.activityAt ?? 0, session?.startedAt ?? 0, session?.createdAt ?? 0, session?.waitingSince ?? 0)),
      startedAt: positive(session?.startedAt),
      waitingSince: positive(session?.waitingSince),
      botId: session?.botId ?? null,
      botName: session?.botName ?? null,
      chatId: session?.chatId ?? null,
      worktreeId: session?.worktreeId ?? null,
    })
  }

  // A live dispatch and its agent row can describe the very same session.
  const live = new Map<string, string>()
  const owners = new Map<string, string | null>()
  for (const worker of observation.workers) {
    const key = worker.assigneeSessionId
    if (!key) continue
    owners.set(key, owners.has(key) ? null : worker.dispatchId)
    if (worker.status !== 'done' && !live.has(key)) live.set(key, worker.dispatchId)
  }
  for (const session of observation.sessions) {
    if (!live.has(session.orcaSessionId)) addSession(session.orcaSessionId, session)
  }

  // Workers first, then their parents, so a parent worker listed later is still found.
  for (const worker of observation.workers) {
    const key = worker.assigneeSessionId
    if (key && worker.status !== 'done' && live.get(key) !== worker.dispatchId) continue
    const startedAt = positive(worker.startedAt)
    const finishedAt = worker.status === 'done' ? positive(worker.finishedAt) : null
    nodes[`worker:${worker.dispatchId}`] = makeNode({
      id: `worker:${worker.dispatchId}`,
      kind: 'worker',
      sessionKey: key ?? undefined,
      projectName: worker.projectName,
      botId: worker.assigneeBotId ?? null,
      name: worker.name,
      status: worker.status,
      selfRunning: worker.status === 'working',
      waitNote: worker.waitNote,
      agentLabel: worker.agentLabel,
      createdAt: positive(worker.createdAt) ?? startedAt ?? now,
      activityAt: finishedAt ?? positive(Math.max(startedAt ?? 0, worker.activityAt ?? 0)) ?? positive(worker.createdAt),
      recencyAt: positive(Math.max(finishedAt ?? 0, startedAt ?? 0, worker.activityAt ?? 0, worker.createdAt ?? 0)),
      startedAt,
      finishedAt,
      durationSec: startedAt !== null && finishedAt !== null ? seconds(startedAt, finishedAt) : null,
      worktreeId: worker.worktreeId,
      terminalId: worker.terminalId,
    })
  }
  const creatorOf = (worker: ObservedWorker): string => worker.creatorSessionId ?? `unknown-${worker.dispatchId}`
  for (const worker of observation.workers) {
    const node = nodes[`worker:${worker.dispatchId}`]
    if (!node) continue
    const creator = creatorOf(worker)
    const dispatch = worker.creatorDispatchId
    const fallback = live.get(creator) ?? owners.get(creator)
    const parent = (dispatch && nodes[`worker:${dispatch}`]) || (fallback && nodes[`worker:${fallback}`])
    if (parent) {
      node.parentId = pathUp(nodes, parent.id).includes(node) ? ensureRoot(undefined) : parent.id
    } else {
      node.parentId = addSession(creator, observation.sessionMeta[creator]).id
    }
  }

  const owner = (id: string) => pathUp(nodes, id).find(n => n.botId)?.botId
  for (const node of Object.values(nodes)) {
    if (node.kind !== 'worker' || !node.parentId || !node.botId) continue
    node.crossBot = node.botId !== owner(node.parentId)
  }
  const parents = new Map<string, string | null>()
  for (const { sender, receiver, fromBot, toBot } of handoffs) {
    const target = nodes[`session:${receiver}`]
    const chat = observation.sessionMeta[receiver]
    if (!target || target.botId !== toBot || fromBot === toBot || !chat?.listedChat || chat.chatHome) continue
    const dispatch = live.get(sender) ?? owners.get(sender)
    const source = dispatch ? `worker:${dispatch}` : `session:${sender}`
    const conflict = parents.has(target.id) && parents.get(target.id) !== source
    parents.set(target.id, conflict || owner(source) !== fromBot ? null : source)
  }
  for (const [id, source] of parents) {
    if (source) nodes[id].dependencyParent = source
  }

  const earliestChild = new Map<string, number>()
  const lower = (map: Map<string, number>, id: string, at: number): void => {
    map.set(id, Math.min(map.get(id) ?? at, at))
  }
  for (const node of Object.values(nodes)) {
    if (node.kind !== 'worker') continue
    for (const ancestor of pathUp(nodes, node.id).slice(1)) {
      if (ancestor.kind !== 'session') continue
      lower(earliestChild, ancestor.id, node.createdAt)
    }
  }
  for (const node of Object.values(nodes)) {
    if (node.kind !== 'session') continue
    const known = memory.sessions.get(node.id)
    if (!node.createdAt) {
      node.createdAt = earliestChild.get(node.id) ?? known?.createdAt ?? node.activityAt ?? node.startedAt ?? now
    }
    if (node.status !== 'done') {
      const continuing = known && known.finishedAt === null ? known.startedAt : null
      node.startedAt ??= continuing ?? now
      memory.sessions.set(node.id, { createdAt: node.createdAt, startedAt: node.startedAt, finishedAt: null })
      continue
    }
    // Orca does not report when a finished turn began, so a finished session only has a
    // duration when this process saw it run.
    const startedAt = known?.startedAt ?? null
    let finishedAt = known?.finishedAt ?? null
    if (startedAt !== null && finishedAt === null) {
      finishedAt = node.activityAt !== null && node.activityAt >= startedAt ? node.activityAt : now
    }
    node.startedAt = startedAt
    node.finishedAt = finishedAt ?? node.activityAt
    node.durationSec = startedAt !== null && finishedAt !== null ? seconds(startedAt, finishedAt) : null
    memory.sessions.set(node.id, { createdAt: node.createdAt, startedAt, finishedAt })
  }

  // Keep live tasks and recently active finished ones, plus the ancestors they hang from.
  const cutoff = now - RETENTION_MS
  const keep = new Set<string>()
  for (const node of Object.values(nodes)) {
    if (node.kind !== 'session' && node.kind !== 'worker') continue
    if (node.status === 'done' && (node.activityAt ?? 0) < cutoff) continue
    keep.add(node.id)
  }
  // Set iteration also visits newly retained ancestors. Shared paths and cycles terminate.
  for (const id of keep) {
    const { parentId, dependencyParent } = nodes[id]
    if (parentId) keep.add(parentId)
    if (dependencyParent) keep.add(dependencyParent)
  }
  const board: Board = { nodes: {}, complete: observation.complete }
  for (const id of keep) board.nodes[id] = nodes[id]
  for (const id of memory.sessions.keys()) if (!keep.has(id)) memory.sessions.delete(id)

  // Roots are derived from their sessions.
  const children = childrenOf(board)
  for (const root of Object.values(board.nodes)) {
    if (root.kind !== 'bot' && root.kind !== 'pseudo') continue
    // 只从真实任务推导容器状态和时间，避免未计算的分组影响根节点排序。
    const descendants = subtreeOf(children, root.id).slice(1).map((id) => board.nodes[id])
      .filter((node) => node.kind === 'session' || node.kind === 'worker')
    root.createdAt = Math.min(...descendants.map((node) => node.createdAt))
    if (descendants.some((node) => node.status !== 'done')) {
      root.status = 'working'
      continue
    }
    const starts = descendants.map((node) => node.startedAt).filter((at) => at !== null)
    const finishes = descendants.map((node) => node.finishedAt).filter((at) => at !== null)
    if (finishes.length > 0) root.finishedAt = Math.max(...finishes)
    if (starts.length > 0 && root.finishedAt !== null) root.durationSec = seconds(Math.min(...starts), root.finishedAt)
  }
  return board
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

/** When a finished node ended. A later session turn this process never saw running only shows up as
 *  newer activity, so a session uses whichever is later. */
function endedAt(node: BoardNode): number | null {
  if (node.kind !== 'session') return node.finishedAt
  return positive(Math.max(node.finishedAt ?? 0, node.activityAt ?? 0))
}

function finishedToday(board: Board, now: number): TodayStats {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const durations: number[] = []
  let workers = 0
  let sessions = 0
  for (const node of Object.values(board.nodes)) {
    if (node.status !== 'done') continue
    if ((endedAt(node) ?? 0) < midnight) continue
    if (node.kind === 'session') sessions += 1
    else if (node.kind === 'worker') {
      workers += 1
      // Without a real finish time the collector falls back to the start, which reads as 0 seconds.
      if (node.durationSec) durations.push(node.durationSec)
    }
  }
  return { workers, sessions, workerMedianSec: median(durations), partial: !board.complete }
}

function isWaitingFamily(status: NodeStatus): boolean {
  return status === 'waiting' || status === 'waiting_external'
}

export function buildSnapshot(board: Board, now: number): BoardSnapshot {
  const childrenMap = childrenOf(board)

  const toView = (node: BoardNode): BoardViewNode => {
    const isRoot = node.kind === 'bot' || node.kind === 'pseudo'
    const isDone = node.status === 'done'
    const showTimer = !isDone && node.status !== 'queued' && !isRoot
    const view: BoardViewNode = {
      id: node.id,
      kind: node.kind,
      name: node.name,
      status: node.status,
      waitNote: isWaitingFamily(node.status) ? node.waitNote : null,
      where: node.where,
      agent: isRoot ? null : node.agentLabel,
      createdAt: node.createdAt,
      ...(node.status === 'waiting' ? { waitingSince: node.waitingSince } : {}),
      startedAt: showTimer ? (node.status === 'waiting_external' ? node.waitingSince : null) ?? node.startedAt : null,
      durationSec: isDone ? node.durationSec : null,
      finishedAt: isDone ? endedAt(node) : null,
      canView: node.kind !== 'pseudo',
      children: (childrenMap.get(node.id) ?? []).sort(compareNodes).map(toView),
    }
    if (!isRoot) {
      if (node.projectName) view.projectName = node.projectName
      if (node.sessionKey) view.sessionKey = node.sessionKey
      if (node.crossBot) view.crossBot = true
      if (node.dependencyParent) {
        view.dependencyParent = node.dependencyParent
        view.botName = node.botName ?? board.nodes[node.parentId ?? '']?.name
      }
      view.activityAt = node.activityAt
      view.recencyAt = node.recencyAt ?? null
      view.selfRunning = node.selfRunning ?? false
    }
    if (isWaitingFamily(node.status) && node.kind === 'session' && node.waitItem) view.waitItem = node.waitItem
    if (node.kind === 'bot') {
      view.initial = botInitial(node.name)
    }
    return view
  }

  const roots = Object.values(board.nodes)
    .filter((node) => (node.kind === 'bot' || node.kind === 'pseudo') && !node.parentId)
    .sort(compareRoots)
    .map(toView)

  const stats: BoardStats = {
    liveSessions: 0, runningWorkers: 0, queuedWorkers: 0, waiting: 0, waitingExternal: 0,
    today: finishedToday(board, now),
  }
  const walk = (node: BoardViewNode): void => {
    if (node.kind === 'session' && node.status !== 'done') stats.liveSessions += 1
    if (node.kind === 'worker') {
      if (node.status === 'queued') stats.queuedWorkers += 1
      else if (node.status === 'working') stats.runningWorkers += 1
    }
    if (node.status === 'waiting') stats.waiting += 1
    else if (node.status === 'waiting_external') stats.waitingExternal += 1
    for (const child of node.children) walk(child)
  }
  for (const root of roots) walk(root)

  return { generatedAt: now, stats, roots }
}
