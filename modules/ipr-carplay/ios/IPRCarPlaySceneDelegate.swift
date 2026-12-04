import CarPlay
import UIKit

/// CarPlay scene: a list with the live stream and podcast episodes. Selecting an item asks JS
/// (expo-audio) to play it and shows the system Now Playing screen.
@objc(IPRCarPlaySceneDelegate)
public class IPRCarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private var interfaceController: CPInterfaceController?
  private var listTemplate: CPListTemplate?
  private var imageCache: [String: UIImage] = [:]

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    self.interfaceController = interfaceController
    let bridge = IprCarPlayBridge.shared
    bridge.connected = true
    bridge.onDataChanged = { [weak self] in self?.refresh() }
    // Make sure JS is running so podcasts load and playback commands can be handled.
    bridge.startReact?()

    let template = CPListTemplate(title: "In Progress Radio", sections: makeSections())
    listTemplate = template
    interfaceController.setRootTemplate(template, animated: false, completion: nil)

    // Radio station: start the live stream right away (JS ignores this if something is already
    // playing) and open the player. The list stays reachable with the back button.
    bridge.send(["type": "live", "auto": true])
    showNowPlaying()
  }

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnectInterfaceController interfaceController: CPInterfaceController
  ) {
    self.interfaceController = nil
    listTemplate = nil
    IprCarPlayBridge.shared.connected = false
    IprCarPlayBridge.shared.onDataChanged = nil
  }

  private func refresh() {
    listTemplate?.updateSections(makeSections())
  }

  private func makeSections() -> [CPListSection] {
    let bridge = IprCarPlayBridge.shared

    let live = CPListItem(
      text: bridge.liveTitle,
      detailText: bridge.liveSubtitle,
      image: UIImage(systemName: "dot.radiowaves.left.and.right")
    )
    live.handler = { [weak self] _, completion in
      IprCarPlayBridge.shared.send(["type": "live"])
      self?.showNowPlaying()
      completion()
    }
    var sections = [CPListSection(items: [live], header: "Live", sectionIndexTitle: nil)]

    let limit = max(0, min(25, CPListTemplate.maximumItemCount - 1))
    let items: [CPListItem] = bridge.podcasts.prefix(limit).compactMap { podcast in
      guard let url = podcast["url"] as? String, let title = podcast["title"] as? String else { return nil }
      let item = CPListItem(
        text: title,
        detailText: podcast["detail"] as? String,
        image: UIImage(systemName: "mic")
      )
      if let imageUrl = podcast["image"] as? String, !imageUrl.isEmpty {
        loadImage(imageUrl) { image in item.setImage(image) }
      }
      item.handler = { [weak self] _, completion in
        IprCarPlayBridge.shared.send(["type": "podcast", "url": url, "title": title])
        self?.showNowPlaying()
        completion()
      }
      return item
    }
    if !items.isEmpty {
      sections.append(CPListSection(items: items, header: "Podcasts", sectionIndexTitle: nil))
    }
    return sections
  }

  private func showNowPlaying() {
    guard let interfaceController = interfaceController else { return }
    let nowPlaying = CPNowPlayingTemplate.shared
    if interfaceController.topTemplate === nowPlaying { return }
    interfaceController.pushTemplate(nowPlaying, animated: true, completion: nil)
  }

  private func loadImage(_ urlString: String, _ done: @escaping (UIImage) -> Void) {
    if let cached = imageCache[urlString] {
      done(cached)
      return
    }
    guard let url = URL(string: urlString) else { return }
    URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let data = data, let image = UIImage(data: data) else { return }
      DispatchQueue.main.async {
        self?.imageCache[urlString] = image
        done(image)
      }
    }.resume()
  }
}
