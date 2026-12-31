// The panel <-> worker contract. Kept in one place so the worker and the panel agree.

export type NodeKind = 'bot' | 'pseudo' | 'session' | 'worker'
export type NodeStatus = 'working' | 'waiting' | 'waiting_external' | 'queued' | 'done'

export type Avatar = { key: string; color?: string; emoji?: string }

/** The open Orca item that explains a session's wait note, addressable in the board. */
export type WaitItemTarget = {
  botId: string
  number: number
}

export type BoardViewNode = {
  projectName?: string
  dependencyParent?: string
  botName?: string
  sessionKey?: string
  crossBot?: boolean
  id: string
  kind: NodeKind
  name: string
  status: NodeStatus
  waitNote?: string | null
  waitingSince?: number | null
  /** Open Orca item shown in waitNote (click to open its session and sidebar item). */
  waitItem?: WaitItemTarget | null
  /** 会话的位置说明，或用于区分同名工作区分组的本地路径。 */
  where?: string | null
  /** Session/Worker agent label: `<provider> · <model>`, `<provider>` or `<model>` */
  agent?: string | null
  /** Real task/session creation time (epoch ms) used for chronological ordering. */
  createdAt?: number | null
  /** Epoch milliseconds; only for ticking live nodes (workers/queued are omitted when unset). */
  startedAt?: number | null
  /** Last activity (epoch ms) reported by Orca. */
  activityAt?: number | null
  /** Newest observed timestamp for filtering. Null when Orca did not supply one. */
  recencyAt?: number | null
  /** Whole seconds; present on finished nodes. */
  durationSec?: number | null
  /** Finished nodes only (epoch ms). For a session this is its last activity, the closest Orca reports. */
  finishedAt?: number | null
  initial?: string | null
  avatar?: Avatar
  selfRunning?: boolean
  workspaceOnly?: boolean
  historyOnly?: boolean
  canView: boolean
  openReason?: string
  children: BoardViewNode[]
}

/** Tasks that finished since local midnight and are still finished, closed ones included. */
export type TodayStats = {
  workers: number
  /** Approximate: Orca only reports a finished session's last activity. */
  sessions: number
  /** Median run time of those Workers in whole seconds; null when none has a known duration. */
  workerMedianSec: number | null
  /** Some history could not be read, so the counts are lower bounds. */
  partial: boolean
}

export type BoardStats = {
  liveSessions: number
  runningWorkers: number
  queuedWorkers: number
  waiting: number
  waitingExternal: number
  today: TodayStats
}

export type BoardSnapshot = {
  /** When the tasks were read from Orca (epoch ms); 0 while nothing has been read yet. */
  generatedAt: number
  stats: BoardStats
  roots: BoardViewNode[]
}

export type BoardGetResponse = {
  ok: boolean
  snapshot: BoardSnapshot
  error?: string
  failedBots?: number
  warnings?: string[]
}

export type RowRecord = Omit<BoardViewNode, 'children'> & { children: string[] }

export type BoardDelta = {
  base: number
  generatedAt: number
  stats: BoardStats
  roots: string[]
  upsert: RowRecord[]
  remove: string[]
}

export type Packet = { part: string; next: number | null; token: number }

declare module 'orca' {
  interface PluginPanelEvents {
    'board.progress': number
  }
  interface PluginRequests {
    'board.readChoices': { input: {}; output: { token: string; label: string }[] }
    'board.readWorkspace': { input: { token: string }; output: 'clear' | 'unavailable' | 'changed' | 'unread' | 'unknown' }
    'board.workspace': { input: {}; output: string | null }
    'board.restore': { input: { previous: string; navigating: boolean }; output: boolean }
    'board.get': { input: { since?: number }; output: Packet }
    'board.open': { input: { id: string }; output: { ok: boolean; reason?: string; workspaceOnly?: boolean; openedAt?: number; history?: { dispatchId: string; messages: { role: string; text: string }[] } } }
    'board.page': { input: { token: number; offset: number }; output: Packet | null }
    'board.avatar': {
      input: { id: string; key: string; offset: number }
      output: { part: string; next: number | null } | null
    }
  }
}
