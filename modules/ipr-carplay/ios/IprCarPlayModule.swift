import ExpoModulesCore

public class IprCarPlayModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IprCarPlay")

    Events("onCommand")

    OnCreate {
      IprCarPlayBridge.shared.module = self
    }

    OnDestroy {
      IprCarPlayBridge.shared.jsReady = false
    }

    Function("ready") {
      DispatchQueue.main.async {
        IprCarPlayBridge.shared.module = self
        IprCarPlayBridge.shared.markReady()
      }
    }

    Function("isConnected") { () -> Bool in
      return IprCarPlayBridge.shared.connected
    }

    Function("setPodcasts") { (items: [[String: Any]]) in
      DispatchQueue.main.async {
        IprCarPlayBridge.shared.podcasts = items
        IprCarPlayBridge.shared.onDataChanged?()
      }
    }

    Function("setLiveInfo") { (title: String, subtitle: String) in
      DispatchQueue.main.async {
        let bridge = IprCarPlayBridge.shared
        if bridge.liveTitle == title && bridge.liveSubtitle == subtitle { return }
        bridge.liveTitle = title
        bridge.liveSubtitle = subtitle
        bridge.onDataChanged?()
      }
    }
  }

  func emit(_ command: [String: Any]) {
    var body: [String: Any?] = [:]
    command.forEach { body[$0.key] = $0.value }
    sendEvent("onCommand", body)
  }
}
