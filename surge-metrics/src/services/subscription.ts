import {
  getCachedSubscription,
  getSettings,
  setCachedSubscription,
  setSubscriptionAttempt,
} from "./settings"
import type { SubscriptionInfo, SubscriptionSummary } from "./types"

const USER_AGENT = "Surge/6.100.0 (iPhone; iOS 18.0)"

export type SubscriptionFetchResult =
  | { ok: true; info: SubscriptionInfo }
  | { ok: false; url: string; message: string }

export type SubscriptionRefreshResult = {
  infos: SubscriptionInfo[]
  errors: Array<{ url: string; message: string }>
}

function debug(event: string, data: Record<string, unknown> = {}): void {
  try { console.log(`[Surge Metrics] ${event} ${JSON.stringify(data)}`) } catch { /* ignore */ }
}

export function maskSubscriptionUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.hostname || "订阅链接"
  } catch {
    return "订阅链接"
  }
}

/**
 * Parse the `subscription-userinfo` header:
 * upload=123; download=456; total=789; expire=1700000000
 */
export function parseSubscriptionUserInfo(raw: string | null | undefined, url = ""): SubscriptionInfo | null {
  if (!raw) return null
  const fields: Record<string, number> = {}
  for (const chunk of String(raw).split(";")) {
    const index = chunk.indexOf("=")
    if (index < 0) continue
    const key = chunk.slice(0, index).trim().toLowerCase()
    const value = Number(chunk.slice(index + 1).trim())
    if (!key || !Number.isFinite(value)) continue
    fields[key] = value
  }
  if (fields.upload == null && fields.download == null && fields.total == null) return null

  const uploadBytes = Math.max(0, fields.upload || 0)
  const downloadBytes = Math.max(0, fields.download || 0)
  const usedBytes = uploadBytes + downloadBytes
  const totalBytes = fields.total && fields.total > 0 ? fields.total : null
  return {
    url,
    uploadBytes,
    downloadBytes,
    usedBytes,
    totalBytes,
    remainingBytes: totalBytes == null ? null : Math.max(0, totalBytes - usedBytes),
    expireAt: fields.expire && fields.expire > 0 ? fields.expire : null,
    fetchedAt: new Date().toISOString(),
  }
}

function isInfo(value: unknown): value is SubscriptionInfo {
  return Boolean(value) && typeof value === "object" && typeof (value as SubscriptionInfo).usedBytes === "number"
}

export function getCachedSubscriptionInfos(): SubscriptionInfo[] {
  const value = getCachedSubscription<unknown>()
  if (Array.isArray(value)) return value.filter(isInfo)
  // Backward compatibility with the single-subscription cache.
  if (isInfo(value)) return [value]
  return []
}

function saveCachedSubscriptionInfos(infos: SubscriptionInfo[]): void {
  setCachedSubscription(infos)
}

export function subscriptionAgeMs(info: SubscriptionInfo | null | undefined): number | null {
  if (!info?.fetchedAt) return null
  const time = Date.parse(info.fetchedAt)
  return Number.isFinite(time) ? Date.now() - time : null
}

/** Sum every subscription: used always, remaining only when totals are known. */
export function summarizeSubscriptions(infos: SubscriptionInfo[]): SubscriptionSummary | null {
  if (!infos.length) return null
  const usedBytes = infos.reduce((sum, info) => sum + Math.max(0, info.usedBytes || 0), 0)
  const known = infos.filter(info => info.totalBytes != null)
  const totalBytes = known.length ? known.reduce((sum, info) => sum + (info.totalBytes || 0), 0) : null
  const remainingBytes = known.length
    ? known.reduce((sum, info) => sum + Math.max(0, info.remainingBytes ?? 0), 0)
    : null
  return {
    count: infos.length,
    usedBytes,
    totalBytes,
    remainingBytes,
    expiration: infos.reduce<number | null>((earliest, info) => {
      if (!info.expireAt) return earliest
      return earliest == null || info.expireAt < earliest ? info.expireAt : earliest
    }, null),
    partial: known.length > 0 && known.length < infos.length,
    fetchedAt: infos.reduce((latest, info) => (info.fetchedAt > latest ? info.fetchedAt : latest), ""),
  }
}

