declare const Storage: {
  get<T = unknown>(key: string): T | null
  set<T = unknown>(key: string, value: T): boolean
  remove?(key: string): void
}

/**
 * 签到抓 CK 开关 —— Surge HTTP API 客户端
 *
 * 说明：Surge 的 HTTP API 只能启用/停用整个模块，不能改模块参数，
 * 所以这里用运行时开关覆盖模块参数：
 *   iKuuu      → ikuuu_capture_switch（覆盖 capture）
 *   NodeSeek   → ns_capture_switch   （覆盖 ENABLE_CAPTURE）
 * 两个抓取脚本都已支持读对应的键：on / off / 未设置=跟随模块参数。
 */

const HOST_KEY = "ikuuu.surge.host"
const PORT_KEY = "ikuuu.surge.port"
const APIKEY_KEY = "ikuuu.surge.apikey"
const CACHE_KEY = "capture.switch.cache.v2"

const DEFAULT_HOST = "127.0.0.1"
const DEFAULT_PORT = "6171"
// 不内置密钥：首次使用请在 App 页面填写 Surge 的 HTTP API Key
const DEFAULT_APIKEY = ""

export type CaptureKind = "ikuuu" | "nodeseek"
export type CaptureSource = "runtime" | "module" | "unknown"

export type CaptureItem = {
  kind: CaptureKind
  name: string
  ok: boolean
  enabled: boolean
  source: CaptureSource
  runtime: "on" | "off" | null
  moduleCapture: boolean | null
  hasCookie: boolean
  ckDays: number | null
  ckExpireAt: number | null
  error?: string
}

export type CaptureState = {
  ok: boolean
  fetchedAt: number
  ikuuu: CaptureItem
  nodeseek: CaptureItem
  error?: string
}

const KIND_META: Record<CaptureKind, { name: string; switchKey: string; marker: string; arg: string }> = {
  ikuuu: {
    name: "iKuuu",
    switchKey: "ikuuu_capture_switch",
    marker: "iKuuu-CookieCapture",
    arg: "capture",
  },
  nodeseek: {
    name: "NodeSeek",
    switchKey: "ns_capture_switch",
    marker: "NodeSeek-CookieCapture",
    arg: "ENABLE_CAPTURE",
  },
}

function getHost(): string {
  return Storage.get<string>(HOST_KEY) || DEFAULT_HOST
}

function getPort(): string {
  return Storage.get<string>(PORT_KEY) || DEFAULT_PORT
}

function getKey(): string {
  return Storage.get<string>(APIKEY_KEY) || DEFAULT_APIKEY
}

function baseURL(): string {
  return `http://${getHost()}:${getPort()}`
}

export function getConfig(): { host: string; port: string; apiKey: string } {
  return { host: getHost(), port: getPort(), apiKey: getKey() }
}

export function saveConfig(host: string, port: string, apiKey: string) {
  const h = host.trim()
  const p = port.trim()
  const k = apiKey.trim()
  if (h) Storage.set(HOST_KEY, h)
  if (p) Storage.set(PORT_KEY, p)
  if (k) Storage.set(APIKEY_KEY, k)
}

async function getJSON(path: string): Promise<any> {
  if (!getKey()) throw new Error("未填写 Surge API Key，请先在本脚本里填写")
  const res = await fetch(`${baseURL()}${path}`, {
    headers: { "x-key": getKey() },
    timeout: 6,
    allowInsecureRequest: true,
  })
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}`)
  }
  return await res.json()
}

/** 在 Surge 里执行一段脚本，返回 $done 的值 */
export async function evaluate<T = any>(scriptText: string): Promise<T> {
  if (!getKey()) throw new Error("未填写 Surge API Key，请先在本脚本里填写")
  const res = await fetch(`${baseURL()}/v1/scripting/evaluate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-key": getKey(),
    },
    body: JSON.stringify({
      script_text: scriptText,
      mock_type: "cron",
      timeout: 5,
    }),
    timeout: 7,
    allowInsecureRequest: true,
  })
  const data: any = await res.json()
  if (res.status < 200 || res.status >= 300 || data.error) {
    throw new Error(data && data.error ? String(data.error) : `HTTP ${res.status}`)
  }
  return data.result as T
}

const PROBE_SCRIPT = [
  "const r = (k) => String($persistentStore.read(k) || '');",
  "const ci = r('ikuuu_org_cookie');",
  "const mi = ci.match(/expire_in=(\\d{9,})/);",
  "const cn = r('NS_LOON_COOKIE');",
  "const en = Number(r('NS_LOON_COOKIE_EXPIRY') || 0);",
  "$done({",
  "  ikuuu: { runtime: r('ikuuu_capture_switch').toLowerCase(), hasCookie: ci.length > 0, expireIn: mi ? Number(mi[1]) : null, expireAt: null },",
  "  ns: { runtime: r('ns_capture_switch').toLowerCase(), hasCookie: cn.length > 0, expireIn: null, expireAt: en > 0 ? en : null }",
  "});",
].join("\n")

type ProbeOne = {
  runtime: string
  hasCookie: boolean
  expireIn: number | null
  expireAt: number | null
}

