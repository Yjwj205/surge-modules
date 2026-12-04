/*
 * 打断请求 v2 的本地测试：用 vm 模拟 Surge 运行时（$httpAPI/$persistentStore/$network/$request…）
 * 运行：node test/run.js
 */
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const CODE = fs.readFileSync(path.join(__dirname, '..', 'kill-active-requests.js'), 'utf8')

let pass = 0
let fail = 0
const failures = []

function check(name, cond, extra) {
  if (cond) {
    pass++
    console.log('  ok   ' + name)
  } else {
    fail++
    failures.push(name + (extra ? ' -> ' + extra : ''))
    console.log('  FAIL ' + name + (extra ? ' -> ' + extra : ''))
  }
}

function rq(id, url, rule, extra) {
  return Object.assign({ id, URL: url, method: 'GET', rule, policyName: 'Proxy', status: 200 }, extra || {})
}

function makeSurge(opt) {
  opt = opt || {}
  const st = {
    mode: opt.mode || 'rule',
    requests: (opt.requests || []).slice(),
    killed: [],
    calls: [],
    modes: [],
    dns: 0,
    notes: [],
    localCalls: [],
    store: new Map(Object.entries(opt.store || {})),
  }
  st.removed = id => st.killed.push(id)

  const api = (method, path2, body, cb) => {
    st.calls.push(method + ' ' + path2 + (body ? ' ' + JSON.stringify(body) : ''))
    setTimeout(() => {
      try {
        if (path2 === '/v1/requests/active' && method === 'GET') {
          if (opt.failActive) return cb({ error: 'active-failed' })
          return cb({ requests: st.requests.filter(r => st.killed.indexOf(r.id) < 0) })
        }
        if (path2 === '/v1/requests/kill' && method === 'POST') {
          if (opt.failKill) return cb({ error: 'kill-failed' })
          st.killed.push(body.id)
          return cb({})
        }
        if (path2 === '/v1/outbound' && method === 'GET') return cb({ mode: st.mode })
        if (path2 === '/v1/outbound' && method === 'POST') {
          if (opt.failOutbound && opt.failOutbound(st.modes.length)) return cb({ error: 'outbound-failed' })
          st.mode = body.mode
          st.modes.push(body.mode)
          return cb({})
        }
        if (path2 === '/v1/dns/flush') {
          st.dns++
          return cb({})
        }
        return cb({ error: 'unknown-path' })
      } catch (e) {
        cb({ error: String(e) })
      }
    }, opt.delay || 0)
  }

  const key = opt.apiKey || 'k'
  const httpClient = {
    get: (opts, cb) => {
      st.localCalls.push('GET ' + opts.url)
      setTimeout(() => {
        if (!opts.headers || opts.headers['X-Key'] !== key) return cb(null, { status: 401 }, '{"error":"invalid key"}')
        if (opts.url.indexOf('/v1/requests/active') > 0) {
          return cb(null, { status: 200 }, JSON.stringify({ requests: st.requests.filter(r => st.killed.indexOf(r.id) < 0) }))
        }
        if (opts.url.indexOf('/v1/outbound') > 0) return cb(null, { status: 200 }, JSON.stringify({ mode: st.mode }))
        cb(null, { status: 404 }, '{}')
      }, 0)
    },
    post: (opts, cb) => {
      st.localCalls.push('POST ' + opts.url)
      setTimeout(() => {
        if (!opts.headers || opts.headers['X-Key'] !== key) return cb(null, { status: 401 }, '{"error":"invalid key"}')
        const body = JSON.parse(opts.body || '{}')
        if (opts.url.indexOf('/v1/requests/kill') > 0) {
          st.killed.push(body.id)
          return cb(null, { status: 200 }, '{}')
        }
        cb(null, { status: 404 }, '{}')
      }, 0)
    },
  }
  return { st, api, httpClient }
}

