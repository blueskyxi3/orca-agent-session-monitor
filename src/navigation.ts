import { openStructuredChat } from './structured-chat.ts'
import type { Observation } from './collector.ts'
import type { OrcaCli } from './orca-cli.ts'
import { asArray, str, type JsonObject } from './orca-values.ts'

export type Target = { structuredWorkspace?: string; botId?: string; sessionId?: string; terminalId?: string; terminalPane?: boolean }
export const NO_TARGET = '宿主未提供此会话的精确跳转入口，或会话已离线。'

export function targetsFor(observation: Observation): Map<string, Target> {
  const targets = new Map<string, Target>()
  const add = (key: string, sessionId: string | null, terminalId?: string | null) => {
    const session = sessionId ? observation.sessionMeta[sessionId] : undefined
    const botId = session?.listedChat && session.chatId === sessionId ? session.botId ?? undefined : undefined
    if (!botId && sessionId && session?.structuredWorkspace) {
      targets.set(key, { sessionId, structuredWorkspace: session.structuredWorkspace })
    } else if (botId || session?.terminalPane || terminalId) {
      targets.set(key, { botId, sessionId: sessionId ?? undefined, terminalId: terminalId ?? undefined, terminalPane: session?.terminalPane })
    }
  }
  for (const session of Object.values(observation.sessionMeta)) add('session:' + session.orcaSessionId, session.orcaSessionId)
  for (const worker of observation.workers) {
    const { assigneeBotId, assigneeSessionId, assigneeTerminalPane } = worker
    if (assigneeSessionId && assigneeSessionId === worker.creatorSessionId) continue
    if (assigneeSessionId && worker.structuredWorkspace) {
      targets.set('worker:' + worker.dispatchId, { sessionId: assigneeSessionId, structuredWorkspace: worker.structuredWorkspace })
      continue
    }
    const terminalId = worker.status !== 'done' ? worker.terminalId ?? undefined : undefined
    if ((assigneeSessionId && (assigneeBotId || assigneeTerminalPane)) || terminalId) {
      targets.set('worker:' + worker.dispatchId, {
        botId: assigneeBotId, sessionId: assigneeSessionId ?? undefined, terminalPane: assigneeTerminalPane, terminalId,
      })
    }
  }
  return targets
}

export async function navigate(target: Target, cli: OrcaCli, openChat: (bot: string, id: string) => Promise<unknown>,
  focus: (id: string) => Promise<boolean>, openFolder?: (workspaceId: string) => Promise<boolean>): Promise<boolean> {
  if (target.structuredWorkspace && target.sessionId) return openStructuredChat(target.sessionId, target.structuredWorkspace, undefined, openFolder)
  if (target.botId && target.sessionId) {
    const result = await openChat(target.botId, target.sessionId) as JsonObject | null
    return result?.sessionId === target.sessionId && result.focused === true
  }
  if (target.terminalPane && target.sessionId) {
    const result = await cli.run('agentList') as JsonObject
    const agent = asArray<JsonObject>(result.agents).find(row =>
      row.kind === 'terminal' && row.orcaSessionId === target.sessionId && (!row.hostId || row.hostId === 'local'))
    if (!agent?.paneKey || !agent.worktreeId) return false
    const list = await cli.run('terminalList') as JsonObject
    const terminal = asArray<JsonObject>(list.terminals).find(row =>
      !row.orphaned && row.worktreeId === agent.worktreeId && row.tabId && row.leafId && `${row.tabId}:${row.leafId}` === agent.paneKey)
    const handle = str(terminal?.handle)
    return handle ? focus(handle) : false
  }
  return target.terminalId ? focus(target.terminalId) : false
}
