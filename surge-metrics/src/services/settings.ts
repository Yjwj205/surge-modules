import type {
  ConnectionConfig,
  ControlSettings,
  ControlSnapshot,
  PolicyCatalog,
  WidgetSettings,
} from "./types"

const SETTINGS_KEY = "surge_metrics_settings_v1"
const CONNECTION_KEY = "surge_metrics_connection_v1"
const SNAPSHOT_KEY = "surge_metrics_last_snapshot_v1"
const CONTROL_KEY = "surge_metrics_control_snapshot_v1"
const CONTROL_SETTINGS_KEY = "surge_metrics_control_settings_v1"
const CATALOG_KEY = "surge_metrics_policy_catalog_v1"
const API_CALLS_KEY = "surge_metrics_api_calls_v1"
const SUBSCRIPTION_KEY = "surge_metrics_subscription_v1"
const SUBSCRIPTION_ATTEMPT_KEY = "surge_metrics_subscription_attempt_v1"

declare const Storage: {
  get<T = unknown>(key: string): T | null
  set<T = unknown>(key: string, value: T): boolean
  remove?(key: string): void
}

const DEFAULT_SETTINGS: WidgetSettings = {
  reloadMinutes: 5,
  subscriptionUrls: [],
  subscriptionNames: {},
  subscriptionTtlMinutes: 180,
  backgroundStyle: "system",
  requestStat: "total",
  requestOffset: 0,
}