async function requestOnce(url: string, method: "HEAD" | "GET", extraHeaders: Record<string, string> = {}) {
  return fetch(url, {
    method,
    headers: {
      Accept: "*/*",
      "User-Agent": USER_AGENT,
      "Cache-Control": "no-cache",
      ...extraHeaders,
    },
    timeout: 25,
    allowInsecureRequest: true,
    debugLabel: "SurgeSubscription",
  })
}

async function fetchOne(url: string): Promise<SubscriptionFetchResult> {
  let header: string | null = null
  let lastError = "订阅响应没有 subscription-userinfo 头"

  // HEAD first; then a one-byte Range GET (headers without the whole profile);
  // finally a plain GET for servers that ignore Range.
  const attempts: Array<{ method: "HEAD" | "GET"; headers?: Record<string, string> }> = [
    { method: "HEAD" },
    { method: "GET", headers: { Range: "bytes=0-0" } },
    { method: "GET" },
  ]

  for (const attempt of attempts) {
    try {
      const response = await requestOnce(url, attempt.method, attempt.headers)
      header = response.headers.get("subscription-userinfo")
      debug("subscription.response", { method: attempt.method, range: Boolean(attempt.headers), status: response.status, hasHeader: Boolean(header) })
      if (header) break
      lastError = response.ok ? "订阅响应没有 subscription-userinfo 头" : `订阅请求失败 HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      debug("subscription.error", { method: attempt.method, message: lastError })
    }
  }

  if (!header) return { ok: false, url, message: lastError }
  const info = parseSubscriptionUserInfo(header, url)
  if (!info) return { ok: false, url, message: "无法解析 subscription-userinfo" }
  return { ok: true, info }
}

/**
 * Refresh every configured subscription. Cached entries newer than 3 hours are
 * reused unless `force` is set.
 */
export async function refreshSubscriptions(force = false): Promise<SubscriptionRefreshResult> {
  // A forced refresh is user-initiated: record a marker first so a run that is
  // killed mid-way (intent timeout) is still visible in the app.
  if (force) {
    setSubscriptionAttempt({ at: new Date().toISOString(), ok: false, count: 0, error: "刷新中（未完成）" })
  }
  const settings = getSettings()
  const urls = settings.subscriptionUrls
  const ttlMs = Math.max(15, settings.subscriptionTtlMinutes || 180) * 60 * 1000
  const cached = getCachedSubscriptionInfos()
  const infos: SubscriptionInfo[] = []
  const errors: Array<{ url: string; message: string }> = []

  await Promise.all(urls.map(async url => {
    const existing = cached.find(info => info.url === url)
    const age = subscriptionAgeMs(existing)
    if (!force && existing && age != null && age < ttlMs) {
      infos.push(existing)
      return
    }
    const result = await fetchOne(url)
    if (result.ok) {
      infos.push(result.info)
    } else {
      errors.push({ url: result.url, message: result.message })
      if (existing) infos.push(existing)
    }
  }))

  // Keep the order the user configured.
  const ordered = urls.map(url => infos.find(info => info.url === url)).filter((info): info is SubscriptionInfo => Boolean(info))
  if (ordered.length) saveCachedSubscriptionInfos(ordered)
  const readBack = getCachedSubscriptionInfos()
  setSubscriptionAttempt({
    at: new Date().toISOString(),
    ok: errors.length === 0 && ordered.length > 0,
    count: ordered.length,
    error: errors.length ? errors[0].message : undefined,
    cachedAt: readBack.reduce((latest, info) => (info.fetchedAt > latest ? info.fetchedAt : latest), ""),
  })
  debug("subscription.refresh", { urls: urls.length, ok: ordered.length, errors: errors.length })
  return { infos: ordered, errors }
}

/** Used by the widget: refresh stale entries only, never throw. */
export async function refreshSubscriptionsIfStale(): Promise<SubscriptionInfo[] | null> {
  if (!getSettings().subscriptionUrls.length) return null
  try {
    const result = await refreshSubscriptions(false)
    return result.infos
  } catch {
    return getCachedSubscriptionInfos()
  }
}
