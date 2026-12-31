import { FILTERS, RANGES, applyDelta, project } from './model.mjs'

// Running Thread Board v0.5.7 icons and time formatting, Copyright (c) 2026 starkzheng, MIT (see LICENSE).
const SVG = {
  tree: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M6 1.5h4v4H6zM1.5 10.5h4v4h-4zM10.5 10.5h4v4h-4zM8 5.5V8M3.5 10.5V8h9v2.5"/></svg>',
  list: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 3h.5M2 8h.5M2 13h.5M6 3h8M6 8h8M6 13h8"/></svg>',
  chat: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M3 3.75h10A1.25 1.25 0 0 1 14.25 5v5A1.25 1.25 0 0 1 13 11.25h-5.6L4.25 13.5v-2.25H3A1.25 1.25 0 0 1 1.75 10V5A1.25 1.25 0 0 1 3 3.75Z"/></svg>',
  term: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="10" rx="2"/><path d="m5.2 6.6 2 1.4-2 1.4M8.6 9.4h2.2"/></svg>',
  folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M2.2 4.5A1.5 1.5 0 0 1 3.7 3h2.6l1.4 1.5h4.6a1.5 1.5 0 0 1 1.5 1.5v5.5A1.5 1.5 0 0 1 12.3 13H3.7a1.5 1.5 0 0 1-1.5-1.5v-7Z"/></svg>',
  chev: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 4.5 3 3 3-3"/></svg>',
  activity: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8.5h2.8l1.5-4.2 2.5 7.4 1.6-3.2h4.6"/></svg>',
  collapse: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.2 8 3l3.5 3.2M4.5 9.8 8 13l3.5-3.2"/></svg>',
  expand: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3 8 6.2 11.5 3M4.5 13 8 9.8 11.5 13"/></svg>',
  sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M13.4 9.6A5.7 5.7 0 0 1 6.4 2.6a5.7 5.7 0 1 0 7 7Z"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>',
  checks: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m1.8 8.6 2.9 2.9 6-6.6M7.9 11.1l.4.4 6-6.6"/></svg>',
}

function fmtDur(sec) {
  const value = Math.max(0, Math.round(Number(sec) || 0))
  if (value >= 3600) return `${Math.floor(value / 3600)}h ${Math.round((value % 3600) / 60)}m`
  if (value >= 60) {
    const m = Math.floor(value / 60)
    const s = value % 60
    return s ? `${m}m ${s}s` : `${m}m`
  }
  return `${value}s`
}

