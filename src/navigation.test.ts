import { assert, test } from 'orca/testing'
import { buildObservation } from './collector.ts'
import { agent, BOT_DEV, CHATS, WORKTREES, finishedWorker, makeObservation, observedSession, observedWorker } from './fixtures.ts'
import { navigate, targetsFor } from './navigation.ts'
import { diagnosticLabel, diagnosticReason } from './diagnostics.ts'

test('a Worker maps only to its own verified chat or terminal', async () => {
  const parent = observedSession('parent', { listedChat: true, chatId: 'parent', botId: 'bot' })
  const targets = targetsFor(makeObservation({
    sessionMeta: { parent },
    workers: [
      observedWorker('none', { creatorSessionId: 'parent', terminalId: null, assigneeSessionId: null }),
      observedWorker('own', { creatorSessionId: 'parent', assigneeSessionId: 'own', assigneeBotId: 'bot', structuredWorkspace: 'w' }),
    ],
  }))
  assert.equal(targets.has('worker:none'), false)
  assert.equal(targets.has('worker:own'), false)
  const ordinary = targets.get('session:parent')!
  const unexpected = async (): Promise<never> => { throw new Error('unexpected fallback') }
  assert.equal(await navigate(ordinary, { run: unexpected }, async (_bot, id) => ({ sessionId: id, focused: true }), unexpected), true)
  assert.equal(await navigate(ordinary, { run: unexpected }, async () => ({ sessionId: 'own', focused: true }), unexpected), false)
})

test('live terminal focus rejects another session or a terminal in another workspace', async () => {
  const target = { sessionId: 'own', terminalPane: true, terminalId: 'old', worktreeId: 'w' }
  const cli = { run: async (command: string) => command === 'agentList'
    ? { agents: [{ kind: 'terminal', orcaSessionId: 'own', paneKey: 'tab:leaf', worktreeId: 'w' }] }
    : { terminals: [
      { tabId: 'tab', leafId: 'leaf', worktreeId: 'other', handle: 'wrong' },
      { tabId: 'shell', leafId: 'leaf', worktreeId: 'w', handle: 'shell' },
      { tabId: 'tab', leafId: 'leaf', worktreeId: 'w', handle: 'closed', connected: false },
      { tabId: 'tab', leafId: 'leaf', worktreeId: 'w', handle: 'right' },
    ] } }
  assert.equal(await navigate(target, cli, async () => null, async id => id === 'right'), true)
  assert.equal(await navigate({ ...target, worktreeId: 'moved' }, cli, async () => null, async () => true), false)
  assert.equal(await navigate(target, { run: async () => ({ agents: [] }) }, async () => null, async () => true), false)
})

test('diagnostics expose actionable error classes and redact paths and credentials', () => {
  assert.equal(diagnosticReason({ code: 'timeout', message: 'token=secret /Users/private' }), 'Orca 响应超时，等待后台重试')
  assert.ok(!diagnosticLabel('Bot /Users/private/path').includes('/Users'))
  assert.ok(!diagnosticLabel('Bot token=abcdef').includes('abcdef'))
})

test('an unlisted native Worker cannot open its workspace or its parent chat', () => {
  const workers = [
    observedWorker('nested', { creatorDispatchId: 'outer', creatorSessionId: 'outer-chat',
      status: 'done', assigneeSessionId: 'child', structuredWorkspace: 'project' }),
    observedWorker('bad', { creatorSessionId: 'outer-chat', assigneeSessionId: 'outer-chat', structuredWorkspace: 'project' }),
  ]
  const targets = targetsFor(makeObservation({ workers }))
  assert.equal(targets.has('worker:bad'), false)
  assert.equal(targets.has('worker:nested'), false)
})

