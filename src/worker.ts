import { setTimeout as delay } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { createAvatarReader } from './avatars.ts'
import { buildBoard, buildSnapshot, createBoardMemory } from './board.ts'
import { createLiveCollector, type Collector } from './collector.ts'
import { readHandoffs } from './handoffs.ts'
import { workspaceRead } from './workspace-read.ts'
import { delta } from './delta.ts'
import { createOrcaCliClient, openBotChat, execJson, resolveOrcaCli } from './orca-cli.ts'
import { navigate, NO_CHAT_FOCUS, NO_TARGET, targetsFor, type Target } from './navigation.ts'
import { diagnosticReason } from './diagnostics.ts'
import { WORKER_CACHE_KEY } from './worker-history.ts'
import type { BoardGetResponse, BoardSnapshot, Packet } from './protocol.ts'

export function createMonitor(collector: Collector, avatars: ReturnType<typeof createAvatarReader>, handoffs?: typeof readHandoffs,
  canFocusChat = false) {
  const memory = createBoardMemory()
  let last: BoardSnapshot | undefined
  let previous: BoardSnapshot | undefined
  let inFlight: Promise<BoardGetResponse> | undefined
  let targets = new Map<string, Target>()

  async function refresh(): Promise<BoardGetResponse> {
    try {
      const observation = await collector.collect()
      const at = Math.max(Date.now(), (last?.generatedAt ?? 0) + 1)
      // Primary reads fail independently. Keep the board only when those reads leave it empty.
      if (last?.roots.length && !observation.sessions.length && !observation.workers.length
        && observation.warnings.some(warning => /^(Bot 列表|工作区列表|Agent 会话列表|Worker 列表) 读取失败/.test(warning))) {
        return {
          ok: false,
          snapshot: last ?? buildSnapshot({ nodes: {}, complete: false }, 0),
          failedBots: observation.failedBots, warnings: observation.warnings,
        }
      }
      const next = buildSnapshot(buildBoard(observation, at, memory, await handoffs?.()), at)
      targets = targetsFor(observation, canFocusChat)
      const pictures = await avatars.scan(new Set(observation.bots.map(bot => bot.id)))
      for (const node of next.roots) {
        if (node.kind === 'bot') node.avatar = pictures.get(node.id.slice(4))
      }
      const workerReasons = new Map(observation.workers.map(w =>
        ['worker:' + w.dispatchId, w.unavailableReason ?? (w.structuredWorkspace ? NO_CHAT_FOCUS : undefined)]))
      const manualWorkers = new Map(observation.workers.flatMap(w => {
        const parent = w.creatorSessionId && observation.sessionMeta[w.creatorSessionId]
        if (w.status === 'done' || !w.structuredWorkspace || !w.assigneeSessionId ||
            w.assigneeSessionId === w.creatorSessionId || !parent || !parent.listedChat ||
            parent.chatId !== w.creatorSessionId || !parent.botName || !parent.title) return []
        return [['worker:' + w.dispatchId, { bot: parent.botName, chat: parent.title }] as const]
      }))
      const mark = (node: BoardSnapshot['roots'][number]) => {
        node.canView = targets.has(node.id)
        if (!node.canView && node.kind === 'worker') {
          node.manualWorker = manualWorkers.get(node.id)
          node.openReason = workerReasons.get(node.id) ?? '未找到此 Worker 的独立聊天或存活终端。'
        }
        if (!node.canView && node.kind === 'session') {
          const session = observation.sessionMeta[node.id.slice('session:'.length)]
          node.openReason = session ? session.unavailableReason ?? (session.structuredWorkspace ? NO_CHAT_FOCUS : '未找到匹配的 Bot 聊天或存活终端。')
            : '仅用于展示派工上下文，未取得发起会话记录。'
        }
        node.children.forEach(mark)
      }
      next.roots.forEach(mark)
      previous = last
      last = next
      return {
        ok: true,
        snapshot: next,
        failedBots: observation.failedBots, warnings: observation.warnings,
      }
    } catch (error) {
      return {
        ok: false,
        snapshot: last ?? buildSnapshot({ nodes: {}, complete: false }, 0),
        error: diagnosticReason(error),
      }
    }
  }

  const monitor = {
    get() {
      inFlight ??= refresh().finally(() => { inFlight = undefined })
      return inFlight
    },
    avatar(id: string, key: string) {
      return avatars.image(id, key)
    },
  }
  return {
    ...monitor,
    async target(id: string) {
      if (!last) await monitor.get()
      return targets.get(id)
    },
    async envelope(since?: number) {
      const base = last?.generatedAt === since ? last : previous?.generatedAt === since ? previous : undefined
      const { snapshot, ...response } = await monitor.get()
      if (!response.ok) return response
      return base ? { ...response, delta: delta(base, snapshot) } : { ...response, snapshot }
    },
  }
}

