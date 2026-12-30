import { openStructuredChat } from './structured-chat.ts'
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
      observedWorker('own', { creatorSessionId: 'parent', assigneeSessionId: 'own', assigneeBotId: 'bot' }),
    ],
  }))
  assert.equal(targets.has('worker:none'), false)
  const target = targets.get('worker:own')!
  const cli = { run: async () => { throw new Error('Unexpected CLI read') } }
  const focus = async () => { throw new Error('Unexpected terminal focus') }
  assert.equal(await navigate(target, cli, async (_bot, id) => ({ sessionId: id, focused: true }), focus), true)
  assert.equal(await navigate(target, cli, async () => ({ sessionId: 'parent', focused: true }), focus), false)
})

test('live terminal focus rejects another session or a terminal in another workspace', async () => {
  const target = { sessionId: 'own', terminalPane: true, terminalId: 'old' }
  const cli = { run: async (command: string) => command === 'agentList'
    ? { agents: [{ kind: 'terminal', orcaSessionId: 'own', paneKey: 'tab:leaf', worktreeId: 'w' }] }
    : { terminals: [
      { tabId: 'tab', leafId: 'leaf', worktreeId: 'other', handle: 'wrong' },
      { tabId: 'tab', leafId: 'leaf', worktreeId: 'w', handle: 'right' },
    ] } }
  assert.equal(await navigate(target, cli, async () => null, async id => id === 'right'), true)
  assert.equal(await navigate(target, { run: async () => ({ agents: [] }) }, async () => null, async () => true), false)
})

test('diagnostics expose actionable error classes and redact paths and credentials', () => {
  assert.equal(diagnosticReason({ code: 'timeout', message: 'token=secret /Users/private' }), 'Orca 响应超时，等待后台重试')
  assert.ok(!diagnosticLabel('Bot /Users/private/path').includes('/Users'))
  assert.ok(!diagnosticLabel('Bot token=abcdef').includes('abcdef'))
})

test('completed nested Worker selects its own existing chat only after exact host confirmation', async () => {
  const workers = [
    observedWorker('nested', { creatorDispatchId: 'outer', creatorSessionId: 'outer-chat',
      status: 'done', assigneeSessionId: 'child', structuredWorkspace: 'project' }),
    observedWorker('bad', { creatorSessionId: 'outer-chat', assigneeSessionId: 'outer-chat', structuredWorkspace: 'project' }),
  ]
  const targets = targetsFor(makeObservation({ workers }))
  assert.equal(targets.has('worker:bad'), false)
  assert.deepEqual(targets.get('worker:nested'), { sessionId: 'child', structuredWorkspace: 'project' })
  const calls: string[] = []
  const ok = await openStructuredChat('child', 'project', async (method, params) => {
    calls.push(method)
    if (method === 'agentSession.reveal') return { ok: true, sessionId: 'child', workspaceId: 'project' }
    if (method === 'worktree.activate') return { activated: true, worktreeId: 'project' }
    if (method === 'session.tabs.activate') assert.equal(params.tabId, 'existing-tab')
    return { activeTabId: 'existing-tab', tabs: [
      { id: 'other', sessionId: 'outer-chat', type: 'agent-session' },
      { id: 'existing-tab', sessionId: 'child', type: 'agent-session' },
    ] }
  })
  assert.equal(ok, true)
  assert.deepEqual(calls, ['agentSession.reveal', 'session.tabs.list', 'worktree.activate', 'session.tabs.activate', 'session.tabs.list'])
})

test('missing, unreadable, moved or mismatched chats never activate a workspace', async () => {
  for (const mismatch of [{ ok: false }, { readable: false }, { sessionId: 'parent' }, { workspaceId: 'other' }, {}]) {
    const opened = await openStructuredChat('child', 'project', async method => {
      if (method === 'session.tabs.list') return { tabs: [] }
      assert.equal(method, 'agentSession.reveal')
      return { ok: true, sessionId: 'child', workspaceId: 'project', ...mismatch }
    })
    assert.equal(opened, false)
  }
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
  assert.deepEqual(targets.get('session:direct'), { sessionId: 'direct', structuredWorkspace: 'folder:direct' })
  assert.deepEqual(targets.get('session:side'), { sessionId: 'side', structuredWorkspace: 'wt-dev-1' })
  assert.equal(targets.get('session:chat-task-dev')?.botId, BOT_DEV.id)
  assert.equal(targets.size, 3)
})

test('released Worker requires matching dispatch identity, host and chat workspace', () => {
  const target = (incarnation: string, workspace = 'project', host = 'local') => targetsFor(buildObservation({
    now: 2000, bots: [], chats: [], worktrees: [], agents: [],
    workers: [finishedWorker({ dispatchId: 'old', resource: { worktreeId: 'project' },
      agentTerminalHandle: null, projection: { host: { kind: host } } })],
    dispatches: { old: { assignee_orca_session_id: 'child', creator_orca_session_id: 'parent', process_incarnation: incarnation } },
    sessionModels: { child: { localWorkspace: workspace, provider: 'pi', model: null, createdAt: null } },
  })).get('worker:old')
  assert.deepEqual(target('structured:child'), { sessionId: 'child', structuredWorkspace: 'project' })
  assert.equal(target('structured:parent'), undefined)
  assert.equal(target('structured:child', 'moved'), undefined)
  assert.equal(target('structured:child', 'project', 'remote'), undefined)
  assert.equal(target(''), undefined)
})

test('folder chat opens its desktop workspace once and waits for both workspace and tab', async () => {
  const folder = 'folder:direct'
  let reads = 0
  const calls: string[] = []
  const ok = await openStructuredChat('direct', folder, async (method, params) => {
    if (method === 'agentSession.reveal') return { ok: true, sessionId: 'direct', workspaceId: folder }
    if (method === 'worktree.ps') return { worktrees: [{ worktreeId: ++reads === 1 ? 'old' : folder, isActive: true }] }
    assert.equal(params.worktree, folder)
    if (method === 'session.tabs.activate') calls.push(params.tabId)
    else assert.equal(method, 'session.tabs.list')
    return { activeTabId: 'right', tabs: [
      { type: 'agent-session', id: 'other', sessionId: 'other' },
      { type: 'agent-session', id: 'right', sessionId: 'direct' },
    ] }
  }, async id => { calls.push(id); return true })
  assert.equal(ok, true)
  assert.deepEqual(calls, [folder, 'right'])
  assert.equal(reads, 2)
})

test('folder navigation refuses stale targets and reports desktop denial without switching tabs', async () => {
  const folder = 'folder:direct'
  let opened = 0
  const run = (id: string) => openStructuredChat('direct', folder, async method => {
    if (method === 'agentSession.reveal') return { ok: true, sessionId: 'direct', workspaceId: folder }
    assert.equal(method, 'session.tabs.list')
    return { tabs: [{ type: 'agent-session', id: 'tab', sessionId: id }] }
  }, async () => { opened++; return false })
  assert.equal(await run('other'), false)
  assert.equal(opened, 0)
  await assert.rejects(run('direct'), (error: unknown) => diagnosticReason(error).includes('文件夹工作区'))
  assert.equal(opened, 1)
  assert.equal(diagnosticReason({ code: 'selector_not_found', message: 'private' }), 'Orca 未找到目标工作区，请检查工作区是否仍存在')
})