test('native focus selects only the dispatched chat in its verified project and requires acknowledgement', async () => {
  const child = observedWorker('nested', { creatorSessionId: 'bot', assigneeSessionId: 'child',
    structuredWorkspace: 'project', terminalId: null, status: 'working' })
  const observation = makeObservation({ workers: [child] })
  assert.equal(targetsFor(observation).has('worker:nested'), false)
  const target = targetsFor(observation, true).get('worker:nested')!
  const unexpected = async (): Promise<never> => { throw new Error('unexpected navigation') }
  const agent = { kind: 'chat', orcaSessionId: 'child', worktreeId: 'project', hostId: 'local' }
  const agents = [{ ...agent, orcaSessionId: 'sibling' }, { ...agent, orcaSessionId: 'bot', worktreeId: 'home' }, agent]
  const cli = { run: async () => ({ agents }) }
  assert.equal(await navigate(target, cli, unexpected, unexpected, async id => id === 'child'), true)
  assert.equal(await navigate(target, cli, unexpected, unexpected, async () => false), false)
  for (const replacement of [{ worktreeId: 'moved' }, { hostId: 'remote' }, { kind: 'terminal' }]) {
    const stale = { run: async () => ({ agents: [{ ...agent, ...replacement }] }) }
    assert.equal(await navigate(target, stale, unexpected, unexpected, unexpected), false)
  }
  const closed = { run: async () => ({ agents: [{ ...agent, orcaSessionId: 'other' }] }) }
  assert.equal(await navigate(target, closed, unexpected, unexpected,
    async (id, workspace) => id === 'child' && workspace === 'project'), true)
  assert.equal(await navigate(target, closed, unexpected, unexpected, async () => false), false)
  child.assigneeSessionId = 'bot'
  assert.equal(targetsFor(observation, true).has('worker:nested'), false)
})


test('local project and unlisted Bot chats use their own verified records, listed chats retain Bot navigation', () => {
  const model = (localWorkspace: string) => ({ provider: 'pi', model: null, createdAt: null, localWorkspace })
  const targets = targetsFor(buildObservation({
    now: 2000, bots: [BOT_DEV], chats: CHATS, worktrees: WORKTREES, workers: [],
    agents: [
      agent({ orcaSessionId: 'direct', worktreeId: 'folder:direct' }),
      agent({ orcaSessionId: 'side', worktreeId: 'wt-dev-1' }),
      agent({ orcaSessionId: 'chat-task-dev' }),
      agent({ orcaSessionId: 'moved' }), agent({ orcaSessionId: 'missing' }),
      agent({ orcaSessionId: 'remote', hostId: 'remote' }),
    ],
    sessionModels: {
      direct: model('folder:direct'), side: model('wt-dev-1'), 'chat-task-dev': model('folder:bot-dev'),
      moved: model('other'), remote: model('folder:bot-dev'),
    },
  }))
  assert.equal(targets.has('session:direct'), false)
  assert.equal(targets.has('session:side'), false)
  assert.equal(targets.get('session:chat-task-dev')?.botId, BOT_DEV.id)
  assert.equal(targets.size, 1)
})

test('released Worker requires matching dispatch identity, host and chat workspace', () => {
  const target = (incarnation: string, workspace = 'project', host = 'local') => targetsFor(buildObservation({
    now: 2000, bots: [BOT_DEV], chats: CHATS, worktrees: [], agents: [],
    workers: [finishedWorker({ dispatchId: 'old', resource: { worktreeId: 'project' },
      agentTerminalHandle: null, projection: { host: { kind: host } } })],
    dispatches: { old: { assignee_orca_session_id: 'chat-task-dev', creator_orca_session_id: 'parent', process_incarnation: incarnation } },
    sessionModels: { 'chat-task-dev': { localWorkspace: workspace, provider: 'pi', model: null, createdAt: null } },
  }), true).get('worker:old')
  assert.deepEqual(target('structured:chat-task-dev'), { nativeChat: true, worktreeId: 'project', sessionId: 'chat-task-dev' })
  assert.equal(target('structured:parent'), undefined)
  assert.equal(target('structured:chat-task-dev', 'moved'), undefined)
  assert.equal(target('structured:chat-task-dev', 'project', 'remote'), undefined)
})

