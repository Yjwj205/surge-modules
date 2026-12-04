/*!
 * 打断请求 v2.0.0
 * 目标：省电（不轮询、能少调用就少调用）、低耗时（单次取列表 + 并发打断）、结果可验证
 * 入口：面板 / kill-active-requests.com 请求 / cron / network-changed
 * 说明：https://github.com/Yjwj205/surge-modules/tree/main/kill-active-requests
 */

const VERSION = '2.2.1'
const TRIGGER_HOST = 'kill-active-requests.com'
const API_TIMEOUT_SOFT = 900
const API_TIMEOUT_HARD = 2000

/* ============================== 参数 ============================== */
function parseArgs(s) {
  const o = {}
  if (!s || typeof s !== 'string') return o
  const parts = s.split('&')
  for (let i = 0; i < parts.length; i++) {
    const kv = parts[i]
    if (!kv) continue
    const eq = kv.indexOf('=')
    if (eq < 0) o[kv] = ''
    else o[kv.slice(0, eq)] = kv.slice(eq + 1)
  }
  return o
}

const A = parseArgs(typeof $argument === 'string' ? $argument : '')
const on = (k, d) => {
  const v = A[k]
  if (v === undefined || v === '') return d
  return v === '1' || v === 'true' || v === 'on'
}
const int = (k, d) => {
  const n = parseInt(A[k], 10)
  return isFinite(n) ? n : d
}
const clamp = (n, a, b) => (n < a ? a : n > b ? b : n)
// 模块参数里的 none 约定为“未填写”
const val = (k, d) => {
  const v = A[k]
  return !v || v === 'none' ? d : v
}

const CFG = {
  timeout: clamp(int('TIMEOUT', 10), 3, 60),
  dismiss: clamp(int('DISMISS', 0), 0, 60),
  hard: on('HARD', false),
  flushDns: on('FLUSH_DNS', false),
  verify: on('VERIFY', false),
  keepSpec: val('KEEP_RULE', ''),
  token: val('TOKEN', ''),
  apiKey: val('API_KEY', ''),
  panelTap: (A.PANEL_TAP || 'kill').toLowerCase(),
  panelRule: val('PANEL_RULE', ''),
  maxKill: Math.max(0, int('MAX_KILL', 0)),
  outMode: (A.OUT_MODE || 'rule').toLowerCase(),
  eventMode: (A.EVENT_MODE || 'change').toLowerCase(),
  eventHard: on('EVENT_HARD', false),
  debug: on('DEBUG', false),
}

/* ============================== 上下文 ============================== */
const T0 = Date.now()
const SCRIPT_TYPE = (typeof $script !== 'undefined' && $script.type) || ''
const isPanel = typeof $input !== 'undefined' && $input && $input.purpose === 'panel'
const isReq = typeof $request !== 'undefined' && !!$request
const CTX = isPanel ? 'panel' : isReq ? 'request' : SCRIPT_TYPE === 'event' ? 'event' : SCRIPT_TYPE === 'generic' ? 'panel' : 'cron'
// 脚本本次可用的时间预算（Surge 到点会直接掐断，所以我们自己先收手）
const BUDGET = CTX === 'request' ? Math.max(1500, (CFG.timeout - 2) * 1000) : 8000

/* JSC 引擎没有 clearTimeout（只有 WebView 有），直接调用会抛 ReferenceError 把脚本中止 */
function stopTimer(t) {
  try {
    if (typeof clearTimeout === 'function') clearTimeout(t)
  } catch (e) {}
}

let _done = false
function done(v) {
  if (_done) return
  _done = true
  try {
    $done(v || {})
  } catch (e) {}
}

/* 只在 http-request 场景兜底：面板/cron/event 的超时结果没有意义，反而会覆盖正确结果 */
if (CTX === 'request') {
  setTimeout(() => {
    if (_done) return
    done({ response: { status: 504, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'timeout' }) } })
  }, (CFG.timeout - 1) * 1000)
}

/* ============================== 存储 / API ============================== */
function read(k) {
  try {
    const v = $persistentStore.read(k)
    return v == null || v === '' ? null : JSON.parse(v)
  } catch (e) {
    return null
  }
}
function write(k, v) {
  try {
    $persistentStore.write(v == null ? null : JSON.stringify(v), k)
  } catch (e) {}
}

