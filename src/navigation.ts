import type { Observation } from './collector.ts'
import type { OrcaCli } from './orca-cli.ts'
import { asArray, str, type JsonObject } from './orca-values.ts'

export type Target = { history?: { dispatchId: string; taskId: string; workspace: string }; structuredWorkspace?: string; nativeChat?: boolean; verifyBotChat?: boolean; botId?: string; sessionId?: string; terminalId?: string; terminalPane?: boolean; worktreeId?: string }
export const NO_TARGET = '宿主未提供此会话的精确跳转入口，或会话已离线。'
export const NO_CHAT_FOCUS = '当前 Orca 无法定位此 Worker 的原生聊天。请在其工作区手动选择聊天标签。'

export function targetsFor(observation: Observation, canFocusChat = false): Map<string, Target> {
  const targets = new Map<string, Target>()
  const add = (key: string, sessionId: string | null, terminalId?: string | null) => {
    const session = sessionId ? observation.sessionMeta[sessionId] : undefined
    const botId = session?.listedChat && session.chatId === sessionId ? session.botId ?? undefined : undefined
    if (sessionId && session?.unlistedBotHomeChat && session.botId) {
      targets.set(key, { botId: session.botId, sessionId, verifyBotChat: true })
    } else if (!botId && sessionId && session?.structuredWorkspace) {
      targets.set(key, { sessionId, structuredWorkspace: session.structuredWorkspace })
    } else if (botId || session?.terminalPane || terminalId) {
      targets.set(key, { botId, sessionId: sessionId ?? undefined, terminalId: terminalId ?? undefined, terminalPane: session?.terminalPane })
    }
  }
  for (const session of Object.values(observation.sessionMeta)) add('session:' + session.orcaSessionId, session.orcaSessionId)
  for (const worker of observation.workers) {
    const { assigneeBotId, assigneeSessionId, assigneeTerminalPane } = worker
    if (assigneeSessionId && assigneeSessionId === worker.creatorSessionId) continue
    if (canFocusChat && assigneeSessionId && worker.structuredWorkspace && !assigneeBotId) {
      targets.set('worker:' + worker.dispatchId, {
        nativeChat: true, sessionId: assigneeSessionId, worktreeId: worker.structuredWorkspace,
      })
      continue
    }
    const terminalId = worker.status !== 'done' ? worker.terminalId ?? undefined : undefined
    if ((assigneeSessionId && (assigneeBotId || assigneeTerminalPane)) || terminalId) {
      targets.set('worker:' + worker.dispatchId, {
        botId: assigneeBotId, sessionId: assigneeSessionId ?? undefined, terminalPane: assigneeTerminalPane, terminalId,
        worktreeId: worker.worktreeId ?? undefined,
      })
    } else if (worker.status === 'done' && worker.taskId && worker.historyWorkspace) {
      targets.set('worker:' + worker.dispatchId, {
        history: { dispatchId: worker.dispatchId, taskId: worker.taskId, workspace: worker.historyWorkspace },
      })
    }
  }
  return targets
}

export async function readWorkerHistory(target: NonNullable<Target['history']>, cli: OrcaCli) {
  const result = await cli.run('workerRead', { dispatchId: target.dispatchId }) as JsonObject
  const projection = result.projection
  if (result.source !== 'transcript' || result.dispatchId !== target.dispatchId
    || projection?.dispatchId !== target.dispatchId || projection?.taskId !== target.taskId
    || projection?.host?.kind !== 'local' || projection?.workspace?.id !== target.workspace) return null
  const messages = asArray<JsonObject>(result.transcript?.messages).slice(0, 12).flatMap(message => {
    if (message.role !== 'user' && message.role !== 'assistant') return []
    const text = asArray<JsonObject>(message.blocks)
      .filter(block => block.type === 'text' && typeof block.text === 'string')
      .map(block => block.text.slice(0, 3000)).join('\n').slice(0, 3000)
    return text.trim() ? [{ role: message.role, text }] : []
  })
  return messages.length ? { dispatchId: target.dispatchId, messages } : null
}

export async function navigate(target: Target, cli: OrcaCli, openChat: (bot: string, id: string) => Promise<unknown>,
  focus: (id: string) => Promise<boolean>, openWorkspace?: (workspaceId: string) => Promise<boolean>,
  focusChat?: (sessionId: string) => Promise<boolean>): Promise<boolean> {
  if (target.nativeChat) {
    if (!focusChat || !target.sessionId || !target.worktreeId) return false
    const result = await cli.run('agentList') as JsonObject
    const matches = asArray<JsonObject>(result.agents).filter(row =>
      row.orcaSessionId === target.sessionId && (!row.hostId || row.hostId === 'local'))
    if (matches.length !== 1 || matches[0].kind !== 'chat' || matches[0].worktreeId !== target.worktreeId) return false
    return focusChat(target.sessionId)
  }
  if (target.structuredWorkspace && target.sessionId) return openWorkspace ? openWorkspace(target.structuredWorkspace) : false
  if (target.botId && target.sessionId) {
    if (target.verifyBotChat) {
      const result = await cli.run('botChats', { name: target.botId }) as JsonObject
      if (asArray<JsonObject>(result.chats).filter(chat => chat.id === target.sessionId).length !== 1) return false
    }
    const result = await openChat(target.botId, target.sessionId) as JsonObject | null
    return result?.sessionId === target.sessionId && result.focused === true
  }
  if (target.terminalPane && target.sessionId) {
    const result = await cli.run('agentList') as JsonObject
    const agents = asArray<JsonObject>(result.agents).filter(row =>
      row.kind === 'terminal' && row.orcaSessionId === target.sessionId && (!row.hostId || row.hostId === 'local')
      && (!target.worktreeId || row.worktreeId === target.worktreeId))
    const [agent] = agents
    if (agents.length !== 1 || !agent?.paneKey || !agent.worktreeId) return false
    const list = await cli.run('terminalList') as JsonObject
    const terminals = asArray<JsonObject>(list.terminals).filter(row =>
      !row.orphaned && row.connected !== false && row.worktreeId === agent.worktreeId
      && row.tabId && row.leafId && `${row.tabId}:${row.leafId}` === agent.paneKey)
    const handle = terminals.length === 1 ? str(terminals[0]?.handle) : null
    return handle ? focus(handle) : false
  }
  return target.terminalId ? focus(target.terminalId) : false
}