test('cross-Bot Workers never use Bot Home, including when exact focus is unavailable or rejected', async () => {
  const worker = observedWorker('child', { assigneeSessionId: 'child', assigneeBotId: 'other-bot',
    creatorSessionId: 'parent', structuredWorkspace: 'project', terminalId: null })
  const observation = makeObservation({ workers: [worker] })
  const unexpected = async (): Promise<never> => { throw new Error('unexpected fallback') }
  for (const status of ['working', 'queued', 'waiting', 'done'] as const) {
    worker.status = status
    assert.equal(targetsFor(observation).has('worker:child'), false)
    const target = targetsFor(observation, true).get('worker:child')!
    assert.deepEqual(target, { nativeChat: true, sessionId: 'child', worktreeId: 'project' })
    assert.equal(await navigate(target, { run: async () => ({ agents: [] }) }, unexpected, unexpected, async () => false), false)
  }
  worker.structuredWorkspace = undefined
  assert.equal(targetsFor(observation, true).has('worker:child'), false)
})

test('an uncached Bot Home chat is opened only after an exact fresh match', async () => {
  const sessionId = 'fresh-bot-chat'
  const observation = buildObservation({
    now: 2000, bots: [BOT_DEV], chats: CHATS, worktrees: WORKTREES, workers: [],
    agents: [agent({ orcaSessionId: sessionId, title: '修复登录问题' })],
    sessionModels: {
      [sessionId]: { localWorkspace: 'folder:bot-dev', provider: 'pi', model: null, createdAt: null },
    },
  })
  const target = targetsFor(observation).get('session:' + sessionId)!
  assert.deepEqual(target, { botId: BOT_DEV.id, sessionId, verifyBotChat: true })
  const unexpected = async (): Promise<never> => { throw new Error('unexpected navigation') }
  const open = async (botId: string, id: string) => {
    assert.equal(botId, BOT_DEV.id)
    assert.equal(id, sessionId)
    return { sessionId: id, focused: true }
  }
  const read = (...ids: string[]) => ({
    run: async (command: string, params?: Record<string, unknown>) => {
      assert.equal(command, 'botChats')
      assert.deepEqual(params, { name: BOT_DEV.id })
      return { chats: ids.map(id => ({ id, title: '修复登录问题' })) }
    },
  })
  assert.equal(await navigate(target, read('chat-task-dev', sessionId), open, unexpected), true)
  assert.equal(await navigate(target, read('chat-task-dev'), unexpected, unexpected), false)
  assert.equal(await navigate(target, read(sessionId, sessionId), unexpected, unexpected), false)
})

test('native chat navigation binds the exact session and workspace across visible statuses', async () => {
  const workerStatuses = ['working', 'waiting', 'queued', 'done'] as const
  const sessionStatuses = ['working', 'waiting', 'waiting_external', 'done'] as const
  const workspace = 'verified-project'
  const workers = workerStatuses.map(status => observedWorker(status, {
    status, assigneeSessionId: 'worker-' + status, structuredWorkspace: workspace, terminalId: null,
  }))
  const sessionMeta = Object.fromEntries(sessionStatuses.map(status => {
    const id = 'direct-' + status
    return [id, observedSession(id, { status, structuredWorkspace: workspace, botId: null })]
  }))
  const absent = { run: async () => ({ agents: [] }) }
  const unexpected = async (): Promise<never> => { throw new Error('unexpected fallback') }
  const targets = targetsFor(makeObservation({ workers, sessionMeta }), true)
  const expectExact = [...workerStatuses.map(status => ['worker:' + status, 'worker-' + status]),
    ...sessionStatuses.map(status => ['session:direct-' + status, 'direct-' + status])]
  for (const [row, exact] of expectExact) {
    assert.equal(await navigate(targets.get(row)!, absent, unexpected, unexpected,
      async (id, worktree) => id === exact && worktree === workspace), true)
  }
})
