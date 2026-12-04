
/** Surge outbound mode. `proxy` is what the Surge UI calls 全局模式. */
export type SurgeMode = "direct" | "proxy" | "rule"

/** Cached outbound state, refreshed with every widget load. */
export type ControlSnapshot = {
  mode: SurgeMode | null
  globalPolicy: string | null
  updatedAt: string
}

export type PolicyGroupInfo = {
  name: string
  /** select / url-test / fallback / load-balance / smart / subnet / external */
  type: string
  options: string[]
  selected: string | null
}

export type PolicyCatalog = {
  proxies: string[]
  groups: string[]
  policyGroups: PolicyGroupInfo[]
  fetchedAt: string
}

export type ControlSettings = {
  /** show the tappable mode chip on the widget */
  showControls: boolean
  /** policies the widget cycles through when the mode chip is in global mode */
  quickPolicies: string[]
}

export type ApiErrorCode =
  | "missing_config"
  | "http_error"
  | "network_error"
  | "invalid_response"
  | "unknown"

export type ApiError = {
  code: ApiErrorCode
  message: string
  detail?: string
  status?: number
}

export type ApiResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ApiError }

export type SubscriptionSummary = {
  count: number
  usedBytes: number
  /** null when no subscription reports a total */
  totalBytes: number | null
  /** null when no subscription reports a total */
  remainingBytes: number | null
  /** earliest expiry across subscriptions, unix seconds */
  expiration: number | null
  /** true when only some subscriptions report a total */
  partial: boolean
  fetchedAt: string
}

export type SubscriptionInfo = {
  url: string
  uploadBytes: number
  downloadBytes: number
  usedBytes: number
  /** null when the airport reports total=0 (unlimited / unknown) */
  totalBytes: number | null
  remainingBytes: number | null
  /** unix seconds, null when unknown */
  expireAt: number | null
  fetchedAt: string
}