/* 每一次 API 都有独立超时：任何一个调用卡住都不会拖垮整次运行 */
function api(method, path, body, ms) {
  return new Promise(resolve => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve({ error: 'api-timeout' })
    }, ms || API_TIMEOUT_SOFT)
    try {
      $httpAPI(method, path, body || null, r => {
        if (settled) return
        settled = true
        stopTimer(timer)
        resolve(r || { error: 'empty-response' })
      })
    } catch (e) {
      stopTimer(timer)
      if (!settled) {
        settled = true
        resolve({ error: String(e) })
      }
    }
  })
}

async function killOne(id) {
  if (CFG.apiKey && LOCAL_OK !== false) {
    const r = await localAPI('POST', '/v1/requests/kill', { id }, 1200)
    if (r && !r.error) return r
    LOCAL_OK = false
  }
  return api('POST', '/v1/requests/kill', { id }, API_TIMEOUT_SOFT)
}

/* 走本机 HTTP API（127.0.0.1:6171）：$httpAPI 在 Network Extension 里不回调时的替代 */
function localAPI(method, path, body, ms) {
  return new Promise(resolve => {
    if (!CFG.apiKey) return resolve({ error: 'no-api-key' })
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve({ error: 'local-timeout' })
    }, ms || 3000)
    const cb = (err, resp, data) => {
      if (settled) return
      settled = true
      stopTimer(timer)
      if (err) return resolve({ error: String(err) })
      try {
        resolve(JSON.parse(data))
      } catch (e) {
        resolve({ error: 'bad-json' })
      }
    }
    const opts = {
      url: 'http://127.0.0.1:6171' + path,
      headers: { 'X-Key': CFG.apiKey, 'Content-Type': 'application/json' },
      timeout: Math.max(1, Math.ceil((ms || 3000) / 1000)),
    }
    try {
      if (method === 'GET') $httpClient.get(opts, cb)
      else $httpClient.post(Object.assign({}, opts, { body: JSON.stringify(body || {}) }), cb)
    } catch (e) {
      stopTimer(timer)
      if (!settled) {
        settled = true
        resolve({ error: String(e) })
      }
    }
  })
}

let LOCAL_OK = null // null=未知, false=本地 API 不可用，后续全部回落 $httpAPI

async function fetchActive() {
  if (CFG.apiKey && LOCAL_OK !== false) {
    const l = await localAPI('GET', '/v1/requests/active', null, 3000)
    if (l && Array.isArray(l.requests)) {
      LOCAL_OK = true
      return l.requests
    }
    if (l && l.error) {
      LOCAL_OK = false
      console.log('[kar] local api list: ' + l.error)
    }
  }
  const r = await api('GET', '/v1/requests/active', null, API_TIMEOUT_HARD)
  if (!r || r.error) throw new Error('读取活跃请求失败: ' + ((r && r.error) || '无响应'))
  return Array.isArray(r.requests) ? r.requests : []
}

/* ============================== 匹配 ============================== */
/* 语法：字段:表达式，! 取反，; 或换行分隔多条；/re/flags 视为正则，其余按子串（忽略大小写） */
const FIELDS = { rule: 1, host: 1, ip: 1, url: 1, method: 1, policy: 1, process: 1, device: 1, status: 1, id: 1, any: 1 }
const META = /[.*+?^${}()|[\]\\]/