const DEFAULT_CONNECTION: ConnectionConfig = {
  host: "127.0.0.1",
  port: 6171,
  apiKey: "",
  useTls: false,
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

export function getSettings(): WidgetSettings {
  try {
    const value = Storage.get<Partial<WidgetSettings>>(SETTINGS_KEY)
    if (!isObject(value)) return { ...DEFAULT_SETTINGS }
    return {
      reloadMinutes:
        typeof value.reloadMinutes === "number" && value.reloadMinutes >= 5
          ? Math.min(Math.floor(value.reloadMinutes), 360)
          : DEFAULT_SETTINGS.reloadMinutes,
      subscriptionUrls: normalizeSubscriptionUrls(
        Array.isArray(value.subscriptionUrls)
          ? value.subscriptionUrls
          : typeof value.subscriptionUrl === "string" && value.subscriptionUrl.trim()
            ? [value.subscriptionUrl]
            : [],
      ),
      subscriptionNames: normalizeSubscriptionNames(value.subscriptionNames),
      subscriptionTtlMinutes:
        typeof value.subscriptionTtlMinutes === "number" && value.subscriptionTtlMinutes >= 15
          ? Math.min(Math.floor(value.subscriptionTtlMinutes), 1440)
          : DEFAULT_SETTINGS.subscriptionTtlMinutes,
      backgroundStyle: value.backgroundStyle === "clear" ? "clear" : "system",
      requestStat: value.requestStat === "active" ? "active" : "total",
      requestOffset:
        typeof value.requestOffset === "number" && Number.isFinite(value.requestOffset) && value.requestOffset > 0
          ? Math.min(Math.floor(value.requestOffset), 1_000_000_000)
          : 0,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function setSettings(patch: Partial<WidgetSettings>): WidgetSettings {
  const current = getSettings()
  const next: WidgetSettings = {
    reloadMinutes:
      typeof patch.reloadMinutes === "number" && patch.reloadMinutes >= 5
        ? Math.min(Math.floor(patch.reloadMinutes), 360)
        : current.reloadMinutes,
    subscriptionUrls: patch.subscriptionUrls
      ? normalizeSubscriptionUrls(patch.subscriptionUrls)
      : current.subscriptionUrls,
    subscriptionNames: patch.subscriptionNames
      ? normalizeSubscriptionNames(patch.subscriptionNames)
      : current.subscriptionNames,
    subscriptionTtlMinutes:
      typeof patch.subscriptionTtlMinutes === "number" && patch.subscriptionTtlMinutes >= 15
        ? Math.min(Math.floor(patch.subscriptionTtlMinutes), 1440)
        : current.subscriptionTtlMinutes,
    backgroundStyle: patch.backgroundStyle === "clear" || patch.backgroundStyle === "system"
      ? patch.backgroundStyle
      : current.backgroundStyle,
    requestStat:
      patch.requestStat === "active" || patch.requestStat === "total"
        ? patch.requestStat
        : current.requestStat,
    requestOffset:
      typeof patch.requestOffset === "number" && Number.isFinite(patch.requestOffset) && patch.requestOffset > 0
        ? Math.min(Math.floor(patch.requestOffset), 1_000_000_000)
        : patch.requestOffset === 0
          ? 0
          : current.requestOffset,
  }
  try {
    Storage.set(SETTINGS_KEY, next)
  } catch {
    /* ignore */
  }
  return next
}

export function getConnection(): ConnectionConfig {
  try {
    const value = Storage.get<Partial<ConnectionConfig>>(CONNECTION_KEY)
    if (!isObject(value)) return { ...DEFAULT_CONNECTION }
    const port = typeof value.port === "number" ? value.port : Number(value.port)
    return {
      host: typeof value.host === "string" && value.host.trim() ? value.host.trim() : DEFAULT_CONNECTION.host,
      port: Number.isFinite(port) && port > 0 && port < 65536 ? Math.floor(port) : DEFAULT_CONNECTION.port,
      apiKey: typeof value.apiKey === "string" ? value.apiKey : "",
      useTls: value.useTls === true,
    }
  } catch {
    return { ...DEFAULT_CONNECTION }
  }
}

export function setConnection(patch: Partial<ConnectionConfig>): ConnectionConfig {
  const current = getConnection()
  const portRaw = patch.port != null ? Number(patch.port) : current.port
  const next: ConnectionConfig = {
    host: typeof patch.host === "string" && patch.host.trim() ? patch.host.trim() : current.host,
    port: Number.isFinite(portRaw) && portRaw > 0 && portRaw < 65536 ? Math.floor(portRaw) : current.port,
    apiKey: typeof patch.apiKey === "string" ? patch.apiKey : current.apiKey,
    useTls: typeof patch.useTls === "boolean" ? patch.useTls : current.useTls,
  }
  try {
    Storage.set(CONNECTION_KEY, next)
  } catch {
    /* ignore */
  }
  return next
}

export function metricsUrl(connection = getConnection()): string {
  const scheme = connection.useTls ? "https" : "http"
  const host = connection.host.trim() || "127.0.0.1"
  const port = connection.port || 6171
  const key = encodeURIComponent(connection.apiKey || "")
  return `${scheme}://${host}:${port}/v1/metrics?x-key=${key}`
}

export function baseUrl(connection = getConnection()): string {
  const scheme = connection.useTls ? "https" : "http"
  const host = connection.host.trim() || "127.0.0.1"
  const port = connection.port || 6171
  return `${scheme}://${host}:${port}`
}

export function getCachedSnapshot<T = unknown>(): T | null {
  try {
    return Storage.get<T>(SNAPSHOT_KEY)
  } catch {
    return null
  }
}

export function setCachedSnapshot(value: unknown): void {
  try {
    Storage.set(SNAPSHOT_KEY, value)
  } catch {
    /* ignore */
  }
}

export function clearCache(): void {
  try {
    Storage.remove?.(SNAPSHOT_KEY)
  } catch {
    /* ignore */
  }
}

const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  showControls: true,
  quickPolicies: [],
}

export function getCachedControl(): ControlSnapshot | null {
  try {
    const value = Storage.get<ControlSnapshot>(CONTROL_KEY)
    if (!isObject(value)) return null
    const mode = value.mode === "direct" || value.mode === "proxy" || value.mode === "rule" ? value.mode : null
    return {
      mode,
      globalPolicy: typeof value.globalPolicy === "string" && value.globalPolicy.trim() ? value.globalPolicy.trim() : null,
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

export function setCachedControl(value: ControlSnapshot): void {
  try {
    Storage.set(CONTROL_KEY, value)
  } catch {
    /* ignore */
  }
}

export function getControlSettings(): ControlSettings {
  try {
    const value = Storage.get<Partial<ControlSettings>>(CONTROL_SETTINGS_KEY)
    if (!isObject(value)) return { ...DEFAULT_CONTROL_SETTINGS, quickPolicies: [] }
    const quick = Array.isArray(value.quickPolicies)
      ? dedupeStrings(value.quickPolicies.filter((item): item is string => typeof item === "string"), MAX_QUICK_POLICIES)
      : []
    return {
      showControls: value.showControls !== false,
      quickPolicies: quick,
    }
  } catch {
    return { ...DEFAULT_CONTROL_SETTINGS, quickPolicies: [] }
  }
}

export function setControlSettings(patch: Partial<ControlSettings>): ControlSettings {
  const current = getControlSettings()
  const quick = patch.quickPolicies
    ? dedupeStrings(patch.quickPolicies.filter((item): item is string => typeof item === "string"), MAX_QUICK_POLICIES)
    : current.quickPolicies
  const next: ControlSettings = {
    showControls: typeof patch.showControls === "boolean" ? patch.showControls : current.showControls,
    quickPolicies: quick,
  }
  try {
    Storage.set(CONTROL_SETTINGS_KEY, next)
  } catch {
    /* ignore */
  }
  return next
}

export const MAX_SUBSCRIPTIONS = 8

function normalizeSubscriptionNames(value: unknown): Record<string, string> {
  if (!isObject(value)) return {}
  const out: Record<string, string> = {}
  for (const [url, name] of Object.entries(value)) {
    if (typeof name !== "string") continue
    const trimmed = name.trim()
    if (!url.trim() || !trimmed) continue
    out[url.trim()] = trimmed.slice(0, 24)
  }
  return out
}

function normalizeSubscriptionUrls(value: unknown[]): string[] {
  return dedupeStrings(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0), MAX_SUBSCRIPTIONS)
}

export const MAX_QUICK_POLICIES = 6

export function dedupeStrings(input: string[], limit = 0): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of input) {
    const value = String(item || "").trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
    if (limit > 0 && out.length >= limit) break
  }
  return out
}

export function getCachedCatalog(): PolicyCatalog | null {
  try {
    const value = Storage.get<PolicyCatalog>(CATALOG_KEY)
    if (!isObject(value) || !Array.isArray(value.policyGroups)) return null
    return {
      proxies: Array.isArray(value.proxies) ? value.proxies.filter((item): item is string => typeof item === "string") : [],
      groups: Array.isArray(value.groups) ? value.groups.filter((item): item is string => typeof item === "string") : [],
      policyGroups: value.policyGroups,
      fetchedAt: typeof value.fetchedAt === "string" ? value.fetchedAt : "",
    }
  } catch {
    return null
  }
}

export function setCachedCatalog(value: PolicyCatalog): void {
  try {
    Storage.set(CATALOG_KEY, value)
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Request id tracking                                                */
/* ------------------------------------------------------------------ */

export type RequestIdState = {
  /** Highest request id observed so far, used to detect an id reset */
  lastRawId: number | null
}

export function getRequestIdState(): RequestIdState {
  try {
    const value = Storage.get<RequestIdState>(API_CALLS_KEY)
    if (!isObject(value)) return { lastRawId: null }
    return {
      lastRawId: typeof value.lastRawId === "number" && value.lastRawId > 0 ? Math.floor(value.lastRawId) : null,
    }
  } catch {
    return { lastRawId: null }
  }
}

export function setRequestIdState(state: RequestIdState): void {
  try {
    Storage.set(API_CALLS_KEY, state)
  } catch {
    /* ignore */
  }
}

/**
 * Track the request id seen in /v1/requests/recent. When the ids restart
 * (engine restart) the calibration offset describes the old run and is dropped.
 */
export function noteRequestId(raw: number | null): RequestIdState {
  const state = getRequestIdState()
  if (raw == null) return state
  if (state.lastRawId != null && raw < state.lastRawId * 0.8) {
    const reset: RequestIdState = { lastRawId: raw }
    setRequestIdState(reset)
    setSettings({ requestOffset: 0 })
    return reset
  }
  const next: RequestIdState = {
    lastRawId: state.lastRawId == null ? raw : Math.max(state.lastRawId, raw),
  }
  setRequestIdState(next)
  return next
}

/* ------------------------------------------------------------------ */
/* Subscription cache                                                 */
/* ------------------------------------------------------------------ */

export function getCachedSubscription<T = unknown>(): T | null {
  try {
    return Storage.get<T>(SUBSCRIPTION_KEY)
  } catch {
    return null
  }
}

export function setCachedSubscription(value: unknown): void {
  try {
    Storage.set(SUBSCRIPTION_KEY, value)
  } catch {
    /* ignore */
  }
}

export function clearSubscriptionCache(): void {
  try {
    Storage.remove?.(SUBSCRIPTION_KEY)
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Subscription refresh attempt (diagnostics)                         */
/* ------------------------------------------------------------------ */

export type SubscriptionAttempt = {
  at: string
  ok: boolean
  count: number
  error?: string
  /** fetchedAt read back from the cache right after saving */
  cachedAt?: string
}

export function getSubscriptionAttempt(): SubscriptionAttempt | null {
  try {
    const value = Storage.get<SubscriptionAttempt>(SUBSCRIPTION_ATTEMPT_KEY)
    if (!isObject(value) || typeof value.at !== "string") return null
    return {
      at: value.at,
      ok: value.ok === true,
      count: typeof value.count === "number" ? value.count : 0,
      error: typeof value.error === "string" ? value.error : undefined,
      cachedAt: typeof value.cachedAt === "string" ? value.cachedAt : undefined,
    }
  } catch {
    return null
  }
}

export function setSubscriptionAttempt(value: SubscriptionAttempt): void {
  try {
    Storage.set(SUBSCRIPTION_ATTEMPT_KEY, value)
  } catch {
    /* ignore */
  }
}
