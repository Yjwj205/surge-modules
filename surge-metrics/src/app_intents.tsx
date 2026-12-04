import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { fetchMetrics } from "./services/metrics"
import { getSettings } from "./services/settings"
import { refreshSubscriptions } from "./services/subscription"
import { getControlSettings } from "./services/settings"
import { cycleGlobalPolicy, cycleOutboundMode, fetchControl } from "./services/surge-api"

function reloadWidgets() {
  try { Widget.reloadUserWidgets() } catch { /* ignore */ }
  try { Widget.reloadAll() } catch { /* ignore */ }
}

export const RefreshSurgeMetricsIntent = AppIntentManager.register({
  name: "RefreshSurgeMetricsIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    try {
      // Pull the native counters immediately and update the local snapshot cache.
      await fetchMetrics()
      // Keep the mode / global-policy pills in sync as well.
      if (getControlSettings().showControls) await fetchControl()
      // A top-right refresh also refreshes the airport subscriptions.
      if (getSettings().subscriptionUrls.length) await refreshSubscriptions(true)
    } catch {
      // Still request a timeline reload so the widget can surface cache/error state.
    }
    reloadWidgets()
  },
})

/** Tap the small pill under the subscription blocks: re-download all subscriptions. */
export const RefreshSubscriptionsIntent = AppIntentManager.register({
  name: "RefreshSubscriptionsIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    try {
      await refreshSubscriptions(true)
    } catch {
      /* ignore */
    }
    reloadWidgets()
  },
})

/** Tap the mode pill: rule → global → direct → rule. */
export const CycleSurgeModeIntent = AppIntentManager.register({
  name: "CycleSurgeModeIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    try {
      await cycleOutboundMode()
    } catch {
      /* ignore, the widget still reloads to show the cached state */
    }
    reloadWidgets()
  },
})

/** Tap the global-policy pill: next quick policy (node or policy group). */
export const CycleGlobalPolicyIntent = AppIntentManager.register({
  name: "CycleGlobalPolicyIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => {
    try {
      await cycleGlobalPolicy()
    } catch {
      /* ignore */
    }
    reloadWidgets()
  },
})
