// Local desktop runtime methods used by Orca's structured-session restore and tab activation.
// Never expose a generic RPC or accept a workspace, method or session id from the panel.
import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveSessionDbPath } from './session-models.ts'
import { asArray, type JsonObject } from './orca-values.ts'

type Method = 'worktree.ps' | 'plugins.open' | 'agentSession.reveal' | 'session.tabs.list' | 'session.tabs.activate' | 'worktree.activate'
type Call = (method: Method, params: JsonObject) => Promise<JsonObject>

function localRuntime(): Call {
  const profile = process.env.ORCA_USER_DATA_PATH
  const db = !profile && resolveSessionDbPath()
  if (!profile && !db) throw new Error('No local profile')
  const path = join(profile || dirname(db as string), 'orca-runtime.json')
  const file = lstatSync(path)
  const uid = process.getuid?.()
  if (uid == null || !file.isFile() || file.uid !== uid || file.mode & 0o077) throw new Error()
  const meta = JSON.parse(readFileSync(path, 'utf8'))
  const endpoint = meta.transports.find((entry: JsonObject) => entry.kind === 'unix')?.endpoint
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/')) throw new Error('No local socket')
  const dir = lstatSync(dirname(endpoint))
  const socket = lstatSync(endpoint)
  if (!dir.isDirectory() || dir.uid !== uid || dir.mode & 0o077 || !socket.isSocket() || socket.uid !== uid || !meta.authToken) throw new Error()

  return (method, params) => new Promise((resolve, reject) => {
    const id = randomUUID()
    const stream = createConnection(endpoint)
    let data = ''
    stream.setEncoding('utf8')
    stream.setTimeout(4000, () => stream.destroy(Object.assign(new Error('timeout'), { code: 'runtime_timeout' })))
    stream.on('error', reject)
    stream.on('close', () => reject(new Error('closed')))
    stream.on('connect', () => stream.write(JSON.stringify({ id, method, params, authToken: meta.authToken }) + '\n'))
    stream.on('data', chunk => {
      data += chunk
      if (data.length > 8_000_000) return stream.destroy()
      if (!data.includes('\n')) return
      stream.destroy()
      try {
        const reply = JSON.parse(data)
        if (reply.id !== id || reply._meta?.runtimeId !== meta.runtimeId) throw new Error()
        if (!reply.ok) return reject(Object.assign(new Error('RPC failed'), { code: reply.error?.code }))
        resolve(reply.result)
      } catch { reject(Object.assign(new Error('invalid reply'), { code: 'bad_output' })) }
    })
  })
}

// Same local methods as worktree ps and plugin open. Avoid two CLI startups
// between the host replacing the sidebar tab and our one-shot restoration.
export async function currentWorkspace(call = localRuntime()): Promise<string | null> {
  const result = await call('worktree.ps', { limit: 1000 })
  return asArray<JsonObject>(result.worktrees).find(row => row.isActive)?.worktreeId ?? null
}

export async function showMonitor(fallback: () => Promise<void>): Promise<void> {
  let call: Call
  try { call = localRuntime() } catch { return fallback() }
  // A lost response does not mean the host failed to open the panel.
  await call('plugins.open', { pluginKey: 'local.agent-session-monitor', panelId: 'monitor' })
}

export async function openStructuredChat(sessionId: string, workspaceId: string, call = localRuntime(),
  openFolder?: (workspaceId: string) => Promise<boolean>): Promise<boolean> {
  const chat = await call('agentSession.reveal', { sessionId })
  if (!chat.ok || chat.readable === false || chat.sessionId !== sessionId || chat.workspaceId !== workspaceId) return false
  const folder = workspaceId.startsWith('folder:')
  const worktree = folder ? workspaceId : 'id:' + workspaceId
  const list = () => call('session.tabs.list', { worktree })
  const tab = asArray<JsonObject>((await list()).tabs).find(t => t.type === 'agent-session' && t.sessionId === sessionId)
  if (!tab?.id) return false
  if (folder) {
    // Only the desktop can show a folder. Activating its tab alone leaves the old workspace visible.
    if (!openFolder || !await openFolder(workspaceId)) throw Object.assign(new Error(), { code: 'folder_open_failed' })
  } else {
    const activated = await call('worktree.activate', { worktree, navigation: 'host' })
    if (!activated.activated || activated.worktreeId !== workspaceId) return false
  }
  // Desktop adoption is asynchronous. Never repeat a focus request while waiting for evidence.
  await call('session.tabs.activate', { worktree, tabId: tab.id, navigation: 'host', intent: 'user' })
  for (const ms of [0, 80, 180, 350]) {
    if (ms) await delay(ms)
    const state = await list()
    if (state.activeTabId === tab.id && asArray<JsonObject>(state.tabs).some(t => t.id === tab.id && t.sessionId === sessionId)
      && (!folder || await currentWorkspace(call) === workspaceId)) return true
  }
  throw Object.assign(new Error(), { code: 'activation_unconfirmed' })
}
