import Foundation

/// Shared state between the CarPlay scene, the Expo module (JS) and the app delegate.
public final class IprCarPlayBridge {
  public static let shared = IprCarPlayBridge()

  /// Set by the app delegate: starts React Native without a phone window when CarPlay
  /// launches the app while it isn't running on the phone.
  public var startReact: (() -> Void)?

  weak var module: IprCarPlayModule?
  var jsReady = false
  var connected = false
  var pending: [[String: Any]] = []

  var podcasts: [[String: Any]] = []
  var liveTitle: String = "Live radio"
  var liveSubtitle: String = "24/7 electronic music"
  var onDataChanged: (() -> Void)?

  /// Sends a playback command to JS, or queues it until JS is ready.
  func send(_ command: [String: Any]) {
    DispatchQueue.main.async {
      if self.jsReady, let module = self.module {
        module.emit(command)
      } else {
        self.pending.append(command)
        self.startReact?()
      }
    }
  }

  func markReady() {
    jsReady = true
    let queued = pending
    pending = []
    queued.forEach { module?.emit($0) }
  }
}