type ProbeResult = {
  ikuuu: ProbeOne
  ns: ProbeOne
}

function normalizeRuntime(raw: string | null | undefined): "on" | "off" | null {
  const v = String(raw || "").trim().toLowerCase()
  if (v === "on" || v === "true" || v === "1") return "on"
  if (v === "off" || v === "false" || v === "0") return "off"
  return null
}

function moduleValueFromProfile(profile: string, marker: string, argName: string): boolean | null {
  let line: string | null = null
  for (const l of String(profile || "").split("\n")) {
    if (l.indexOf(marker) >= 0) {
      line = l
      break
    }
  }
  if (!line) return null

  const m = line.match(/argument=([^,\n]+)/)
  if (!m) return null

  const query = m[1].replace(/^"/, "")
  for (const pair of query.split("&")) {
    const i = pair.indexOf("=")
    if (i <= 0) continue
    if (pair.slice(0, i) === argName) {
      const v = pair.slice(i + 1).trim().toLowerCase()
      return !(v === "false" || v === "0" || v === "off" || v === "no")
    }
  }
  return true
}

function buildItem(
  kind: CaptureKind,
  probe: ProbeOne | undefined,
  moduleCapture: boolean | null,
  now: number
): CaptureItem {
  const meta = KIND_META[kind]
  const p: ProbeOne = probe || { runtime: "", hasCookie: false, expireIn: null, expireAt: null }
  const runtime = normalizeRuntime(p.runtime)

  let ok = true
  let error: string | undefined
  if (runtime === null && moduleCapture === null) {
    ok = false
    error = "读取模块参数失败"
  }

  const enabled = runtime !== null ? runtime === "on" : moduleCapture === true
  const source: CaptureSource =
    runtime !== null ? "runtime" : moduleCapture === null ? "unknown" : "module"

  const expireAt =
    kind === "ikuuu"
      ? p.expireIn
        ? p.expireIn * 1000
        : null
      : p.expireAt || null
  const ckDays = expireAt ? Math.max(0, Math.round((expireAt - now) / 8640000) / 10) : null

  return {
    kind,
    name: meta.name,
    ok,
    enabled,
    source,
    runtime,
    moduleCapture,
    hasCookie: !!p.hasCookie,
    ckDays,
    ckExpireAt: expireAt,
    error,
  }
}

function emptyItem(kind: CaptureKind, error: string): CaptureItem {
  return {
    kind,
    name: KIND_META[kind].name,
    ok: false,
    enabled: false,
    source: "unknown",
    runtime: null,
    moduleCapture: null,
    hasCookie: false,
    ckDays: null,
    ckExpireAt: null,
    error,
  }
}

function emptyState(error: string): CaptureState {
  return {
    ok: false,
    fetchedAt: Date.now(),
    ikuuu: emptyItem("ikuuu", error),
    nodeseek: emptyItem("nodeseek", error),
    error,
  }
}

export async function loadState(): Promise<CaptureState> {
  const now = Date.now()
  try {
    const probe = await evaluate<ProbeResult>(PROBE_SCRIPT)

    const rtI = normalizeRuntime(probe && probe.ikuuu ? probe.ikuuu.runtime : null)
    const rtN = normalizeRuntime(probe && probe.ns ? probe.ns.runtime : null)

    let moduleI: boolean | null = null
    let moduleN: boolean | null = null
    if (rtI === null || rtN === null) {
      try {
        const prof = await getJSON("/v1/profiles/current?sensitive=0")
        const profile = String(prof.profile || "")
        if (rtI === null) {
          moduleI = moduleValueFromProfile(profile, KIND_META.ikuuu.marker, KIND_META.ikuuu.arg)
        }
        if (rtN === null) {
          moduleN = moduleValueFromProfile(profile, KIND_META.nodeseek.marker, KIND_META.nodeseek.arg)
        }
      } catch (e) {
        // 读取不到模块参数时保持 null；buildItem 会把对应项标记为不可用
      }
    }

    const state: CaptureState = {
      ok: true,
      fetchedAt: now,
      ikuuu: buildItem("ikuuu", probe ? probe.ikuuu : undefined, moduleI, now),
      nodeseek: buildItem("nodeseek", probe ? probe.ns : undefined, moduleN, now),
    }
    Storage.set(CACHE_KEY, state)
    return state
  } catch (e) {
    const cached = Storage.get<CaptureState>(CACHE_KEY)
    if (cached) {
      return { ...cached, ok: false, error: String(e) }
    }
    return emptyState(String(e))
  }
}

export async function setCapture(kind: CaptureKind, on: boolean): Promise<void> {
  const meta = KIND_META[kind]
  if (!meta) throw new Error("未知的签到类型：" + kind)
  const value = on ? "on" : "off"
  await evaluate(
    `$persistentStore.write("${value}", "${meta.switchKey}"); $done({ ok: true, value: "${value}" });`
  )
}

export async function clearOverride(kind: CaptureKind): Promise<void> {
  const meta = KIND_META[kind]
  if (!meta) throw new Error("未知的签到类型：" + kind)
  await evaluate(
    `$persistentStore.write(null, "${meta.switchKey}"); $done({ ok: true });`
  )
}