function str(v) {
  return v == null ? '' : String(v).toLowerCase()
}
function hostOf(u) {
  if (!u) return ''
  const i = u.indexOf('://')
  if (i < 0) return ''
  let h = u.slice(i + 3)
  const j = h.search(/[/?#]/)
  if (j >= 0) h = h.slice(0, j)
  if (h.charAt(0) === '[') {
    const k = h.indexOf(']')
    if (k > 0) return h.slice(0, k + 1).toLowerCase()
  }
  const c = h.lastIndexOf(':')
  if (c > 0) h = h.slice(0, c)
  return h.toLowerCase()
}
function fieldsOf(r) {
  const u = r.URL || r.url || ''
  return {
    rule: str(r.rule),
    url: str(u),
    host: str(r.remoteHost || r.host || hostOf(u)),
    ip: str(r.remoteAddress || r.address),
    method: str(r.method),
    policy: str(r.policyName || r.policy),
    process: str(r.process || r.processName),
    device: str(r.device),
    status: r.status == null ? '' : String(r.status),
    id: r.id == null ? '' : String(r.id),
  }
}

const GLOBBY = { host: 1, process: 1, device: 1 }
// host/process/device 用通配符语义：* 匹配任意串，? 匹配单字符，其余按字面
function globToRegExp(s) {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    if (c === '*') out += '.*'
    else if (c === '?') out += '.'
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(out, 'i')
}

function compileOne(raw) {
  let s = String(raw).trim()
  if (!s) return null
  let neg = false
  if (s.charAt(0) === '!') {
    neg = true
    s = s.slice(1).trim()
  }
  let field = 'rule'
  const c = s.indexOf(':')
  if (c > 0) {
    const p = s.slice(0, c).toLowerCase()
    if (FIELDS[p]) {
      field = p
      s = s.slice(c + 1)
    }
  }
  if (!s) return null

  const m = /^\/([\s\S]+)\/([a-z]*)$/i.exec(s)
  try {
    if (!m && GLOBBY[field]) {
      const gre = globToRegExp(s)
      return { field, neg, test: (v) => gre.test(v) }
    }
    if (m) {
      const re = new RegExp(m[1], (m[2] || 'i').replace(/g/g, ''))
      return { field, neg, test: v => re.test(v) }
    }
    if (META.test(s)) {
      const re = new RegExp(s, 'i')
      return { field, neg, test: v => re.test(v) }
    }
    const lit = s.toLowerCase()
    return { field, neg, test: v => v.indexOf(lit) >= 0 }
  } catch (e) {
    return { field, neg, error: '正则无效: ' + s }
  }
}

function compileSpec(spec) {
  const out = []
  if (!spec) return out
  const parts = String(spec).split(/[;\n]/)
  for (let i = 0; i < parts.length; i++) {
    const c = compileOne(parts[i])
    if (c) out.push(c)
  }
  return out
}

function hit(clause, f) {
  const v = clause.field === 'any' ? f.rule + '\n' + f.url + '\n' + f.host + '\n' + f.ip + '\n' + f.policy + '\n' + f.process : f[clause.field] || ''
  const r = clause.test(v)
  return clause.neg ? !r : r
}

/* 返回：命中的请求（已排除触发请求自身/白名单）、无效正则、被白名单挡下的数量 */
function selectRequests(list, spec, keepSpec) {
  const rules = compileSpec(spec)
  const keeps = compileSpec(keepSpec)
  const errors = []
  for (let i = 0; i < rules.length; i++) if (rules[i].error) errors.push(rules[i].error)
  for (let i = 0; i < keeps.length; i++) if (keeps[i].error) errors.push(keeps[i].error)

  const out = []
  let kept = 0
  for (let i = 0; i < list.length; i++) {
    const r = list[i]
    const f = fieldsOf(r)
    // 触发请求本身永远不杀：否则返回结果页的那条连接会被自己打断
    if (f.host === TRIGGER_HOST || f.url.indexOf(TRIGGER_HOST) >= 0) continue
    if (keeps.length) {
      let k = false
      for (let j = 0; j < keeps.length; j++) if (!keeps[j].error && hit(keeps[j], f)) { k = true; break }
      if (k) { kept++; continue }
    }
    if (!rules.length) { out.push({ r, f }); continue }
    for (let j = 0; j < rules.length; j++) {
      if (!rules[j].error && hit(rules[j], f)) { out.push({ r, f }); break }
    }
  }
  return { items: out, errors, kept }
}

/* ============================== 打断 ============================== */
const CONCURRENCY = 8

/* 并发按 id 杀，带总预算：到点就停，并如实返回 partial，绝不假装成功 */
async function killById(items, budget) {
  const t0 = Date.now()
  const limit = budget || BUDGET
  const total = items.length
  let idx = 0
  let killed = 0
  let failed = 0
  let lastError = null
  const max = CFG.maxKill > 0 ? Math.min(total, CFG.maxKill) : total

  async function worker() {
    while (true) {
      if (idx >= max) return
      if (Date.now() - t0 > limit) return
      const it = items[idx++]
      const r = await killOne(it.r.id)
      if (r && r.error) {
        failed++
        lastError = r.error
      } else {
        killed++
        if (CFG.debug) console.log('[kar] kill ' + (it.f.method || '') + ' ' + it.f.host + ' | ' + it.f.rule)
      }
    }
  }

  const ws = []
  const n = Math.min(CONCURRENCY, max)
  for (let i = 0; i < n; i++) ws.push(worker())
  await Promise.all(ws)

  return {
    killed,
    failed,
    matched: total,
    processed: idx,
    partial: idx < total && (idx >= max ? CFG.maxKill > 0 : true),
    ms: Date.now() - t0,
    error: lastError,
  }
}

/* 彻底重置：切出站模式让所有连接断一次。
   安全约束：① 中间态永不使用 direct（否则是代理绕过窗口）② try/finally 必须还原
   ③ 还原失败就留下 kar_mode 供下次运行自愈 ④ 并发用 kar_lock 互斥 */
async function hardReset(flushDns, allowApi) {
  const t0 = Date.now()
  const lock = read('kar_lock')
  if (lock && Date.now() - lock < 15000) return { killed: 0, matched: 0, ms: 0, skipped: 'locked' }
  write('kar_lock', Date.now())

  const m = (CFG.outMode || 'rule').toLowerCase()
  const before = m === 'direct' ? 'direct' : m === 'global' || m === 'global-proxy' || m === 'proxy' ? 'global-proxy' : 'rule'
  const mid = before === 'global-proxy' ? 'rule' : 'global-proxy'
  let ok = false
  let how = ''
  try {
    // 首选 $surge：同步调用，不走 HTTP API（在 Network Extension 里 $httpAPI 可能不回调）
    if (typeof $surge !== 'undefined' && $surge && typeof $surge.setOutboundMode === 'function') {
      $surge.setOutboundMode(mid)
      ok = !!$surge.setOutboundMode(before)
      how = 'surge'
    } else if (allowApi === false) {
      how = 'none'
    } else {
      const g = await api('GET', '/v1/outbound', null, API_TIMEOUT_SOFT)
      const b = (g && g.mode) || before
      write('kar_mode', { mode: b, t: Date.now() })
      await api('POST', '/v1/outbound', { mode: b === 'proxy' ? 'rule' : 'proxy' }, 1500)
      for (let i = 0; i < 2 && !ok; i++) {
        await api('POST', '/v1/outbound', { mode: b }, 1500)
        const now = await api('GET', '/v1/outbound', null, API_TIMEOUT_SOFT)
        ok = !!now && now.mode === b
      }
      how = 'httpapi'
    }
  } catch (e) {
    console.log('[kar] hard reset error: ' + e)
  } finally {
    if (!ok) {
      try {
        if (typeof $surge !== 'undefined' && $surge && $surge.setOutboundMode) $surge.setOutboundMode(before)
      } catch (e) {}
      write('kar_mode', { mode: before, t: Date.now() })
    } else {
      write('kar_mode', null)
    }
    write('kar_lock', null)
  }
  if (flushDns) {
    try {
      await api('POST', '/v1/dns/flush', null, API_TIMEOUT_SOFT)
    } catch (e) {}
  }
  return { killed: -1, matched: -1, ms: Date.now() - t0, mode: before, restored: ok, how }
}

/* 崩溃自愈：只有遗留标记（>20s 的未完成硬杀）才会产生一次调用 */
async function recoverMode() {
  const st = read('kar_mode')
  if (!st || !st.mode) return null
  if (Date.now() - (st.t || 0) < 20000) return null
  const r = await api('POST', '/v1/outbound', { mode: st.mode }, 1500)
  if (r && !r.error) {
    write('kar_mode', null)
    console.log('[kar] 已恢复出站模式: ' + st.mode)
    return st.mode
  }
  return null
}

/* ============================== 通知 / 统计 ============================== */
function notify(title, sub, body) {
  try {
    if (CFG.dismiss > 0) $notification.post(title, sub, body, { 'auto-dismiss': CFG.dismiss })
    else $notification.post(title, sub, body)
  } catch (e) {}
}

function summarize(items, limit) {
  // 按「规则名」汇总，不再逐条列 IP/域名
  const seen = {}
  const out = []
  for (let i = 0; i < items.length && out.length < limit; i++) {
    const it = items[i]
    const k = String(it.r.rule || it.f.policy || it.f.host || '').trim()
    if (!k || seen[k]) continue
    seen[k] = 1
    out.push(k.length > 28 ? k.slice(0, 28) + '…' : k)
  }
  return out.join(' · ')
}

function saveStats(o) {
  write('kar_state', o)
}

function timeText(ts) {
  const d = new Date(ts)
  const p = n => (n < 10 ? '0' + n : '' + n)
  return p(d.getHours()) + ':' + p(d.getMinutes())
}

/* ============================== 面板 ============================== */
async function runPanel() {
  const t0 = Date.now()
  const trigger = typeof $trigger !== 'undefined' ? $trigger : ''

  // reset 模式：完全不碰 $httpAPI（某些环境下它不回调），只做彻底重置
  if ((A.PANEL_MODE || 'reset').toLowerCase() !== 'stats') {
    let res = null
    if (trigger === 'button' || trigger === 'intent') {
      res = await hardReset(CFG.flushDns, false)
      if (res.how === 'none') {
        return done({
          title: '❌ 不支持',
          content: '没有 $surge.setOutboundMode\n可把 ENGINE 改成 webview 再试',
          icon: A.ICON || 'xmark.circle',
          'icon-color': A.ICON_COLOR || '#C5424A',
        })
      }
      saveStats({ t: Date.now(), killed: -1, matched: 0, ms: res.ms, hard: true })
      notify('面板触发', res.restored ? '已彻底重置连接' : '已重置（未确认）', `出站 ${res.mode || '?'} · ${res.ms}ms`)
    }
    const st = read('kar_state')
    const last = st ? `上次 ${timeText(st.t)} · ${st.ms}ms` : ''
    return done({
      title: res ? (res.restored ? '已重置连接' : '已重置（未确认）') : '点击重置连接',
      content: (res ? `出站 ${res.mode || '?'} · ⏱ ${res.ms}ms\n点击可再次重置` : `会断开全部连接${last ? '\n' + last : ''}`) + `\nv${VERSION}`,
      icon: A.ICON || 'xmark.circle',
      'icon-color': A.ICON_COLOR || '#C5424A',
    })
  }

  let list = null
  let err = null
  try {
    list = await fetchActive()
  } catch (e) {
    err = e.message || String(e)
  }

  let res = null
  const wantKill = !err && (trigger === 'button' ? CFG.panelTap !== 'refresh' : trigger === 'intent')

  if (wantKill) {
    await recoverMode()
    const spec = trigger === 'intent' && typeof $intent !== 'undefined' && $intent ? $intent.parameter || '' : CFG.panelRule
    const { items, errors } = selectRequests(list, spec, CFG.keepSpec)
    if (errors.length) console.log('[kar] ' + errors.join('; '))
    if (CFG.hard) {
      res = await hardReset(CFG.flushDns)
      res.matched = list.length
    } else {
      res = await killById(items)
    }
    saveStats({ t: Date.now(), killed: res.killed, matched: res.matched || 0, ms: res.ms, hard: !!CFG.hard })

    if (res.killed === -1) {
      // 彻底重置不区分条数
      notify('面板触发', '已重置连接', `出站 ${res.mode || '?'} · ${res.ms}ms${res.restored ? '' : ' · ⚠️ 模式未确认'}`)
    } else if (res.killed > 0) {
      const extra = summarize(items, 3)
      notify('面板触发', `打断 ${res.killed}/${res.matched}`, `${extra ? extra + '\n' : ''}⏱ ${res.ms}ms`)
    }
  }

  // 面板只做一次取数，不再为“打断后剩几条”多发一次请求
  let title
  let content
  if (err) {
    title = '❌ 读取失败'
    content = err
  } else if (res && res.killed >= 0) {
    title = `已打断 ${res.killed}/${res.matched}`
    content = `⏱ ${res.ms}ms${res.partial ? ' · 未杀完' : ''}${res.failed ? ` · 失败 ${res.failed}` : ''}` + `\n活跃 ${list.length}（打断前）`
  } else if (res && res.killed === -1) {
    title = res.skipped ? '已跳过（正在执行）' : res.restored ? '已彻底重置' : '已重置（未确认）'
    content = `出站 ${res.mode || '?'} · ⏱ ${res.ms}ms`
  } else {
    const st = read('kar_state')
    title = `活跃请求 ${list.length}`
    content =
      (CFG.panelTap === 'refresh' ? '点击刷新' : '点击一键打断') +
      (st ? `\n上次 ${timeText(st.t)} · ${st.hard ? '重置' : st.killed + '/' + st.matched} · ${st.ms}ms` : '')
  }

  content = content + `\nv${VERSION}`
  done({
    title,
    content,
    icon: A.ICON || 'xmark.circle',
    'icon-color': A.ICON_COLOR || '#C5424A',
  })
  if (CFG.debug) console.log('[kar] panel ' + (Date.now() - t0) + 'ms')
}

/* ============================== HTTP 请求触发 ============================== */
function parseQuery(url) {
  const q = {}
  const i = (url || '').indexOf('?')
  if (i < 0) return q
  const s = url.slice(i + 1)
  const parts = s.split('&')
  for (let n = 0; n < parts.length; n++) {
    const kv = parts[n]
    if (!kv) continue
    const eq = kv.indexOf('=')
    const k = eq < 0 ? kv : kv.slice(0, eq)
    const v = eq < 0 ? '' : kv.slice(eq + 1)
    try {
      q[decodeURIComponent(k)] = decodeURIComponent(v)
    } catch (e) {
      q[k] = v
    }
  }
  return q
}

function json(status, obj) {
  return { response: { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) } }
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function page(status, inner) {
  const body =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{font:14px/1.5 -apple-system,sans-serif;margin:16px;color:#111}' +
    'h2{font-size:17px;margin:0 0 4px}p{color:#666;margin:4px 0 12px}' +
    'table{border-collapse:collapse;width:100%;font-size:12px}td{padding:5px 4px;border-bottom:1px solid #eee;vertical-align:top}' +
    'td.u{word-break:break-all;color:#333}td.r{color:#888;white-space:nowrap}a{color:#0a7;text-decoration:none;white-space:nowrap}' +
    '.k{font-size:12px;color:#888}</style>' +
    inner
  return { response: { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body } }
}

function tokenQS() {
  return CFG.token ? '&token=' + encodeURIComponent(CFG.token) : ''
}

async function runRequest() {
  const url = $request.url || ''
  const q = parseQuery(url)
  // 自检：分别验证 $surge 与 $httpAPI 在当前上下文是否可用
  if (q.apitest === '1') {
    const out = { hasHttpAPI: typeof $httpAPI, hasSurge: typeof $surge, hasApiKey: !!CFG.apiKey }
    if (typeof $surge !== 'undefined' && $surge && $surge.selectGroupDetails) {
      try {
        out.groups = Object.keys(($surge.selectGroupDetails() || {}).groups || {}).length
      } catch (e) {
        out.surgeError = String(e)
      }
    }
    if (CFG.apiKey) {
      out.localApi = await localAPI('GET', '/v1/outbound', null, 3500)
      return done(json(200, out))
    }
    let fired = false
    const finish = () => done(json(200, out))
    try {
      $httpAPI('GET', '/v1/outbound', {}, r => {
        if (fired) return
        fired = true
        out.api = r
        finish()
      })
    } catch (e) {
      out.apiError = String(e)
      fired = true
      return finish()
    }
    setTimeout(() => {
      if (fired) return
      fired = true
      out.api = 'no-callback'
      finish()
    }, 2500)
    return
  }

  // 健康检查：不调用任何 API，用来判断脚本到底有没有跑起来
  if (q.ping === '1') {
    return done(page(200, `<h2>pong</h2><p>脚本已执行 · v${VERSION}</p>`))
  }
  if (CFG.token && q.token !== CFG.token) {
    return done(json(403, { error: 'forbidden' }))
  }

  // 单条直杀：零次 GET，最快路径
  const accept = (($request.headers && ($request.headers.Accept || $request.headers.accept)) || '').toLowerCase()
  const wantsJson = q.json === '1' || (!!accept && accept.indexOf('text/html') < 0)

  if (q.id) {
    const idv = /^\d+$/.test(q.id) ? parseInt(q.id, 10) : q.id
    const r = await killOne(idv)
    const ok = !(r && r.error)
    if (wantsJson) return done(json(ok ? 200 : 500, { id: q.id, ok, error: ok ? undefined : r.error }))
    return done(page(ok ? 200 : 500, `<h2>${ok ? '✅ 已打断' : '❌ 打断失败'}</h2><p>id ${esc(q.id)}${ok ? '' : ' · ' + esc(r.error)}</p><p class="k"><a href="?${tokenQS().slice(1)}">返回</a></p>`))
  }

  const spec = q.rule || q.REQ_RULE || ''
  const dry = q.dry === '1' || q.dry === 'true'
  // 允许本次请求覆盖 HARD：平时精确杀，个别快捷指令才做彻底重置
  const hard = q.hard === '1' ? true : q.hard === '0' ? false : CFG.hard

  // 彻底重置不需要活跃列表：一次 API 都不发，$httpAPI 卡住也能用
  if (hard && !dry) {
    const t0 = Date.now()
    const res = await hardReset(CFG.flushDns, false)
    const elapsed = Date.now() - t0
    saveStats({ t: Date.now(), killed: -1, matched: 0, ms: elapsed, hard: true })
    if (on('REQ_NOTIFY', true)) {
      notify('请求触发', res.skipped ? '已跳过（正在执行）' : '已彻底重置连接', `出站 ${res.mode || '?'} · ⏱ ${elapsed}ms${res.restored ? '' : ' · ⚠️ 未确认'}`)
    }
    const noSurge = res.how === 'none'
    if (wantsJson) {
      return done(json(200, { hard: true, mode: res.mode, restored: !!res.restored, skipped: res.skipped, ms: elapsed, error: noSurge ? 'no-surge-api' : undefined }))
    }
    return done(page(200, `<h2>${noSurge ? '当前环境不支持彻底重置' : res.skipped ? '已跳过' : res.restored ? '已彻底重置' : '已重置（未确认）'}</h2><p>${noSurge ? '没有 $surge.setOutboundMode，可把 ENGINE 改成 webview 再试' : '出站 ' + esc(res.mode || '?') + ' · ⏱ ' + elapsed + 'ms'}</p>`))
  }

  const t0 = Date.now()
  let list
  try {
    list = await fetchActive()
  } catch (e) {
    const msg = e.message || String(e)
    return done(q.json === '1' ? json(500, { error: msg }) : page(500, `<h2>❌ 读取失败</h2><p>${esc(msg)}</p>`))
  }

  const { items, errors, kept } = selectRequests(list, spec, CFG.keepSpec)
  let res = { killed: 0, failed: 0, matched: items.length, ms: 0, partial: false }
  if (!dry) {
    await recoverMode()
    res = hard ? await hardReset(CFG.flushDns) : await killById(items)
    if (CFG.verify && !hard) {
      try {
        const after = await fetchActive()
        res.after = after.length
        res.remaining = selectRequests(after, spec, CFG.keepSpec).items.length
      } catch (e) {}
    }
    res.errors = errors
    res.kept = kept
  }

  const elapsed = Date.now() - t0
  const killed = res.killed === -1 ? items.length : res.killed
  saveStats({ t: Date.now(), killed, matched: items.length, ms: elapsed, hard, spec })

  if (!dry && on('REQ_NOTIFY', true) && (killed > 0 || errors.length)) {
    notify('请求触发', hard ? '已彻底重置连接' : `打断 ${killed}/${items.length}`, `${summarize(items, 3) || '无匹配'}\n⏱ ${elapsed}ms${errors.length ? '\n⚠️ ' + errors.length + ' 条表达式无效' : ''}`)
  }

  if (q.json === '1' || wantsJson) {
    return done(json(200, { killed, matched: items.length, failed: res.failed || 0, skipped: kept || 0, ms: elapsed, partial: !!res.partial, hard, locked: res.skipped ? true : undefined, after: res.after, errors }))
  }

  const rows = items
    .slice(0, 40)
    .map(it => {
      const f = it.f
      const kill = q.dry ? '' : `<a href="?id=${encodeURIComponent(f.id)}${tokenQS()}">打断</a>`
      return `<tr><td>${esc(it.r.method || f.method || '?')}</td><td class="u">${esc(f.host || f.ip)}<br><span class="r">${esc(f.rule || f.policy)}</span></td><td>${kill}</td></tr>`
    })
    .join('')

  const head =
    `<h2>活跃 ${list.length} · 匹配 ${items.length}${dry ? '（预演，未打断）' : hard ? ' · 已彻底重置' : ' · 已打断 ' + killed}${kept ? ' · 白名单跳过 ' + kept : ''}</h2>` +
    `<p>⏱ ${elapsed}ms${res.partial ? ' · 未杀完（时间预算用尽）' : ''}${errors.length ? ' · ⚠️ ' + esc(errors.join('; ')) : ''}</p>`

  return done(
    page(
      200,
      head +
        (rows ? `<table>${rows}</table>` : '<p>没有可打断的请求。</p>') +
        `<p class="k"><a href="?${tokenQS().slice(1)}">刷新</a> · <a href="?rule=${encodeURIComponent('')}${tokenQS()}">全部打断</a> · <a href="?rule=${encodeURIComponent(spec)}&dry=1${tokenQS()}">预演</a></p>`
    )
  )
}

/* ============================== 定时 ============================== */
async function runCron() {
  await recoverMode()
  const spec = A.CRON_RULE || ''
  // 没有规则就什么都不做：一次 API 都不发（原版会掉进“网络变化”分支，直接全杀）
  if (!spec) return done({})

  const list = await fetchActive()
  const { items } = selectRequests(list, spec, CFG.keepSpec)
  if (!items.length) return done({})

  const res = CFG.hard ? await hardReset(CFG.flushDns) : await killById(items)
  const killed = res.killed === -1 ? items.length : res.killed
  saveStats({ t: Date.now(), killed, matched: items.length, ms: res.ms, hard: !!CFG.hard, spec })

  if (on('CRON_NOTIFY', true) && killed > 0) {
    notify('定时打断', `${killed}/${items.length}`, `${summarize(items, 3)}\n⏱ ${res.ms}ms`)
  }
  done({})
}

/* ============================== 网络变化 ============================== */
function fingerprint() {
  const n = (typeof $network !== 'undefined' && $network) || {}
  const w = n.wifi || {}
  const v4 = n.v4 || {}
  const v6 = n.v6 || {}
  const cell = n['cellular-data'] || {}
  return {
    wifi: w.ssid || w.bssid || '',
    bssid: w.bssid || '',
    iface: v4.primaryInterface || '',
    addr: v4.primaryAddress || '',
    addr6: v6.primaryAddress || '',
    radio: cell.radio || '',
  }
}

async function runEvent() {
  await recoverMode()
  const fp = fingerprint()
  const key = JSON.stringify(fp)
  const prev = read('kar_net')
  const prevKey = prev && prev.key
  const hadWifi = !!(prev && prev.wifi)
  const hasWifi = !!fp.wifi

  // 先落盘，保证同一次事件里多次触发不会互相判成“变化”
  write('kar_net', { key, wifi: fp.wifi, t: Date.now() })

  if (prevKey === key) return done({})
  const changed = CFG.eventMode === 'leave' ? hadWifi && !hasWifi : !!prevKey && prevKey !== key && (hadWifi || hasWifi || fp.addr !== '')
  if (!changed) return done({})
  // 抖动去抖：3 秒内的重复事件只认第一次
  if (prev && prev.t && Date.now() - prev.t < 3000) return done({})
  if (CFG.debug) console.log('[kar] network changed: ' + (prevKey || '') + ' -> ' + key)

  const list = await fetchActive()
  const { items } = selectRequests(list, '', CFG.keepSpec)
  const res = CFG.eventHard ? await hardReset(CFG.flushDns) : await killById(items)
  const killed = res.killed === -1 ? items.length : res.killed
  if (killed > 0) saveStats({ t: Date.now(), killed, matched: items.length, ms: res.ms, hard: !!CFG.eventHard })

  if (on('EVENT_NOTIFY', true) && killed > 0) {
    notify('网络变化', `打断 ${killed}`, `⏱ ${res.ms}ms`)
  }
  done({})
}

/* ============================== 入口 ============================== */
;(async () => {
  if (CTX === 'panel') return runPanel()
  if (CTX === 'request') return runRequest()
  if (CTX === 'event') return runEvent()
  return runCron()
})().catch(e => {
  const msg = (e && e.message) || String(e)
  console.log('[kar] ' + msg)
  if (CTX === 'panel') {
    return done({ title: '❌ 打断请求', content: msg, icon: A.ICON || 'xmark.circle', 'icon-color': A.ICON_COLOR || '#C5424A' })
  }
  if (CTX === 'request') return done(json(500, { error: msg }))
  notify('打断请求', '❌ 失败', msg)
  done({})
})
