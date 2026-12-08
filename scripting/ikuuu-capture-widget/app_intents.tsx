import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { setCapture, clearOverride } from "./surge"
import type { CaptureKind } from "./surge"

function reloadWidgets() {
  try { Widget.reloadUserWidgets() } catch (e) {}
  try { Widget.reloadAll() } catch (e) {}
}

function parseAction(action: string): { kind: CaptureKind; next: string } {
  const s = String(action || "")
  const i = s.indexOf(":")
  if (i <= 0) return { kind: "ikuuu", next: "on" }
  return { kind: s.slice(0, i) as CaptureKind, next: s.slice(i + 1) }
}

/**
 * 小组件里点某个开关时执行。
 * 参数 action: "ikuuu:on" / "ikuuu:off" / "nodeseek:on" / "nodeseek:off"
 */
export const SetCaptureIntent = AppIntentManager.register({
  name: "CheckinSetCaptureIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async (action: string) => {
    const { kind, next } = parseAction(action)
    try {
      await setCapture(kind, next === "on")
    } catch (e) {
      console.log("[抓CK] 切换失败：" + e)
    }
    reloadWidgets()
  },
})

/** 手动刷新小组件 */
export const RefreshCaptureIntent = AppIntentManager.register({
  name: "CheckinRefreshIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    reloadWidgets()
  },
})

/** 清除某项的运行时覆盖，恢复跟随模块参数 */
export const FollowModuleIntent = AppIntentManager.register({
  name: "CheckinFollowModuleIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async (kind: string) => {
    try {
      await clearOverride(kind as CaptureKind)
    } catch (e) {
      console.log("[抓CK] 清除运行时开关失败：" + e)
    }
    reloadWidgets()
  },
})