// The renderer can switch to Bot Home before worktree.ps publishes the new
// workspace. Recheck the observation, never the open command.
export async function restoreAfterSwitch(
  previous: string, navigating: boolean, active: () => Promise<string | null>,
  stillHidden: () => boolean, show: () => Promise<void>, wait = (ms: number) => delay(ms),
): Promise<boolean> {
  if (!previous) return false
  for (const ms of navigating ? [0, 30, 60, 100, 180, 320] : [100]) {
    if (ms) await wait(ms)
    if (!stillHidden()) return false
    const current = await active()
    if (!stillHidden()) return false
    if (current && current !== previous) {
      await show()
      return true
    }
  }
  return false
}

export default function activate(orca: OrcaWorkerApi): void {
  const cli = createOrcaCliClient()
  const read = workspaceRead(cli, selector => execJson(resolveOrcaCli(),
    ['worktree', 'set', '--worktree', selector, '--read', '--environment', 'local', '--json']))
  orca.panels.handle('board.readChoices', () => read.choices())
  orca.panels.handle('board.readWorkspace', input => read.confirm(input.token))
  const collector = createLiveCollector({
    cli,
    log: message => orca.log(message),
    workerCache: {
      load: () => orca.storage.get(WORKER_CACHE_KEY),
      save: value => orca.storage.set(WORKER_CACHE_KEY, value),
    },
  })
  const host = orca.host as OrcaWorkerApi['host'] & {
    call(method: 'agent.openChat', params: { orcaSessionId: string; workspaceId: string }): Promise<{ focused: boolean }>
    call(method: 'chat.focus', params: { sessionId: string; reopenInWorkspace: string }): Promise<{ focused: boolean }>
  }
  const focusChat = host?.has('agent.openChat')
    ? async (sessionId: string, worktreeId: string) =>
        (await host.call('agent.openChat', { orcaSessionId: sessionId, workspaceId: worktreeId })).focused === true
    : host?.has('chat.focus')
      ? async (sessionId: string, worktreeId: string) =>
          (await host.call('chat.focus', { sessionId, reopenInWorkspace: worktreeId })).focused === true
      : undefined
  const monitor = createMonitor(collector, createAvatarReader(), readHandoffs, Boolean(focusChat))
  async function activeWorkspace() {
    const result = await cli.run('worktreePs') as { worktrees: { isActive: boolean; worktreeId: string }[] }
    return result.worktrees.find(row => row.isActive)?.worktreeId ?? null
  }
  let visibility = 0
  orca.panels.handle('board.workspace', () => {
    visibility++ // Visible again: cancel any pending check from a previous hide.
    return activeWorkspace()
  })
  orca.panels.handle('board.restore', async input => {
    const revision = ++visibility
    return restoreAfterSwitch(input.previous, input.navigating, activeWorkspace, () => visibility === revision, async () => {
      const bin = resolveOrcaCli()
      const list = await execJson(bin, ['plugin', 'list', '--environment', 'local', '--json']) as { plugins: { pluginKey: string }[] }
      const matches = list.plugins.filter(p => ['local.agent-session-monitor', 'blueskyxi3.agent-session-monitor'].includes(p.pluginKey))
      // Never reopen another installation when both local and catalog copies exist.
      if (matches.length !== 1 || visibility !== revision) throw new Error('Panel unavailable')
      await execJson(bin, ['plugin', 'open', matches[0].pluginKey, '--panel', 'monitor', '--environment', 'local', '--json'])
    })
  })
  orca.panels.handle('board.open', async input => {
    if (typeof input?.id !== 'string' || !/^(?:session|worker):[\w:.-]{1,240}$/.test(input.id)) return { ok: false, reason: NO_TARGET }
    try {
      const target = await monitor.target(input.id)
      const ok = target && await navigate(target, cli, openBotChat, async terminalId =>
        orca.host.has('terminal.focus') && (await orca.host.call('terminal.focus', { terminalId })).focused,
        focusChat)
      return ok ? { ok: true, openedAt: Date.now() } : { ok: false, reason: NO_TARGET }
    } catch (error) {
      return { ok: false, reason: diagnosticReason(error) }
    }
  })
  const replies = new Map<number, string>()
  let sequence = 0
  function packet(data: string, token: number, offset: number): Packet {
    const end = offset + 160_000
    return { part: data.slice(offset, end), next: end < data.length ? end : null, token }
  }
  orca.panels.handle('board.get', async input => {
    const data = JSON.stringify(await monitor.envelope(input?.since))
    const token = ++sequence
    const first = packet(data, token, 0)
    if (first.next !== null) {
      if (replies.size >= 4) replies.delete(replies.keys().next().value!)
      replies.set(token, data)
    }
    return first
  })
  orca.panels.handle('board.page', input => {
    const data = replies.get(input?.token)
    if (!data || !Number.isSafeInteger(input.offset) || input.offset < 0 || input.offset >= data.length) return null
    const page = packet(data, input.token, input.offset)
    if (page.next === null) replies.delete(input.token)
    return page
  })
  orca.panels.handle('board.avatar', async input => {
    if (typeof input?.id !== 'string' || typeof input.key !== 'string'
      || !Number.isSafeInteger(input.offset) || input.offset < 0) return null
    const data = await monitor.avatar(input.id, input.key)
    if (!data || input.offset >= data.length) return null
    const end = input.offset + 256 * 1024
    return { part: data.slice(input.offset, end), next: end < data.length ? end : null }
  })
}
