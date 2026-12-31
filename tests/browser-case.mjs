import { bootPanel, startPanel } from '/app.mjs'
import { project } from '/model.mjs'

const byId = id => document.querySelector(`[data-id="${id}"]`)
const filter = id => document.querySelector(`[data-filter="${id}"]`)
const check = (pass, message) => { if (!pass) throw new Error(message) }
const tick = () => new Promise(resolve => setTimeout(resolve, 20))
const at = Date.now()
const node = (id, status, atMs = at) => ({
  id, canView: true, name: id, kind: id.split(':')[0], status, recencyAt: atMs, children: [],
})
const packet = answer => ({ token: 1, next: null, part: JSON.stringify(answer) })

async function exercise() {
  const bot = {
    ...node('bot:b', 'done'), initial: 'B', avatar: { key: 'mascot:A1:v1' },
    children: [
      { ...node('session:parent', 'done', at - 2 * 3_600_000), children: [
        { ...node('worker:child', 'working'), sessionKey: 'child', canView: false,
          openReason: '宿主缺少入口', manualWorker: { bot: 'Dispatch Bot', chat: 'Parent Chat' }, children: [node('worker:grandchild', 'waiting')] },
      ] },
      { ...node('session:gone', 'done'), finishedAt: at }, { ...node('worker:q', 'queued'), canView: false, openReason: '缺少本机聊天记录。' },
      ...Array.from({ length: 32 }, (_, i) => node(`session:s${i}`, 'working')),
    ],
  }
  const cached = { generatedAt: at, roots: [bot] }
  localStorage.setItem('monitor.snapshot.v1', JSON.stringify(cached))
  localStorage.setItem('monitor.view.v1', JSON.stringify({ filter: 'recent', range: 1, expanded: { 'bot:b': true, 'session:parent': true, 'worker:child': true }, since: at - 1000 }))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 20
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#18a889'
  ctx.fillRect(0, 0, 20, 20)
  const uri = canvas.toDataURL('image/png')
  localStorage.setItem('monitor.avatar.v1:bot:b', JSON.stringify({ key: 'mascot:A1:v1', data: uri }))
  const counts = project(cached.roots, { filter: 'recent', range: 1, expanded: {} }, at).counts
  check(JSON.stringify(counts) === JSON.stringify({ recent: 36, waiting: 1, working: 33, pending: 1, done: 2 }), 'incorrect status counts')
  const initialMarkup = document.body.innerHTML
  let avatarChunks = 0
  let boardPages = 0
  let resolveBoard
  let boardRead = new Promise(resolve => { resolveBoard = resolve })
  let boardPage
  const opened = []
  const request = async (method, input) => {
    if (method === 'board.page') {
      boardPages++
      check(input.token === 1 && input.offset === 80, 'snapshot continuation token')
      return boardPage
    }
    if (method === 'board.get') return boardRead
    if (method === 'board.open') {
      opened.push(input.id)
      return { ok: input.id !== 'session:s21', openedAt: at }
    }
    avatarChunks++
    const offset = input.offset
    return offset === 0 ? { part: uri.slice(0, 40), next: 40 } : { part: uri.slice(40), next: null }
  }
  const start = () => startPanel(document, { request, storage: localStorage, now: () => at, pollMs: 60_000 })
  let panel = start()
  check(byId('session:s0'), 'cache was not visible before refresh')
  check(!byId('bot:b').querySelector('img').hidden, 'cached avatar missing on first paint')
  const tile = () => getComputedStyle(byId('bot:b').querySelector('.avatar'))
  check(tile().backgroundColor === 'rgb(179, 219, 244)' && tile().backgroundImage === 'none', 'wrong default mascot background')
  check(byId('session:parent').dataset.context === 'true', 'old ancestor should be context only')
  filter('done').click(); document.querySelector('#fold-all').click()
  document.querySelector('#unread').click()
  check(byId('session:gone') && !byId('session:parent'), 'unread filter')
  document.querySelector('#read-all').click()
  check(!byId('session:gone') && !document.querySelector('#unread').hidden, 'mark read and keep toggle available')
  filter('recent').click()
  byId('worker:child').querySelector('button').click()
  check(!byId('worker:grandchild'), 'collapse should hide nested worker')
  const scroller = document.getElementById('scroll')
  scroller.scrollTop = 440
  scroller.dispatchEvent(new Event('scroll'))
  const reference = byId('session:s20')
  const sibling = byId('session:s21')
  const offsetOfSibling = () => sibling.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  const offsetBefore = offsetOfSibling()
  check(!opened.length, 'chevron triggered navigation')
  for (const selector of ['.ico', '.name', '.details']) {
    const part = byId('worker:q').querySelector(selector)
    check(part.closest('[title]')?.title === '缺少本机聊天记录。', 'missing disabled tooltip')
    check(getComputedStyle(part).cursor === 'default', 'disabled part has hand cursor')
    part.click()
  }
  check(!opened.length && getComputedStyle(byId('worker:q').querySelector('.row')).cursor === 'default', 'unavailable row is actionable')
  byId('worker:child').querySelector('.name').click()
  check(document.querySelector('#open-status').textContent.includes('Dispatch Bot') &&
    document.querySelector('#open-status').textContent.includes('Parent Chat'), 'manual path names the origin')
  check(!opened.length && !JSON.parse(localStorage.getItem('monitor.view.v1')).opened?.['worker:child'],
    'manual guide must not navigate or record an open')
  for (const selector of ['.ico svg', '.details', '.row', '.name']) {
    check(getComputedStyle(reference.querySelector(selector)).cursor === 'pointer', 'missing pointer on ' + selector)
    reference.querySelector(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    check(opened.at(-1) === 'session:s20', 'wrong target for ' + selector)
  }
  check(opened.length === 4 && reference.querySelector('[aria-current=true]'), 'row did not select exactly once per click')
  for (const el of document.querySelectorAll(':is(.kind-session,.kind-worker) :is(.name,.pill,.details,.kind,.child-status)')) {
    check(getComputedStyle(el).fontWeight === '400', 'unexpected weight on ' + el.className)
  }
  sibling.querySelector('.name').click()
  await tick()
  check(reference.querySelector('[aria-current=true]'), 'failed navigation replaced selection')
  const updatedBot = { ...bot, avatar: { key: 'mascot:A2:v2', color: '#c5dfb5' }, children: bot.children.map(row => row.id)
    .filter(id => id !== 'session:gone').concat('session:added') }
  const response = packet({ ok: true, delta: {
    base: at, generatedAt: at + 1, roots: [bot.id], remove: ['session:gone'],
    upsert: [
      updatedBot, { ...node('session:s20', 'working'), name: '更新标题' }, node('session:added', 'working'),
    ],
  } })
  boardPage = { ...response, part: response.part.slice(80) }
  resolveBoard({ ...response, part: response.part.slice(0, 80), next: 80 })
  await panel.refresh()
  check(byId('session:s20') === reference && reference.textContent.includes('更新标题'), 'updated row must keep its element')
  check(reference.querySelector('[aria-current=true]'), 'selection was lost across delta')
  check(byId('session:s21') === sibling, 'unchanged row must keep its element')
  check(!byId('session:gone') && byId('session:added'), 'delta add or removal missing')
  check(Math.abs(offsetOfSibling() - offsetBefore) <= 1, `scroll anchor moved: ${offsetBefore} → ${offsetOfSibling()}`)
  check(boardPages === 1, 'multi-page board response was not assembled')
  for (let i = 0; i < 180 && byId('bot:b').querySelector('img').hidden; i++) await tick()
  check(avatarChunks === 2 && !byId('bot:b').querySelector('img').hidden, 'replacement avatar was not fetched and shown')
  check(tile().backgroundColor === 'rgb(197, 223, 181)', 'custom mascot color was ignored')
  check(!byId('worker:grandchild'), 'collapse was lost on refresh')
  filter('working').click()
  check(filter('working').querySelector('.tile-num').textContent === '34', 'running count should exclude the done parent')
  check(byId('session:parent').querySelector('.child-status').textContent === '子任务活跃 1', 'missing active descendant count')
  scroller.scrollTop = 320
  scroller.dispatchEvent(new Event('scroll'))
  const scrollSaved = scroller.scrollTop
  panel.stop()
  document.body.innerHTML = initialMarkup
  boardRead = new Promise(resolve => { resolveBoard = resolve })
  const frame = { document, localStorage, orca: { plugin: { request } } }
  panel = bootPanel(frame)
  check(panel, 'Orca HTML plugin request bridge was not bound')
  check(filter('working').getAttribute('aria-pressed') === 'true', 'filter was not restored')
  check(byId('session:s20').textContent.includes('更新标题'), 'new snapshot not restored')
  check(document.getElementById('scroll').scrollTop === scrollSaved, 'scroll was not restored')
  check(byId('session:s20').querySelector('[aria-current=true]'), 'selection not restored')
  for (const key of ['pending', 'waiting', 'done', 'working', 'recent']) {
    filter(key).click()
    check(document.querySelector('#dependencies').hidden === (key !== 'working'), 'unexpected dependency toggle')
    check(filter(key).matches('.is-active[aria-pressed=true]'), 'inactive filter ' + key)
  }
  check(document.querySelector('[data-range=hour]').getAttribute('aria-pressed') === 'true', 'recent time window was not restored')
  check(!byId('worker:grandchild'), 'nested collapse was not restored')
  filter('working').click()
  const beforeFailure = byId('session:s20')
  resolveBoard(packet({ ok: false, error: 'offline' }))
  await panel.refresh()
  check(byId('session:s20') === beforeFailure, 'failed refresh replaced the last snapshot')
  check(document.getElementById('updated').textContent.includes('保留上次快照'), 'failure notice missing')
  const called = { ...node('session:called', 'working'), dependencyParent: 'session:parent',
    children: [{ ...node('worker:project', 'working'), sessionKey: 'project', projectName: 'Beta' }] }
  boardRead = Promise.resolve(packet({ ok: true, failedBots: 1, warnings: ['Bot 测试 的会话列表读取失败：Orca 响应超时', '正在读取历史 Worker，还剩 3 个'], snapshot: {
    ...cached, generatedAt: at + 2, roots: [{ ...bot, avatar: undefined }, {
      ...node('bot:other', 'working'), children: [
        called,
        node('session:independent', 'working'),
      ],
    }],
  } }))
  await panel.refresh()
  check(byId('bot:b').querySelector('img').hidden, 'removed avatar should fall back to initial')
  const tree = document.querySelector('#dependencies')
  check(!document.querySelector('#health, #health-info') && !tree.hidden && tree.ariaPressed === 'false', 'unexpected toolbar')
  const listTop = document.querySelector('#scroll').scrollTop
  check(byId('session:called').dataset.level === '1', 'list reparented a chat')
  tree.click()
  check(byId('session:called').dataset.level === '1' && byId('session:independent').dataset.level === '0', 'wrong dependency')
  check(!byId('bot:b') && byId('session:parent').dataset.level === '0', 'aggregate root leaked')
  check(byId('worker:project').dataset.level === '2' && byId('worker:project').textContent.includes('Beta'), 'project layer missing')
  const face = byId('session:called').querySelector('.avatar')
  const spinning = id => getComputedStyle(byId(id).querySelector('.symbol'), '::after').animationName === 'session-spin'
  check(!face.hidden && getComputedStyle(face).transform === 'none' && spinning(called.id), 'animated face or missing ring')
  check(!spinning('session:parent') && spinning('worker:project'), 'wrong owner of activity')
  let base = at + 2
  for (const status of ['waiting', 'done', 'working']) {
    boardRead = Promise.resolve(packet({ ok: true, delta: {
      base, generatedAt: ++base, roots: [bot.id, 'bot:other'], remove: [],
      upsert: [{ ...called, status, children: ['worker:project'], canView: status !== 'done',
        openReason: status === 'done' ? '工作区不一致。' : undefined }],
    } }))
    await panel.refresh()
    check(spinning(called.id) === (status === 'working') && spinning('worker:project'), 'stale ring on delta')
    check(byId(called.id).querySelector('.avatar') === face, 'avatar replaced on delta')
    check(getComputedStyle(face).cursor === (status === 'done' ? 'default' : 'pointer'), 'stale target on delta')
    if (status === 'done') {
      const count = opened.length
      face.click()
      check(face.closest('[title]').title === '工作区不一致。' && opened.length === count, 'disabled tree target')
    }
  }
  byId('worker:project').querySelector('.ico').click()
  await tick()
  check(opened.at(-1) === 'worker:project', 'project target changed')
  face.click()
  await tick()
  check(opened.at(-1) === 'session:called', 'tree changed the navigation target')
  check(tree.ariaPressed === 'true' && byId('session:parent').textContent.includes('上下文'), 'missing context')
  tree.click()
  check(tree.ariaPressed === 'false' && byId('session:called').dataset.level === '1', 'list not restored')
  check(document.querySelector('#scroll').scrollTop === listTop, 'list scroll not restored')
  byId('session:s20').querySelector('.name').click()
  await tick()
  filter('recent').click()
  document.querySelector('[data-mode=opened]').click()
  check(byId('session:s20') && !byId('session:s21'), 'recently opened should use successful navigation time')
  check(document.querySelector('#range').hidden, 'opened history has a fixed twelve-hour range')
  document.querySelector('#language').click()
  check(document.querySelector('.p-title').textContent === 'Session Monitor', 'language control did not switch labels')
  document.querySelector('#theme').click()
  check(document.documentElement.dataset.theme === 'dark', 'theme control did not set a theme')
  document.querySelector('#fold-all').click()
  check(!byId('session:s20'), 'collapse all did not collapse the Bot')
  document.querySelector('#fold-all').click()
  document.querySelector('#search-toggle').click()
  const search = document.querySelector('#search-query')
  search.value = 'unmatched query'
  search.dispatchEvent(new Event('input'))
  check(!byId('session:s20'), 'search did not filter the list')
  check(!filter('recent').disabled && !filter('done').disabled && filter('working').disabled, 'empty tile states')
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  check(!search.value && byId('session:s20'), 'Escape must clear search')
  document.querySelector('#search-toggle').click()
  check(byId('session:s20'), 'closing search did not clear the query')
  panel.stop()

  document.body.innerHTML = initialMarkup
  localStorage.setItem('monitor.view.v1', JSON.stringify({ filter: 'recent', since: at - 1000 }))
  localStorage.setItem('monitor.snapshot.v1', JSON.stringify(cached))
  boardRead = Promise.resolve(packet({ ok: true, snapshot: cached }))
  panel = start()
  await tick()
  check(!byId('session:s0') && document.querySelector('#done').hidden, 'recent defaults collapsed')
  filter('working').click()
  check(byId('session:s0'), 'running defaults expanded')
  filter('waiting').click()
  check(byId('worker:grandchild'), 'action defaults expanded')
  filter('pending').click()
  check(!byId('worker:child'), 'pending defaults collapsed')
  filter('done').click()
  check(!byId('session:gone'), 'completed defaults collapsed')
  panel.stop()

  // Upgrade a v0.7.0 view before the first successful board read.
  document.body.innerHTML = initialMarkup
  const completed = ['session:old', 'session:ok', 'session:fail', 'worker:workspace'].map(id =>
    ({ ...node(id, 'done'), finishedAt: at - 10, workspaceOnly: id === 'worker:workspace' }))
  const snapshot = { generatedAt: at, roots: [{ ...node('bot:demo', 'done'), children: completed }] }
  localStorage.setItem('monitor.snapshot.v1', JSON.stringify({ ...snapshot, workspaceUnread: { rows: [] } }))
  localStorage.setItem('monitor.view.v1', JSON.stringify({
    filter: 'workspaces', since: at - 1000, seen: { 'session:old': at - 10 },
    expansion: { done: { 'bot:demo': true }, workspaces: {} }, range: 'week', selected: 'session:old',
  }))
  const state = () => JSON.parse(localStorage.getItem('monitor.view.v1'))
  const unseen = () => document.querySelector('#unread b').textContent
  const calls = []
  const mount = () => startPanel(document, { storage: localStorage, now: () => at, pollMs: 60_000,
    request: async (method, input) => {
      calls.push(method)
      if (method === 'board.readChoices') return [{ token: '1:0', label: 'Shared · Atlas' }]
      if (method === 'board.readWorkspace') {
        if (input.token !== '1:0') throw new Error('wrong token')
        return 'unread'
      }
      if (method === 'board.get') return boardRead
      if (input.id === 'worker:workspace') return { ok: true, workspaceOnly: true }
      return { ok: input.id !== 'session:fail', openedAt: at }
    },
  })
  boardRead = Promise.resolve(packet({ ok: false }))
  panel = mount()
  check(document.querySelectorAll('[data-filter]').length === 5 && !filter('workspaces'), 'five cards')
  check(state().filter === 'done' && state().range === 'week' && state().selected === 'session:old' &&
    !state().expansion.workspaces && !JSON.parse(localStorage.getItem('monitor.snapshot.v1')).workspaceUnread, 'migration')
  check(byId('session:old') && unseen() === '3' && !document.querySelector('#scope-note'), 'completed expansion and seen')
  document.querySelector('#unread').click()
  check(!byId('session:old') && byId('session:ok'), 'plugin-only filter')
  panel.stop()
  document.body.innerHTML = initialMarkup
  boardRead = Promise.resolve(packet({ ok: true, snapshot }))
  panel = mount()
  await tick()
  check(!byId('session:old') && unseen() === '3' && state().unreadOnly, 'filter reentry')
  for (const id of ['session:fail', 'worker:workspace', 'session:ok']) {
    byId(id).querySelector('.name').click()
    await tick()
  }
  check(unseen() === '2' && byId('session:fail') && byId('worker:workspace') && !byId('session:ok') &&
    state().selected === 'session:ok', 'only verified navigation marks viewed')
  check(document.querySelector('#open-status').textContent.includes('不支持按会话'), 'no false sync claim')
  const beforeBatch = calls.length
  document.querySelector('#search-toggle').click()
  const batchQuery = document.querySelector('#search-query')
  batchQuery.value = 'session:fail'
  batchQuery.dispatchEvent(new Event('input'))
  document.querySelector('#read-all').click()
  check(state().seen['session:fail'] && !state().seen['worker:workspace'], 'filtered-out completion was marked')
  document.querySelector('#search-toggle').click()
  check(unseen() === '1', 'filtered completion lost')
  document.querySelector('#read-all').click()
  check(unseen() === '0' && calls.length === beforeBatch && Object.keys(state().seen).length === 4, 'local batch only')
  filter('recent').click()
  check(document.querySelector('#done').hidden && !document.querySelector('#scope-note'), 'done controls leaked')
  filter('done').click()
  check(byId('session:old') && unseen() === '0' && !state().unreadOnly, 'return to done')
  document.querySelector('#unread').click()
  for (const [i, status] of ['working', 'done'].entries()) {
    boardRead = Promise.resolve(packet({ ok: true, delta: {
      base: at + i, generatedAt: at + i + 1, roots: ['bot:demo'], remove: [],
      upsert: [{ ...completed[1], status, finishedAt: i ? at : null }],
    } }))
    await panel.refresh()
    check(unseen() === String(i) && Boolean(byId('session:ok')) === Boolean(i), 'new completion on delta')
  }
  check(calls.every(method => ['board.get', 'board.open'].includes(method)), 'unexpected host action')
  const views = JSON.stringify(state().seen)
  const button = id => document.querySelector('#workspace-' + id)
  button('action').click()
  await tick()
  check(button('dialog').open && button('confirm').disabled && !button('choice').value, 'must select explicitly')
  button('cancel').click()
  check(!calls.includes('board.readWorkspace'), 'cancelled workspace action')
  button('action').click()
  await tick()
  button('choice').selectedIndex = 1
  button('choice').dispatchEvent(new Event('change'))
  check(button('warning').textContent.includes('Shared') && button('warning').textContent.includes('筛选外'), 'scope warning')
  button('confirm').click()
  button('confirm').click()
  await tick()
  check(calls.filter(m => m === 'board.readWorkspace').length === 1 && JSON.stringify(state().seen) === views &&
    document.querySelector('#open-status').textContent.includes('仍有未读'), 'workspace action must not retry or mark plugin views')
  panel.stop()

  // Replay a slow navigation with a refresh arriving before the host hides the panel.
  document.body.innerHTML = initialMarkup
  localStorage.setItem('monitor.view.v1', JSON.stringify({ filter: 'working', tree: true, expanded: {}, search: true, query: 'session' }))
  localStorage.setItem('monitor.snapshot.v1', JSON.stringify(cached))
  localStorage.setItem('monitor.scroll.v1', '210')
  let workspace = 'origin'
  let finish
  const restores = []
  const jumps = []
  window.orca = { plugin: {} }
  let incoming = { ...cached, stats: { today: { workers: 2, sessions: 3 } } }
  const replay = () => startPanel(document, { storage: localStorage, now: () => at, pollMs: 60000,
    request: async (method, input) => {
      if (method === 'board.workspace') return workspace
      if (method === 'board.restore') { restores.push(input); return true }
      if (method === 'board.open') {
        jumps.push(input.id)
        if (jumps.length === 1) await new Promise(resolve => { finish = resolve })
        return { ok: true, openedAt: at }
      }
      if (method === 'board.get') return packet({ ok: true, snapshot: incoming })
      return null
    },
  })
  panel = replay()
  await tick()
  const hide = hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const changes = []
  const observer = new MutationObserver(records => changes.push(...records))
  observer.observe(byId('session:s4'), { attributes: true, childList: true, subtree: true })
  observer.observe(document.querySelector('.p-head'), { childList: true, subtree: true })
  byId('session:s1').querySelector('.name').click()
  await tick()
  byId('session:s2').querySelector('.name').click()
  byId('session:s3').querySelector('.name').click()
  workspace = 'destination'
  incoming = { ...incoming, generatedAt: at + 1 }
  await panel.refresh()
  hide(true)
  finish()
  await tick()
  check(restores.length === 1 && restores[0].previous === 'origin' && restores[0].navigating, 'lost navigation origin')
  check(jumps.length === 1, 'queued click ran while hidden')
  hide(false)
  await tick()
  check(jumps.join() === 'session:s1,session:s3', 'last rapid click was dropped')
  const top = document.querySelector('#scroll').scrollTop
  observer.disconnect()
  check(!changes.length, 'unrelated DOM mutations: ' + changes.map(r => r.attributeName || r.target.id).join(','))
  incoming = { generatedAt: at, roots: [] }
  await panel.refresh()
  check(byId('session:s3')?.querySelector('[aria-current=true]'), 'stale response cleared board')
  check(top === 210, 'scroll changed during navigation')
  panel.stop()
  document.body.innerHTML = initialMarkup
  panel = replay()
  await tick()
  check(document.querySelector('#dependencies').ariaPressed === 'true' && document.querySelector('#search-query').value === 'session', 'view lost on re-entry')
  check(byId('session:s3').querySelector('[aria-current=true]') && document.querySelector('#scroll').scrollTop === top, 'selection or scroll lost on re-entry')
  // Activity can promote a focused row while the user is at the start of the list.
  const promoted = byId('session:s20').querySelector('.name')
  promoted.focus({ preventScroll: true })
  document.querySelector('#scroll').scrollTop = 0
  incoming = { ...cached, generatedAt: at + 2, roots: [{ ...bot, children: bot.children.map(row =>
    row.id === 'session:s20' ? { ...row, recencyAt: at + 2 } : row) }] }
  await panel.refresh()
  check(document.querySelector('#rows .name') === promoted && document.activeElement === promoted, 'reorder lost focus')
  check(document.querySelector('#scroll').scrollTop === 0, 'activity moved viewport away from top')
  panel.stop()
  delete document.hidden
  delete window.orca

  document.body.innerHTML = initialMarkup
  localStorage.removeItem('monitor.view.v1')
  localStorage.removeItem('monitor.snapshot.v1')
  const matrix = [
    ['working', 'worker:running', 'working'],
    ['waiting', 'worker:blocked', 'waiting'],
    ['pending', 'worker:queued', 'queued'],
    ['done', 'worker:finished', 'done'],
    ['recent', 'worker:running', 'working'],
  ]
  const children = matrix.slice(0, 4).map(([, id, status]) => ({
    ...node(id, status), ...(status === 'done' ? { finishedAt: at - 10 } : {}),
  }))
  boardRead = Promise.resolve(packet({ ok: true, snapshot: {
    generatedAt: at, roots: [{ ...node('bot:matrix', 'done'),
      children: [{ ...node('session:matrix-parent', 'done'), children }] }],
  } }))
  panel = start()
  await tick()
  for (const [view, target] of matrix) {
    if (filter(view).ariaPressed !== 'true') filter(view).click()
    if (!byId(target)) {
      for (let depth = 0; depth < 3; depth++) {
        for (const toggle of document.querySelectorAll('#rows .chev[aria-expanded=false]:not(:disabled)')) toggle.click()
      }
    }
    const before = opened.length
    byId(target).querySelector('.name').click()
    await tick()
    check(opened.length === before + 1 && opened.at(-1) === target, 'wrong Worker target in ' + view)
  }
  panel.stop()
}

const output = document.createElement('output')
output.id = 'test-result'
try {
  await exercise()
  output.textContent = 'PASS'
} catch (error) {
  output.textContent = error.message
}
document.body.append(output)
