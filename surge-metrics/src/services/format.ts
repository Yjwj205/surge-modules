export function formatBytes(bytes: number | null | undefined, digits = 1): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const text = unit === 0 ? String(Math.round(value)) : value.toFixed(value >= 100 ? 0 : digits)
  return `${text} ${units[unit]}`
}

export function formatDetailBytes(bytes: number | null | undefined, digits = 2): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)} ${units[unit]}`
  const digitsForUnit = unit === 1 ? Math.min(1, digits) : digits
  return `${value.toFixed(digitsForUnit)} ${units[unit]}`
}

export function formatMemory(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—"
  return formatBytes(bytes, bytes >= 100 * 1024 * 1024 ? 0 : 1)
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—"
  const total = Math.floor(seconds)
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`
  return `${minutes}m`
}

export function formatFetchedAt(iso: string | null | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"

  const now = new Date()
  const hour = String(date.getHours()).padStart(2, "0")
  const minute = String(date.getMinutes()).padStart(2, "0")
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) return `${hour}:${minute}`

  const month = date.getMonth() + 1
  const day = date.getDate()
  return `${month}/${day} ${hour}:${minute}`
}

export function formatFetchedAtWithSeconds(iso: string | null | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  const base = formatFetchedAt(iso)
  const second = String(date.getSeconds()).padStart(2, "0")
  return `${base}:${second}`
}

export function maskKey(key: string): string {
  const value = (key || "").trim()
  if (!value) return "未设置"
  if (value.length <= 6) return `${value.slice(0, 1)}…${value.slice(-1)}`
  return `${value.slice(0, 3)}…${value.slice(-3)}`
}

/** 1436 → "1.4K"，1486 → "1.5K"，1000 → "1K"；四舍五入到一位小数。 */
export function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return "—"
  const n = Math.round(value)
  if (n < 1000) return String(n)
  if (n < 999_950) {
    const tenths = Math.round(n / 100)
    const text = (tenths / 10).toFixed(1)
    return `${text.endsWith(".0") ? text.slice(0, -2) : text}K`
  }
  const tenths = Math.round(n / 100_000)
  const text = (tenths / 10).toFixed(1)
  return `${text.endsWith(".0") ? text.slice(0, -2) : text}M`
}

export function formatDate(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "—"
  const date = new Date(seconds * 1000)
  if (Number.isNaN(date.getTime())) return "—"
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 紧凑额度写法，保留完整精度：324.53G / 1T / 512G。 */
export function formatBytesCompact(bytes: number | null | undefined, digits = 2): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—"
  const units = ["B", "K", "M", "G", "T"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)}B`
  const text = value.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
  return `${text}${units[unit]}`
}

/** 精确字节数，带千分位：348,966,256,640 B */
export function formatBytesExact(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—"
  return `${String(Math.round(bytes)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} B`
}

/** 按 0.1K 向下取整：23007 → 23K，23096 → 23K，23100 → 23.1K。 */
export function formatCountFloor(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return "—"
  const n = Math.floor(value)
  if (n < 1000) return String(n)
  if (n < 1_000_000) {
    const tenths = Math.floor(n / 100)
    const text = (tenths / 10).toFixed(1)
    return `${text.endsWith(".0") ? text.slice(0, -2) : text}K`
  }
  const tenths = Math.floor(n / 100_000)
  const text = (tenths / 10).toFixed(1)
  return `${text.endsWith(".0") ? text.slice(0, -2) : text}M`
}

/** 相对时间：刚刚 / 12 分钟前 / 3 小时前 / 09-30 12:00。 */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return "—"
  const diff = Math.max(0, Date.now() - time)
  if (diff < 60_000) return "刚刚"
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return formatFetchedAt(iso)
}