function run(opt) {
  const { st, api, httpClient } = makeSurge(opt)
  const out = { st, done: [], value: null }
  const sandbox = {
    $argument: opt.argument === undefined ? '' : opt.argument,
    $script: { type: opt.type || 'cron' },
    $httpAPI: api,
    $httpClient: httpClient,
    $persistentStore: {
      read: k => (st.store.has(k) ? st.store.get(k) : null),
      write: (v, k) => {
        if (v === null || v === undefined) st.store.delete(k)
        else st.store.set(k, v)
        return true
      },
    },
    $notification: { post: (t, s, b, o) => st.notes.push({ t, s, b, o }) },
    $done: v => {
      out.done.push(v)
      if (out.value === null) out.value = v
    },
    setTimeout,
    console: { log: () => {} },
  }
  if (!opt.noClearTimeout) sandbox.clearTimeout = clearTimeout
  if (opt.request) sandbox.$request = opt.request
  if (opt.network) sandbox.$network = opt.network
  if (opt.panel) {
    sandbox.$input = { purpose: 'panel', panelName: 'X' }
    sandbox.$trigger = opt.trigger || 'button'
  }
  if (opt.intent) sandbox.$intent = opt.intent
  if (opt.surge) {
    sandbox.$surge = {
      setOutboundMode: m => {
        st.modes.push(m)
        st.mode = m
        return true
      },
      selectGroupDetails: () => ({ groups: {}, decisions: {} }),
    }
  }

  const ctx = vm.createContext(sandbox)
  vm.runInContext(CODE, ctx, { filename: 'kill-active-requests.js' })

  return new Promise(resolve => {
    const t0 = Date.now()
    const tick = () => {
      if (out.done.length || Date.now() - t0 > 9000) {
        return setTimeout(() => resolve(out), 60)
      }
      setTimeout(tick, 5)
    }
    tick()
  })
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  /* ---------------- 面板 ---------------- */
  console.log('\n[面板]')
  let r = await run({ type: 'generic', panel: true, trigger: 'auto-interval', argument: 'PANEL_MODE=stats', requests: [rq(1, 'https://a.com/1', 'RULE-SET A')] })
  check('自动刷新只取一次列表', r.st.calls.length === 1 && r.st.calls[0].startsWith('GET /v1/requests/active'), JSON.stringify(r.st.calls))
  check('自动刷新不杀', r.st.killed.length === 0)
  check('面板标题正确', /活跃请求 1/.test(r.value.title), JSON.stringify(r.value))

  r = await run({
    type: 'generic',
    panel: true,
    trigger: 'button',
    argument: 'PANEL_MODE=stats&KEEP_RULE=host:push.apple.com',
    requests: [
      rq(1, 'https://a.com/1', 'RULE-SET A'),
      rq(2, 'https://push.apple.com/x', 'Apple'),
      rq(3, 'http://kill-active-requests.com/', ''),
    ],
  })
  check('面板点击只杀匹配项', r.st.killed.join(',') === '1', JSON.stringify(r.st.killed))
  check('白名单生效', r.st.killed.indexOf(2) < 0)
  check('不杀触发请求自身', r.st.killed.indexOf(3) < 0)
  check('面板点击后只发 1 次列表请求', r.st.calls.filter(c => c.indexOf('active') > 0).length === 1, JSON.stringify(r.st.calls))
  check('面板显示耗时', /ms/.test(r.value.content), JSON.stringify(r.value))

  /* ---------------- 请求触发 ---------------- */
  console.log('\n[请求触发]')
  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?rule=RULE-SET%20Telegram', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://t.me/1', 'RULE-SET Telegram'), rq(2, 'https://a.com/1', 'RULE-SET A'), rq(9, 'http://kill-active-requests.com/?rule=x', '')],
  })
  const body = JSON.parse(r.value.response.body)
  check('请求触发只杀命中的 rule', r.st.killed.join(',') === '1', JSON.stringify(r.st.killed))
  check('返回 JSON 计数', body.killed === 1 && body.matched === 1, r.value.response.body)
  check('请求触发不切出站', r.st.modes.length === 0)

  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?id=42', headers: { Accept: '*/*' } },
    requests: [rq(42, 'https://a.com/1', 'X')],
  })
  check('?id= 直杀且零次 GET', r.st.killed.join(',') === '42' && r.st.calls.length === 1, JSON.stringify(r.st.calls))

  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?rule=RULE-SET%20Telegram&dry=1', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://t.me/1', 'RULE-SET Telegram')],
  })
  check('预演不杀', r.st.killed.length === 0)

  r = await run({
    type: 'http-request',
    argument: 'TOKEN=secret',
    request: { url: 'http://kill-active-requests.com/?rule=x', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://a.com/1', 'x')],
  })
  check('TOKEN 不匹配返回 403', r.value.response.status === 403 && r.st.killed.length === 0, JSON.stringify(r.value))

  r = await run({
    type: 'http-request',
    argument: 'TOKEN=secret',
    request: { url: 'http://kill-active-requests.com/?rule=x&token=secret', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://a.com/1', 'x')],
  })
  check('TOKEN 匹配正常执行', r.value.response.status === 200 && r.st.killed.join(',') === '1')

  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?rule=%5B', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://a.com/1', 'x')],
  })
  check('非法正则不崩、明确报错', r.value.response.status === 200 && JSON.parse(r.value.response.body).errors.length === 1, r.value.response.body)

  r = await run({
    type: 'http-request',
    argument: 'TOKEN=a=b',
    request: { url: 'http://kill-active-requests.com/?rule=x&token=a%3Db', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://a.com/x', 'x')],
  })
  check('参数值里含 = 不被截断', r.value.response.status === 200 && r.st.killed.length === 1, JSON.stringify(r.value))

  /* ---------------- 定时 ---------------- */
  console.log('\n[定时]')
  r = await run({ type: 'cron', argument: 'CRON_RULE=' })
  check('cron 无规则：零 API 调用', r.st.calls.length === 0, JSON.stringify(r.st.calls))

  r = await run({ type: 'cron', argument: 'CRON_RULE=RULE-SET A', requests: [rq(1, 'https://a.com', 'RULE-SET A')] })
  check('cron 规则含空格可匹配', r.st.killed.join(',') === '1')

  r = await run({ type: 'cron', argument: 'CRON_RULE=NOPE', requests: [rq(1, 'https://a.com', 'A')] })
  check('cron 无命中不发通知', r.st.notes.length === 0 && r.st.killed.length === 0)

  /* ---------------- 网络变化 ---------------- */
  console.log('\n[网络变化]')
  r = await run({ type: 'event', network: { wifi: { ssid: 'A', bssid: 'aa' }, v4: { primaryAddress: '10.0.0.2', primaryInterface: 'en0' }, dns: ['1.1.1.1'] } })
  check('首次事件只记录指纹，不调用 API', r.st.calls.length === 0, JSON.stringify(r.st.calls))

  r = await run({
    type: 'event',
    store: { kar_net: JSON.stringify({ key: JSON.stringify({ wifi: 'B', bssid: 'bb', iface: 'en0', addr: '10.0.0.3', addr6: '', dns: '', radio: '' }), wifi: 'B', t: Date.now() - 60000 }) },
    network: { wifi: { ssid: 'A', bssid: 'aa' }, v4: { primaryAddress: '10.0.0.2', primaryInterface: 'en0' }, dns: ['1.1.1.1'] },
    requests: [rq(1, 'https://a.com', 'A')],
  })
  check('换 Wi-Fi 触发（原版不会）', r.st.killed.join(',') === '1', JSON.stringify(r.st.killed))

  r = await run({
    type: 'event',
    argument: 'EVENT_MODE=leave',
    store: { kar_net: JSON.stringify({ key: 'x', wifi: 'B', t: Date.now() - 60000 }) },
    network: { wifi: { ssid: 'A', bssid: 'aa' }, v4: { primaryAddress: '10.0.0.2' } },
    requests: [rq(1, 'https://a.com', 'A')],
  })
  check('leave 模式：Wi-Fi→Wi-Fi 不触发', r.st.killed.length === 0)

  /* ---------------- 硬重置 ---------------- */
  console.log('\n[彻底重置]')
  r = await run({
    type: 'http-request',
    argument: 'HARD=1&OUT_MODE=proxy&TIMEOUT=6',
    request: { url: 'http://kill-active-requests.com/', headers: { Accept: '*/*' } },
    surge: true,
    mode: 'proxy',
    requests: [rq(1, 'https://a.com', 'A')],
  })
  check('proxy 起始时全程不碰 direct', r.st.modes.indexOf('direct') < 0, JSON.stringify(r.st.modes))
  check('结束时回到 proxy（global-proxy）', r.st.mode === 'global-proxy', r.st.mode)
  check('硬重置后清掉自愈标记', !r.st.store.has('kar_mode'), JSON.stringify([...r.st.store.keys()]))

  r = await run({
    type: 'http-request',
    argument: 'HARD=1&FLUSH_DNS=1&TIMEOUT=6',
    request: { url: 'http://kill-active-requests.com/', headers: { Accept: '*/*' } },
    surge: true,
    mode: 'rule',
    requests: [rq(1, 'https://a.com', 'A')],
  })
  check('rule 起始时也不碰 direct', r.st.modes.indexOf('direct') < 0, JSON.stringify(r.st.modes))
  check('FLUSH_DNS 生效', r.st.dns === 1)
  check('结束后回到 rule', r.st.mode === 'rule')

  r = await run({
    type: 'cron',
    argument: 'CRON_RULE=RULE-SET A&HARD=1&CRON_NOTIFY=0',
    mode: 'proxy',
    requests: [rq(1, 'https://a.com', 'RULE-SET A')],
    failOutbound: (() => { let n = 0; return () => ++n === 2 })(),
  })
  check('中途失败仍还原出站', r.st.mode === 'proxy', r.st.mode)
  check('失败后不残留自愈标记', !r.st.store.has('kar_mode'), JSON.stringify([...r.st.store.keys()]))

  r = await run({
    type: 'event',
    argument: 'EVENT_NOTIFY=0',
    store: { kar_mode: JSON.stringify({ mode: 'rule', t: Date.now() - 120000 }) },
    network: { wifi: { ssid: 'A' }, v4: { primaryAddress: '10.0.0.2' } },
    mode: 'direct',
  })
  check('陈旧标记：事件入口自动恢复出站', r.st.mode === 'rule', r.st.mode)

  r = await run({
    type: 'http-request',
    argument: 'HARD=1&TIMEOUT=6',
    request: { url: 'http://kill-active-requests.com/', headers: { Accept: '*/*' } },
    store: { kar_lock: JSON.stringify(Date.now()) },
    surge: true,
    mode: 'rule',
  })
  check('锁存在时跳过硬重置', r.st.calls.length === 0 && r.st.mode === 'rule', JSON.stringify(r.st.calls))

  /* ---------------- 错误 ---------------- */
  console.log('\n[面板 reset 模式]')
  r = await run({ type: 'generic', panel: true, trigger: 'button', surge: true, mode: 'rule' })
  check('reset 模式零 API 调用', r.st.calls.length === 0, JSON.stringify(r.st.calls))
  check('reset 模式点击即重置', r.st.modes.join(',') === 'global-proxy,rule' && /已重置/.test(r.value.title), JSON.stringify(r.value))
  r = await run({ type: 'generic', panel: true, trigger: 'auto-interval', surge: true, mode: 'rule' })
  check('auto-interval 不重置', r.st.modes.length === 0 && /点击重置/.test(r.value.title), JSON.stringify(r.value))

  console.log('\n[按次覆盖 HARD]')
  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?hard=1', headers: { Accept: '*/*' } },
    surge: true,
    mode: 'proxy',
    requests: [rq(1, 'https://a.com', 'A')],
  })
  const j1 = JSON.parse(r.value.response.body)
  check('?hard=1 触发彻底重置', r.st.modes.length > 0 && r.st.mode === 'rule', JSON.stringify(r.st.modes))
  check('返回里标记 hard', j1.hard === true, r.value.response.body)

  r = await run({
    type: 'http-request',
    argument: 'HARD=1',
    request: { url: 'http://kill-active-requests.com/?rule=x&hard=0', headers: { Accept: '*/*' } },
    mode: 'proxy',
    requests: [rq(1, 'https://a.com', 'x')],
  })
  check('?hard=0 覆盖模块 HARD=1', r.st.modes.length === 0 && r.st.killed.join(',') === '1', JSON.stringify(r.st.calls))

  console.log('\n[JSC 兼容]')
  r = await run({
    type: 'http-request',
    noClearTimeout: true,
    argument: 'PANEL_MODE=stats',
    request: { url: 'http://kill-active-requests.com/?dry=1&json=1', headers: { Accept: '*/*' } },
    requests: [rq(1, 'https://a.com', 'A')],
  })
  check('没有 clearTimeout 也不崩（JSC）', r.value && r.value.response && r.value.response.status === 200, JSON.stringify(r.value))

  console.log('\n[本地 API 精确杀]')
  r = await run({
    type: 'http-request',
    argument: 'API_KEY=k',
    request: { url: 'http://kill-active-requests.com/?rule=ip:91.108.56&json=1', headers: { Accept: '*/*' } },
    requests: [
      rq(1, '', 'RULE-SET Telegram', { remoteAddress: '91.108.56.104' }),
      rq(2, '', 'RULE-SET Telegram', { remoteAddress: '149.154.175.56' }),
    ],
  })
  const jl = JSON.parse(r.value.response.body)
  check('只杀 91.108.56.*', r.st.killed.join(',') === '1', JSON.stringify(r.st.killed))
  check('本地 API 完成列表与 kill', r.st.localCalls.length === 2, JSON.stringify(r.st.localCalls))
  check('$httpAPI 零调用', r.st.calls.length === 0, JSON.stringify(r.st.calls))
  check('不切出站', r.st.modes.length === 0)
  check('返回 matched=1', jl.matched === 1 && jl.killed === 1, r.value.response.body)

  r = await run({
    type: 'http-request',
    argument: 'API_KEY=wrong',
    request: { url: 'http://kill-active-requests.com/?rule=ip:91.108.56&json=1', headers: { Accept: '*/*' } },
    requests: [rq(1, '', 'X', { remoteAddress: '91.108.56.104' })],
  })
  check('key 错误时回退 $httpAPI', r.st.killed.join(',') === '1' && r.st.calls.length > 0, JSON.stringify(r.st.calls))

  console.log('\n[通知摘要]')
  r = await run({
    type: 'cron',
    argument: 'CRON_RULE=Telegram&CRON_NOTIFY=1',
    requests: [rq(1, '', 'RULE-SET Telegram.lsr', { remoteAddress: '91.108.56.104' }), rq(2, '', 'RULE-SET Telegram.lsr', { remoteAddress: '149.154.175.56' })],
  })
  check('通知只写规则名', r.st.notes.length === 1 && r.st.notes[0].b.indexOf('Telegram') >= 0, JSON.stringify(r.st.notes))
  check('通知里不出现 IP', r.st.notes.length === 1 && r.st.notes[0].b.indexOf('91.108') < 0 && r.st.notes[0].b.indexOf('149.154') < 0, JSON.stringify(r.st.notes))

  console.log('\n[批量]')
  const many = []
  for (let i = 1; i <= 200; i++) many.push(rq(i, 'https://h' + i + '.com/', 'RULE-SET A'))
  r = await run({ type: 'cron', argument: 'CRON_RULE=RULE-SET A&CRON_NOTIFY=0', requests: many })
  check('200 条全部打断', r.st.killed.length === 200, String(r.st.killed.length))
  check('只取一次列表（其余都是 kill）', r.st.calls.filter(c => c.indexOf('/v1/requests/kill') > 0).length === 200, String(r.st.calls.length))

  r = await run({ type: 'cron', argument: 'CRON_RULE=RULE-SET A&CRON_NOTIFY=0&MAX_KILL=10', requests: many })
  check('MAX_KILL 生效', r.st.killed.length === 10, String(r.st.killed.length))

  console.log('\n[通配符]')
  r = await run({
    type: 'cron',
    argument: 'CRON_RULE=host:*.googlevideo.com&CRON_NOTIFY=0',
    requests: [rq(1, 'https://rr1---sn-abc.googlevideo.com/v', 'RULE-SET Google'), rq(2, 'https://notgooglevideo.com/', 'X')],
  })
  check('host 通配符只命中子域', r.st.killed.join(',') === '1', JSON.stringify(r.st.killed))

  console.log('\n[参数约定]')
  r = await run({ type: 'cron', argument: 'KEEP_RULE=none&CRON_RULE=RULE-SET A', requests: [rq(1, 'https://a.com', 'RULE-SET A')] })
  check('KEEP_RULE=none 视为未填', r.st.killed.join(',') === '1')

  r = await run({ type: 'http-request', argument: 'TOKEN=none', request: { url: 'http://kill-active-requests.com/?rule=x', headers: { Accept: '*/*' } }, requests: [rq(1, 'https://a.com', 'x')] })
  check('TOKEN=none 视为未启用', r.value.response.status === 200)

  console.log('\n[无 $surge]')
  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?hard=1&json=1', headers: { Accept: '*/*' } },
    mode: 'rule',
  })
  const jn = JSON.parse(r.value.response.body)
  check('无 $surge 时不挂起、不调 API', r.st.calls.length === 0 && jn.error === 'no-surge-api', r.value.response.body)

  console.log('\n[$surge 硬重置]')
  r = await run({
    type: 'http-request',
    request: { url: 'http://kill-active-requests.com/?hard=1&json=1', headers: { Accept: '*/*' } },
    surge: true,
    mode: 'rule',
  })
  const js = JSON.parse(r.value.response.body)
  check('$surge 路径零 API 调用', r.st.calls.length === 0, JSON.stringify(r.st.calls))
  check('$surge 切换并还原', r.st.modes.join(',') === 'global-proxy,rule' && r.st.mode === 'rule', JSON.stringify(r.st.modes))
  check('返回 restored', js.restored === true && js.mode === 'rule', r.value.response.body)

  console.log('\n[错误处理]')
  r = await run({ type: 'generic', panel: true, trigger: 'auto-interval', argument: 'PANEL_MODE=stats', failActive: true })
  check('API 报错时面板显示失败而不是 0', /❌/.test(r.value.title), JSON.stringify(r.value))
  check('面板只 $done 一次', r.done.length === 1, String(r.done.length))

  await sleep(20)
  console.log(`\n${pass} 通过 / ${fail} 失败`)
  if (fail) {
    console.log('\n失败项：\n' + failures.map(f => ' - ' + f).join('\n'))
    process.exit(1)
  }
})()