/** One unit only: a tile is about 60px wide in a narrow sidebar, and the row shows the exact time. */
function fmtWait(ms) {
  const minutes = Math.max(0, Math.floor(Number(ms) / 60_000))
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}
const pad2 = (value) => String(value).padStart(2, '0')
const fmtDay = (date) => `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
const fmtClock = (date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
function fmtFinished(at, now, tr) {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return tr('刚刚', 'just now')
  if (minutes < 60) return tr(`${minutes} 分钟前`, `${minutes}m ago`)
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) return tr(`${Math.floor(minutes / 60)} 小时前`, `${Math.floor(minutes / 60)}h ago`)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  return date.toDateString() === yesterday.toDateString() ? `${tr('昨天', 'yest.')} ${fmtClock(date)}` : fmtDay(date)
}

const SNAPSHOT_KEY = 'monitor.snapshot.v1'
const VIEW_KEY = 'monitor.view.v1'
const SCROLL_KEY = 'monitor.scroll.v1'
const AVATAR_KEY = 'monitor.avatar.v1:'
const activityFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

function read(storage, key) {
  try { return JSON.parse(storage?.getItem(key) ?? 'null') } catch { return null }
}

function write(storage, key, value) {
  try { storage?.setItem(key, JSON.stringify(value)); return Boolean(storage) } catch { return false }
}

function text(element, value) {
  if (element.textContent !== value) element.textContent = value
}

function imageData(value) {
  return typeof value === 'string' && /^data:image\/(png|webp);base64,/.test(value)
}

async function thumbnail(document, uri) {
  const image = document.createElement('img')
  image.src = uri
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 72
  canvas.getContext('2d').drawImage(image, 0, 0, 72, 72)
  return canvas.toDataURL('image/webp', 0.9)
}

export function startPanel(document, {
  request, storage, now = Date.now, schedule = setTimeout, cancel = clearTimeout, pollMs = 5000,
} = {}) {
  const get = id => document.getElementById(id)
  const list = get('rows')
  const scroller = get('scroll')
  const empty = get('empty')
  const filters = [...get('filters').querySelectorAll('button')]
  const ranges = [...get('range').querySelectorAll('button')]
  const modes = [...get('recent').querySelectorAll('[data-mode]')]
  document.querySelector('.p-activity').innerHTML = SVG.activity
  const cards = new Map()
  const todo = new Map()
  let avatarLoads = 0
  let timer
  let inFlight
  let disposed = false
  const saved = read(storage, VIEW_KEY)
  const migrated = saved?.filter === 'workspaces'
  const view = {
    filter: migrated ? 'done' : [...FILTERS, 'all'].includes(saved?.filter) ? saved.filter : 'recent',
    range: RANGES.includes(saved?.range) ? saved.range : ({ 1: 'hour', 24: 'today', 168: 'week' })[saved?.range] ?? 'today',
    mode: saved?.mode === 'opened' ? 'opened' : 'activity',
    tree: saved?.filter === 'working' && saved?.tree === true,
    expanded: Object.assign(Object.create(null), migrated ? saved.expansion?.done : saved?.expanded),
    opened: Object.assign(Object.create(null), saved?.opened),
    language: saved?.language === 'en' ? 'en' : 'zh',
    theme: ['dark', 'light'].includes(saved?.theme) ? saved.theme : '',
    selected: saved?.selected,
    since: saved?.since ?? now(),
    seen: Object.assign(Object.create(null), saved?.seen),
    unreadOnly: saved?.filter === 'done' && saved?.unreadOnly === true,
    search: saved?.search === true,
    query: typeof saved?.query === 'string' ? saved.query : '',
    agent: typeof saved?.agent === 'string' ? saved.agent : '',
  }
  const cached = read(storage, SNAPSHOT_KEY)
  let snapshot = Array.isArray(cached?.roots) && cached.generatedAt > 0 ? cached : null
  const plugin = document.defaultView?.orca?.plugin
  const expansion = Object.assign(Object.create(null), saved?.expansion)
  delete expansion.workspaces
  if (snapshot && 'workspaceUnread' in snapshot) {
    delete snapshot.workspaceUnread
    write(storage, SNAPSHOT_KEY, snapshot)
  }
  const dependencies = get('dependencies')
  let otherExpanded = Object.assign(Object.create(null), saved?.otherExpanded)
  let otherScroll = saved?.otherScroll ?? 0
  function switchView() {
    const scroll = scroller.scrollTop
    const expanded = view.expanded
    view.tree = !view.tree
    view.expanded = otherExpanded
    otherExpanded = expanded
    render()
    scroller.scrollTop = otherScroll
    otherScroll = scroll
    write(storage, SCROLL_KEY, scroller.scrollTop)
    saveView()
  }
  dependencies.addEventListener('click', switchView)
  let failed = false
  let opening = false
  let queuedOpen
  let settleTimer
  let toastTimer
  let agentOptions = ''
  const t = (zh, en) => view.language === 'en' ? en : zh
  let restoredScroll = !snapshot
  const pendingScroll = read(storage, SCROLL_KEY) ?? 0

  function saveView() {
    for (const id of Object.keys(view.opened)) {
      if (view.opened[id] < now() - 12 * 3_600_000) delete view.opened[id]
    }
    return write(storage, VIEW_KEY, { ...view, expansion, otherExpanded, otherScroll })
  }

  function toast(message) {
    const status = get('open-status')
    text(status, message)
    status.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => status.classList.remove('show'), 3000)
  }

  function reportViewed(saved) {
    toast(saved ? t('插件已标为已查看。Orca 不支持按会话精确同步。', 'Viewed in this plugin. Orca does not support per-session read sync.')
      : t('仅本次面板有效，保存失败。未同步 Orca。', 'Only in this panel. Save failed. No Orca sync.'))
  }

  async function open(node) {
    if (disposed || !node.canView || node.openReason) return
    if (opening) {
      queuedOpen = node
      return
    }
    opening = true
    try {
      if (plugin) {
        clearTimeout(settleTimer)
        await rememberWorkspace()
        if (disposed || document.hidden) return
      }
      const result = await request('board.open', { id: node.id })
      if (disposed) return
      if (result?.ok && result.history) {
        if (!document.hidden) showHistory(node, result.history)
        return
      }
      if (result?.ok && result.workspaceOnly) {
        toast(t('仅打开工作区，插件未标记。Orca 可能自动清除未读。', 'Workspace only. Not marked in plugin. Orca may clear unread on open.'))
        return
      }
      if (result?.ok && Number.isFinite(result.openedAt)) {
        const previous = cards.get(view.selected)
        const current = cards.get(node.id)
        view.selected = node.id
        view.opened[node.id] = result.openedAt
        const completed = node.status === 'done' && node.finishedAt
        if (completed) view.seen[node.id] = Math.max(view.seen[node.id] ?? 0, node.finishedAt)
        const saved = saveView()
        // Only these views use seen/opened to determine membership or counts.
        if (view.filter === 'done' || (view.filter === 'recent' && view.mode === 'opened')) render()
        else if (previous !== current) {
          if (previous) previous.line.ariaCurrent = 'false'
          if (current) current.line.ariaCurrent = 'true'
        }
        if (completed) reportViewed(saved)
      } else {
        toast((result?.reason ?? t('无法定位该会话。', 'This session could not be opened.')) + t(' 插件未标记，未同步。', ' Not marked or synced.'))
      }
    } catch {
      if (!disposed) toast(t('无法确认跳转。插件未标记，未同步。', 'Navigation unconfirmed. Not marked or synced.'))
    } finally {
      opening = false
      // Bot navigation may acknowledge focus before the desktop commits its
      // sidebar memory. Keep the source until the visibility event arrives.
      if (plugin && !disposed && !document.hidden) {
        settleTimer = setTimeout(() => { settleTimer = undefined; void rememberWorkspace() }, 600)
      }
      drainOpen()
    }
  }

  function drainOpen() {
    if (!queuedOpen || opening || disposed || document.hidden) return
    const next = cards.get(queuedOpen.id)?.node
    queuedOpen = undefined
    if (next) void open(next)
  }

  function loadAvatars() {
    while (!disposed && avatarLoads < 3 && todo.size) {
      const [id, job] = todo.entries().next().value
      todo.delete(id)
      if (job.card.avatarKey !== job.key || !job.card.row.isConnected) continue
      avatarLoads += 1
      fetchAvatar(job.botId.slice(4), job)
        .then(async data => {
          if (!imageData(data) || disposed || job.card.avatarKey !== job.key) return
          let picture = data
          try { picture = await thumbnail(document, data) } catch { /* A valid source can still be displayed. */ }
          if (disposed || job.card.avatarKey !== job.key || cards.get(id) !== job.card) return
          if (picture.length <= 70_000) write(storage, AVATAR_KEY + job.botId, { key: job.key, data: picture })
          showAvatar(job.card, picture)
        }).catch(() => {})
        .finally(() => {
          if (job.card.avatarKey === job.key) job.card.retryAt = now() + 30_000
          avatarLoads -= 1
          loadAvatars()
        })
    }
  }

  async function fetchAvatar(id, job) {
    let offset = 0
    let data = ''
    while (!disposed && job.card.avatarKey === job.key) {
      const chunk = await request('board.avatar', { id, key: job.key, offset })
      if (typeof chunk?.part !== 'string') return null
      data += chunk.part
      if (chunk.next === null) return data
      if (chunk.next !== data.length || chunk.next <= offset || data.length > 3_000_000) return null
      offset = chunk.next
    }
    return null
  }

  function showAvatar(card, data) {
    card.image.hidden = false
    if (card.image.getAttribute('src') !== data) card.image.src = data
  }

  function updateAvatar(card, node) {
    const key = node.avatar?.key ?? null
    // Orca's mascot bitmaps are transparent. Use its default sky tile when no swatch was chosen.
    const color = key?.startsWith('mascot:') ? node.avatar.color ?? '#b3dbf4' : 'transparent'
    if (card.color !== color) {
      card.face.style.setProperty('--avatar-color', color)
      card.color = color
    }
    card.botId = node.id
    text(card.initial, node.avatar?.emoji ?? node.initial ?? '•')
    if (card.avatarKey !== key) {
      card.avatarKey = key
      card.retryAt = 0
      card.image.hidden = true
      card.image.removeAttribute('src')
      todo.delete(card.row.dataset.id)
      const icon = read(storage, AVATAR_KEY + node.id)
      if (key && icon?.key === key && imageData(icon.data)) showAvatar(card, icon.data)
      else if (icon) {
        try { storage?.removeItem(AVATAR_KEY + node.id) } catch {}
      }
    }
    if (key && !node.avatar.emoji && card.image.hidden && card.retryAt <= now()) {
      card.retryAt = Infinity
      todo.set(card.row.dataset.id, { card, key, botId: node.id })
    }
  }

  function makeCard(node) {
    const row = document.createElement('div')
    row.className = 'node kind-' + node.kind
    row.dataset.id = node.id
    row.setAttribute('role', 'listitem')
    // Only constant icons and markup enter innerHTML.
    const task = node.kind === 'session' || node.kind === 'worker'
    row.innerHTML = '<div class="row"><button class="chev" type="button">' + SVG.chev + '</button>'
      + '<span class="symbol" aria-hidden="true"><span class="ico"></span></span><div class="label"><span class="identity" hidden></span><button class="name" type="button"></button>'
      + '<div class="sub"><span class="kind"></span><span class="child-status"></span><span class="details"></span></div></div>'
      + '<span class="pill"><i></i><span></span></span></div>'
    const find = css => row.querySelector(css)
    const card = {
      row, identity: find('.identity'), symbol: find('.symbol'), line: find('.row'), toggle: find('.chev'), name: find('.name'), kind: find('.kind'), status: find('.pill span'),
      children: find('.child-status'), details: find('.details'), icon: find('.ico'), avatarKey: undefined,
    }
    card.line.addEventListener('click', event => {
      if (event.target.closest('.chev') || event.detail > 1 || card.name.disabled) return
      if (event.detail && document.getSelection()?.containsNode(card.line, true) && !document.getSelection().isCollapsed) return
      if (task) void open(card.node)
      else card.toggle.click()
    })
    card.line.addEventListener('keydown', event => {
      if (card.toggle.disabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
      event.preventDefault()
      const expanded = card.toggle.getAttribute('aria-expanded') === 'true'
      if (expanded === (event.key === 'ArrowLeft')) card.toggle.click()
    })
    card.toggle.addEventListener('click', () => {
      view.expanded[node.id] = card.toggle.getAttribute('aria-expanded') !== 'true'
      render()
      saveView()
    })
    if (node.kind === 'bot' || node.kind === 'session') {
      card.face = document.createElement('span')
      card.face.className = 'ico avatar'
      card.symbol.append(card.face)
      card.initial = document.createElement('span')
      card.image = document.createElement('img')
      card.image.alt = ''
      card.image.hidden = true
      card.image.addEventListener('error', () => {
        card.image.hidden = true
        card.image.removeAttribute('src')
        try { storage?.removeItem(AVATAR_KEY + card.botId) } catch {}
      })
      card.face.append(card.initial, card.image)
    }
    if (node.kind !== 'bot') {
      card.icon.classList.add('ico-' + node.kind)
      card.icon.innerHTML = node.kind === 'session' ? SVG.chat : task ? SVG.term : SVG.folder
    }
    return card
  }

  function updateCard(item, card) {
    const { node, level, match, expandable, expanded, activeChildren } = item
    const task = node.kind === 'session' || node.kind === 'worker'
    const english = { working: 'Running', waiting: 'Needs you', waiting_external: 'Waiting', queued: 'Queued', done: 'Done' }
    const ownText = task ? t(({ working: '运行中', waiting: '等你处理', waiting_external: '等待中', queued: '排队中', done: '已完成' })[node.status], english[node.status]) : ''
    const hasWorkers = node.children.some(child => child.kind === 'worker'
      || (child.kind === 'session' && child.children.some(row => row.kind === 'worker')))
    const activeText = activeChildren || hasWorkers ? t(`子任务活跃 ${activeChildren}`, `${activeChildren} active descendants`) : ''
    card.node = node
    if (card.line.ariaCurrent !== String(view.selected === node.id)) card.line.ariaCurrent = String(view.selected === node.id)
    const kind = { bot: 'Bot', session: 'Session', worker: 'Worker' }[node.kind]
      ?? (node.id.startsWith('pseudo:project:') ? t('项目', 'Project') : node.id.startsWith('pseudo:workspace:') ? t('工作区', 'Workspace') : '')
    const shownAt = view.filter === 'recent' && view.mode === 'opened' ? view.opened[node.id] : node.recencyAt
    const seen = shownAt > 0 ? activityFormat.format(shownAt) : ''
    const caller = item.caller
    const origin = caller ? t('发起：', 'From: ') + [caller.identity, caller.name].filter(Boolean).join(' · ')
      : t('未确认上级', 'No confirmed parent')
    const identity = item.bot ? 'Bot · ' + item.bot.name : ['Agent', node.agent, node.projectName].filter(Boolean).join(' · ')
    const details = view.tree ? [!match && t('上下文', 'Context'), origin, item.bot && node.projectName, node.waitNote, node.openReason].filter(Boolean).join(' · ')
      : task ? [node.agent, node.waitNote, node.selfRunning && node.status !== 'working' ? t('自身仍在运行', 'Still running') : '', node.where, seen, node.openReason].filter(Boolean).join(' · ') : node.where ?? ''
    card.row.classList.toggle('dependency', Boolean(view.tree))
    card.symbol.classList.toggle('running', task && node.status === 'working' && node.selfRunning !== false && !node.finishedAt)
    card.identity.toggleAttribute('hidden', !view.tree)
    if (view.tree) text(card.identity, identity)
    const picture = node.kind === 'bot' ? node : item.bot
    card.icon.toggleAttribute('hidden', Boolean(picture))
    card.face?.toggleAttribute('hidden', !picture)
    if (picture) updateAvatar(card, picture)
    const signature = JSON.stringify([node.historyOnly, view.tree, level, match, expandable, expanded, node.name, kind, ownText, activeText, details, view.language, node.canView, node.workspaceOnly, node.openReason])
    if (card.signature !== signature) {
      card.signature = signature
      card.name.disabled = task ? !node.canView || Boolean(node.openReason) : !expandable
      card.row.classList.toggle('is-collapsed', expandable && !expanded)
      card.row.classList.toggle('is-done-node', task && node.status === 'done')
      card.line.classList.toggle('is-static', card.name.disabled)
      card.line.classList.toggle('is-run', task && node.status === 'working')
      card.line.classList.toggle('is-wait', task && node.status === 'waiting')
      card.icon.classList.toggle('is-muted', task && node.status === 'done')
      const tone = { working: 'run', waiting: 'wait', waiting_external: 'hold', queued: 'queue', done: 'done' }
      card.status.parentNode.className = 'pill ' + tone[node.status]
      card.status.parentNode.hidden = !task
      card.row.dataset.level = String(level)
      card.row.dataset.context = String(task && !match)
      card.row.style.setProperty('--level', level)
      card.toggle.disabled = !expandable
      card.toggle.setAttribute('aria-expanded', String(expanded))
      card.toggle.setAttribute('aria-label', `${expanded ? t('收起', 'Collapse') : t('展开', 'Expand')} ${node.name}`)
      if (task) card.line.title = node.historyOnly ? t('查看只读 Worker 历史摘录', 'Read worker history excerpt') : node.openReason ?? (node.workspaceOnly ? t('仅打开工作区，需手动选择聊天', 'Open workspace only') : t('在 Orca 中定位', 'Open in Orca'))
      text(card.name, node.name + (node.historyOnly ? t(' · 只读历史', ' · Read-only history') : ''))
      text(card.kind, view.tree ? '' : kind)
      text(card.status, ownText)
      text(card.children, activeText)
      text(card.details, details)
      card.details.hidden = !details
    }
  }

  function render() {
    dependencies.hidden = !snapshot || view.filter !== 'working'
    dependencies.setAttribute('aria-pressed', String(Boolean(view.tree)))
    dependencies.classList.toggle('is-active', Boolean(view.tree))
    action('dependencies', view.tree ? t('返回列表', 'Back to list') : t('查看依赖树', 'Show dependency tree'), view.tree ? SVG.list : SVG.tree)
    document.documentElement.lang = t('zh-CN', 'en')
    const root = document.documentElement
    const host = ['light', 'dark'].find(scheme => root.classList.contains(scheme))
    root.dataset.theme = view.theme || host || 'light'
    root.toggleAttribute('data-own-palette', host !== root.dataset.theme)
    document.querySelector('.p-count').hidden = Boolean(snapshot) || failed
    for (const id of ['filters', 'search-toggle', 'fold-all']) get(id).hidden = !snapshot
    get('recent').hidden = !snapshot || view.filter !== 'recent'
    get('range').hidden = get('recent').hidden || view.mode === 'opened'
    text(get('workspace-action'), t('工作区已读…', 'Workspace read…'))
    const buttonLabels = [['最近', 'Recent'], ['等你处理', 'Needs you'], ['运行中', 'Running'], ['等待中', 'Waiting'], ['已完成', 'Done']]
    const rangeLabels = [['1 小时', '1 hour'], ['今天', 'Today'], ['昨天起', '2 days'], ['7 天', '7 days']]
    const modeLabels = [['最近活跃', 'Recently active'], ['最近打开', 'Recently opened']]
    function controls(buttons, labels, key, selected) {
      buttons.forEach((button, i) => {
        text(button, t(...labels[i]))
        button.classList.toggle('is-active', button.dataset[key] === selected)
        button.setAttribute('aria-pressed', String(button.dataset[key] === selected))
      })
    }
    controls(ranges, rangeLabels, 'range', view.range)
    controls(modes, modeLabels, 'mode', view.mode)
    const stamp = now()
    const { rows, ids, counts, agents, unread, last, since, hits } = project(snapshot?.roots ?? [], view, stamp)
    const subtitles = {
      recent: last ? fmtFinished(last, stamp, t) : '',
      waiting: since ? t('最久 ', 'up to ') + fmtWait(stamp - since) : '',
    }
    filters.forEach((button, i) => {
      const filter = button.dataset.filter
      const active = view.filter === filter
      const count = counts[filter]
      button.disabled = !count && !active && filter !== 'recent' && filter !== 'done'
      button.classList.toggle('is-active', active)
      button.classList.toggle('has-value', count > 0)
      button.setAttribute('aria-pressed', String(active))
      button.title = active ? t('再点一次显示全部任务', 'Click again to show all tasks') : t(...buttonLabels[i])
      button.querySelector('.tile-num').classList.toggle('is-long', count > 999)
      text(button.querySelector('.tile-num span'), String(count))
      text(button.querySelector('.tile-label'), t(...buttonLabels[i]))
      const sub = button.querySelector('.tile-sub')
      sub.hidden = !subtitles[filter]
      text(sub, subtitles[filter] || '')
    })
    const today = snapshot?.stats?.today
    get('today').hidden = !today
    if (today) {
      const least = today.partial ? '≥' : ''
      const sec = today.workerMedianSec
      const parts = [
        t('今日完成 Worker ', 'Done today: ') + least + today.workers + t('', today.workers === 1 ? ' Worker' : ' Workers'),
        t('会话 ', '') + least + today.sessions + t('', today.sessions === 1 ? ' session' : ' sessions'),
      ]
      if (sec != null) parts.push(t('Worker 耗时中位数 ', 'median Worker time ') + fmtDur(sec < 60 ? sec : Math.round(sec / 60) * 60))
      const summary = get('today')
      if (summary.textContent !== parts.join(' · ')) summary.replaceChildren(...parts.flatMap((part, i) => {
        const span = document.createElement('span')
        text(span, part)
        return i ? [' · ', span] : [span]
      }))
    }
    get('done').hidden = !snapshot || view.filter !== 'done'
    text(get('done-count'), t('共 ' + counts.done + ' 条', counts.done + ' in total'))
    get('unread').classList.toggle('is-active', view.unreadOnly)
    get('unread').setAttribute('aria-pressed', String(view.unreadOnly))
    text(get('unread').querySelector('span'), t('完成后未查看', 'Unseen after completion'))
    text(get('unread').querySelector('b'), String(unread.length))
    get('read-all').hidden = !unread.length
    const markLabel = t('标为已查看', 'Mark viewed')
    if (get('read-all').textContent !== markLabel) get('read-all').innerHTML = SVG.checks + markLabel
    const dark = root.dataset.theme === 'dark'
    const showSearch = view.search
    const anyExpanded = rows.some(row => row.expanded)
    function action(id, label, content) {
      const button = get(id)
      if (button.title === label) return
      button.title = label
      button.setAttribute('aria-label', label)
      button.innerHTML = content
    }
    text(document.querySelector('.p-title'), t('会话监控', 'Session Monitor'))
    action('language', t('切换到英文', 'Switch to Chinese'), t('EN', '中'))
    action('theme', dark ? t('切换到浅色', 'Switch to light') : t('切换到深色', 'Switch to dark'), dark ? SVG.sun : SVG.moon)
    action('search-toggle', showSearch ? t('关闭搜索并清空条件', 'Close and clear search') : t('搜索与按 Agent 筛选', 'Search and filter by agent'), SVG.search)
    action('fold-all', anyExpanded ? t('全部折叠', 'Collapse all') : t('全部展开', 'Expand all'), anyExpanded ? SVG.collapse : SVG.expand)
    get('search-toggle').setAttribute('aria-expanded', String(showSearch))
    get('search-toggle').classList.toggle('is-active', showSearch)
    get('search').hidden = !snapshot || !showSearch
    query.placeholder = t('搜任务、Bot、项目、模型', 'Task, Bot, project, model')
    query.ariaLabel = t('搜索任务', 'Search tasks')
    get('search-clear').title = get('search-clear').ariaLabel = t('清空关键词', 'Clear the keyword')
    get('search-agent').title = get('search-agent').ariaLabel = t('按 Agent 筛选', 'Filter by agent')
    modes[1].title = t('最近 12 小时从看板打开的任务，直接在 Orca 里切换不会记录', 'Opened from this board in the last 12 hours. Orca tab switches are not recorded.')
    get('search-clear').hidden = !view.query
    text(get('search-count'), view.query.trim() || view.agent ? t(hits + ' 条', hits + ' found') : '')
    const select = get('search-agent')
    select.classList.toggle('is-active', Boolean(view.agent))
    if (view.agent && !agents.has(view.agent)) agents.set(view.agent, 0)
    const nextOptions = JSON.stringify([view.language, ...agents])
    if (agentOptions !== nextOptions && document.activeElement !== select) {
      agentOptions = nextOptions
      select.replaceChildren(new Option(t('全部 Agent', 'All agents'), ''))
      for (const [name, count] of [...agents].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
        select.add(new Option(name + ' (' + count + ')', name))
      }
    }
    select.value = view.agent
    empty.hidden = rows.length > 0
    text(empty, snapshot ? t('当前筛选没有匹配的会话或 Worker。', 'No sessions or workers match.') : failed
      ? t('暂未取得可用记录。', 'No records available yet.') : '')
    get('updated').hidden = !snapshot
    text(get('updated'), snapshot ? (failed ? t('保留上次快照 ', 'Last snapshot ') : t('数据更新于 ', 'Updated at ')) + new Date(snapshot.generatedAt).toLocaleTimeString(t('zh-CN', 'en')) : '')

    const top = scroller.scrollTop
    const hasViewport = scroller.clientHeight > 0
    const focused = document.activeElement
    const shown = new Set(rows.map(item => item.node.id))
    const viewportTop = scroller.getBoundingClientRect().top
    // At the start, keep the newest row visible even when activity promotes it.
    const anchor = hasViewport && top > 0 && [...list.children].find(row => shown.has(row.dataset.id) && row.getBoundingClientRect().bottom > viewportTop)
    const offset = anchor ? anchor.getBoundingClientRect().top - viewportTop : 0
    for (const row of [...list.children]) {
      if (shown.has(row.dataset.id)) continue
      const job = todo.get(row.dataset.id)
      if (job) job.card.retryAt = 0
      todo.delete(row.dataset.id)
      row.remove()
    }
    for (const [id] of cards) {
      if (ids.has(id)) continue
      cards.delete(id)
      delete view.expanded[id]
      delete otherExpanded[id]
      try { storage?.removeItem(AVATAR_KEY + id) } catch {}
    }
    let cursor = list.firstElementChild
    for (const item of rows) {
      const id = item.node.id
      const card = cards.get(id) ?? makeCard(item.node)
      cards.set(id, card)
      updateCard(item, card)
      if (cursor !== card.row) {
        // Keep focus and running animations intact when activity reorders rows.
        if (card.row.isConnected && list.moveBefore) list.moveBefore(card.row, cursor)
        else list.insertBefore(card.row, cursor)
      }
      cursor = card.row.nextElementSibling
    }
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true })
    if (hasViewport && !restoredScroll && snapshot) {
      scroller.scrollTop = pendingScroll
      restoredScroll = true
    } else if (anchor?.isConnected) {
      scroller.scrollTop += anchor.getBoundingClientRect().top - viewportTop - offset
    } else if (hasViewport) {
      scroller.scrollTop = top
    }
    loadAvatars()
  }

  async function fetchBoard() {
    let packet = await request('board.get', snapshot ? { since: snapshot.generatedAt } : {})
    let json = ''
    const token = packet?.token
    while (packet?.token === token && typeof packet?.part === 'string') {
      json += packet.part
      if (packet.next === null) return JSON.parse(json)
      if (packet.next !== json.length || !packet.part.length) break
      packet = await request('board.page', { token, offset: packet.next })
    }
    throw new Error('快照传输中断')
  }

  function refresh() {
    if (disposed) return
    if (inFlight) return inFlight
    if (timer) cancel(timer)
    inFlight = fetchBoard().then(answer => {
      if (disposed) return
      const generation = (answer?.delta ?? answer?.snapshot)?.generatedAt
      if (answer?.ok && snapshot && generation < snapshot.generatedAt) return
      failed = !answer?.ok || (!answer.delta && !answer.snapshot?.roots?.length && snapshot?.roots.length && answer.warnings?.length > 0)
      if (failed) return
      if (!answer.delta && !Array.isArray(answer.snapshot?.roots)) throw new Error()
      snapshot = answer.delta ? applyDelta(snapshot, answer.delta) : answer.snapshot
      write(storage, SNAPSHOT_KEY, snapshot)
    }).catch(() => {
      if (disposed) return
      failed = true
    }).finally(() => {
      inFlight = undefined
      if (disposed) return
      render()
      if (plugin && !opening && !settleTimer && !document.hidden) void rememberWorkspace()
      timer = schedule(refresh, pollMs)
    })
    return inFlight
  }

  function change(update) {
    update()
    render()
    return saveView()
  }
  for (const button of filters) button.addEventListener('click', () => {
    if (view.tree) switchView()
    change(() => {
      expansion[view.filter] = view.expanded
      view.unreadOnly = false
      view.filter = view.filter === button.dataset.filter ? 'all' : button.dataset.filter
      view.expanded = Object.assign(Object.create(null), expansion[view.filter])
    })
  })
  for (const button of ranges) button.addEventListener('click', () => change(() => { view.range = button.dataset.range }))
  for (const button of modes) button.addEventListener('click', () => change(() => { view.mode = button.dataset.mode }))
  get('language').addEventListener('click', () => change(() => { view.language = t('en', 'zh') }))
  get('theme').addEventListener('click', () => change(() => {
    view.theme = view.theme === 'dark' || (!view.theme && document.documentElement.classList.contains('dark')) ? 'light' : 'dark'
  }))
  get('unread').addEventListener('click', () => change(() => { view.unreadOnly = !view.unreadOnly }))
  get('read-all').addEventListener('click', () => reportViewed(change(() => {
    for (const node of project(snapshot.roots, view, now()).unread) view.seen[node.id] = node.finishedAt
  })))

  const workspaceAction = get('workspace-action')
  const dialog = get('workspace-dialog')
  const historyDialog = get('history-dialog')
  historyDialog.addEventListener('close', () => get('history-messages').replaceChildren())
  function showHistory(node, history) {
    text(get('history-title'), t('只读历史摘录 · ', 'Read-only history excerpt · ') + node.name)
    text(get('history-notice'), t('此 Worker 会话可能用于多条派工。摘录来自原会话，未打开原生聊天。', 'This worker session may serve several dispatches. The excerpt is from the original session. No chat was opened.'))
    text(get('history-close'), t('关闭', 'Close'))
    get('history-messages').replaceChildren(...history.messages.flatMap(message => {
      const role = document.createElement('strong')
      text(role, message.role === 'user' ? t('用户', 'User') : t('Agent', 'Agent'))
      const body = document.createElement('p')
      text(body, message.text)
      return [role, body]
    }))
    if (!historyDialog.open) historyDialog.showModal()
  }
  const choice = get('workspace-choice')
  const confirm = get('workspace-confirm')
  const warn = () => {
    confirm.disabled = !choice.value
    const label = choice.value ? choice.selectedOptions[0].text + ' · ' : ''
    text(get('workspace-warning'), label + t(
      '清除整个工作区的 Orca 未读，可能包括筛选外会话、终端和刚到的消息。插件查看记录不变。',
      'Clears unread for the whole workspace, including activity outside filters, terminals and possibly new messages. Plugin views stay unchanged.'))
  }
  choice.onchange = warn
  get('workspace-cancel').onclick = () => dialog.close()
  workspaceAction.onclick = async () => {
    workspaceAction.disabled = true
    try {
      const options = await request('board.readChoices', {})
      if (disposed || document.hidden || view.filter !== 'done') return
      if (!options.length) return toast(t('未找到可核验的本机未读工作区。', 'No verified local unread workspace found.'))
      text(get('workspace-title'), t('选择 Orca 工作区', 'Choose an Orca workspace'))
      text(get('workspace-cancel'), t('取消', 'Cancel'))
      text(confirm, t('清除整个工作区未读', 'Clear all workspace unread'))
      choice.replaceChildren(new Option(t('请选择…', 'Select…'), ''), ...options.map(o => new Option(o.label, o.token)))
      warn()
      dialog.showModal()
    } catch {
      toast(t('无法读取工作区，未作更改。', 'Could not load workspaces. No changes.'))
    } finally { workspaceAction.disabled = false }
  }
  confirm.onclick = async () => {
    if (!dialog.open || !choice.value || document.hidden || disposed) return
    dialog.close()
    workspaceAction.disabled = true
    let result
    try { result = await request('board.readWorkspace', { token: choice.value }) }
    catch { result = 'unknown' }
    finally { workspaceAction.disabled = false }
    const message = result === 'clear' ? t('Orca 工作区未读已清除。', 'Workspace unread cleared.')
      : result === 'unavailable' ? t('无法复核工作区，未执行。', 'Could not verify workspace. Skipped.')
      : result === 'changed' ? t('工作区或活动已变化，未执行。', 'Workspace or activity changed. Skipped.')
      : result === 'unread' ? t('Orca 仍有未读，未重试。', 'Unread remains. Not retried.')
      : t('无法确认 Orca 操作结果，未重试。', 'Orca result unconfirmed. Not retried.')
    toast(message + t(' 插件记录不变。', ' Plugin views unchanged.'))
  }
  const query = get('search-query')
  get('search-clear').addEventListener('click', () => {
    query.value = ''
    updateQuery()
    query.focus()
  })
  query.value = view.query
  get('search-toggle').addEventListener('click', () => {
    change(() => {
      view.search = !view.search
      if (!view.search) { query.value = ''; view.query = ''; view.agent = '' }
    })
    if (view.search) query.focus()
  })
  function updateQuery() { change(() => { view.query = query.value }) }
  query.addEventListener('input', event => { if (!event.isComposing) updateQuery() })
  query.addEventListener('compositionend', updateQuery)
  query.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    get(query.value ? 'search-clear' : 'search-toggle').click()
  })
  get('search-agent').addEventListener('change', event => change(() => { view.agent = event.target.value }))
  get('fold-all').addEventListener('click', () => change(() => {
    const roots = snapshot?.roots ?? []
    const fold = project(roots, view, now()).rows.some(row => row.expanded)
    for (const row of project(roots, { ...view, expanded: {}, expandAll: true }, now()).rows) {
      if (row.expandable) view.expanded[row.node.id] = !fold
    }
  }))
  scroller.addEventListener('scroll', () => {
    if (!document.hidden && scroller.clientHeight > 0) write(storage, SCROLL_KEY, scroller.scrollTop)
  }, { passive: true })
  // Orca remembers a different sidebar on Bot pages. Restore once only if a visible
  // monitor was hidden at a workspace boundary. Same-workspace hides are user choices.
  let workspace = null
  let visibility = 0
  async function rememberWorkspace() {
    const revision = ++visibility
    try {
      const id = await request('board.workspace', {})
      if (!disposed && revision === visibility && !document.hidden) workspace = id
    } catch { if (revision === visibility) workspace = null }
  }
  function visibilityChanged() {
    visibility++
    if (document.hidden && dialog.open) dialog.close()
    if (document.hidden && historyDialog.open) historyDialog.close()
    const navigating = opening || Boolean(settleTimer)
    clearTimeout(settleTimer)
    settleTimer = undefined
    if (!document.hidden) {
      if (queuedOpen && !opening) drainOpen()
      else void rememberWorkspace()
      return
    }
    const previous = workspace
    workspace = null
    const revision = visibility
    if (previous && !disposed) {
      void request('board.restore', { previous, navigating }).catch(() => false).then(restored => {
        if (!restored && revision === visibility) queuedOpen = undefined
      })
    } else queuedOpen = undefined
  }
  if (plugin) {
    document.addEventListener('visibilitychange', visibilityChanged)
    if (!document.hidden) void rememberWorkspace()
  }
  const stop = () => {
    document.removeEventListener('visibilitychange', visibilityChanged)
    if (disposed) return
    saveView()
    disposed = true
    clearTimeout(toastTimer)
    clearTimeout(settleTimer)
    if (timer) cancel(timer)
  }
  document.defaultView?.addEventListener('pagehide', stop, { once: true })
  if (migrated || !saved?.since || saved?.expansion?.workspaces) saveView()
  render()
  refresh()
  return { refresh, stop }
}

export function bootPanel(frame) {
  const plugin = frame.orca?.plugin
  if (typeof plugin?.request !== 'function') return
  let storage
  try { storage = frame.localStorage } catch {}
  return startPanel(frame.document, { request: (method, input) => plugin.request(method, input, { timeoutMs: 90_000 }), storage })
}

if (typeof window !== 'undefined') bootPanel(window)
