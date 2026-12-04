// Adds CarPlay (audio) support: entitlement, CarPlay scene in Info.plist, and the hooks that let
// CarPlay start React Native when the app isn't open on the phone.
const fs = require('fs');
const path = require('path');
const { withEntitlementsPlist, withInfoPlist, withDangerousMod } = require('expo/config-plugins');

const CARPLAY_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication';

function withCarPlayEntitlement(config) {
  return withEntitlementsPlist(config, (cfg) => {
    cfg.modResults['com.apple.developer.carplay-audio'] = true;
    return cfg;
  });
}

function withCarPlayScene(config) {
  return withInfoPlist(config, (cfg) => {
    const plist = cfg.modResults;
    const manifest = plist.UIApplicationSceneManifest || {};
    const configs = manifest.UISceneConfigurations || {};
    if (!configs.UIWindowSceneSessionRoleApplication) {
      configs.UIWindowSceneSessionRoleApplication = [
        {
          UISceneConfigurationName: 'Default Configuration',
          UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
        },
      ];
    }
    configs[CARPLAY_ROLE] = [
      {
        UISceneClassName: 'CPTemplateApplicationScene',
        UISceneConfigurationName: 'CarPlay',
        UISceneDelegateClassName: 'IPRCarPlaySceneDelegate',
      },
    ];
    manifest.UISceneConfigurations = configs;
    manifest.UIApplicationSupportsMultipleScenes = true;
    plist.UIApplicationSceneManifest = manifest;
    return cfg;
  });
}

const SCENE_DELEGATE = `internal import Expo
import React
internal import IprCarPlay

@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  /// React Native root view started by CarPlay while no phone window existed.
  static var headlessRootView: UIView?

  /// Starts React Native without a window (CarPlay launched the app in the background).
  static func startReactHeadlessIfNeeded() {
    if headlessRootView != nil { return }
    guard let provider = UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider,
      let factory = provider.reactNativeFactory else { return }
    // The phone scene already runs React Native.
    if provider.window?.rootViewController != nil { return }
    let view = factory.rootViewFactory.view(withModuleName: provider.reactNativeFactoryModuleName)
    view.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    headlessRootView = view
  }

  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    // React Native is already running for CarPlay: show that same root view on the phone
    // instead of starting a second instance.
    if let rootView = SceneDelegate.headlessRootView,
      let windowScene = scene as? UIWindowScene,
      let provider = UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider {
      let window = UIWindow(windowScene: windowScene)
      let controller = UIViewController()
      rootView.frame = window.bounds
      rootView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      rootView.backgroundColor = .black
      controller.view = rootView
      window.rootViewController = controller
      self.window = window
      provider.window = window
      window.makeKeyAndVisible()
      return
    }
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }
}
`;

function withCarPlayNative(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const appDir = fs
        .readdirSync(iosRoot)
        .map((d) => path.join(iosRoot, d))
        .find((d) => fs.existsSync(path.join(d, 'AppDelegate.swift')));
      if (!appDir) throw new Error('withCarPlay: AppDelegate.swift not found');

      fs.writeFileSync(path.join(appDir, 'SceneDelegate.swift'), SCENE_DELEGATE);

      const appDelegatePath = path.join(appDir, 'AppDelegate.swift');
      let src = fs.readFileSync(appDelegatePath, 'utf8');
      if (!src.includes('import IprCarPlay')) {
        src = src.replace('import React\n', 'import React\ninternal import IprCarPlay\n');
      }
      if (!src.includes('IprCarPlayBridge.shared.startReact')) {
        const marker = 'return super.application(application, didFinishLaunchingWithOptions: launchOptions)';
        if (!src.includes(marker)) throw new Error('withCarPlay: didFinishLaunching marker not found');
        src = src.replace(
          marker,
          'IprCarPlayBridge.shared.startReact = { SceneDelegate.startReactHeadlessIfNeeded() }\n    ' + marker
        );
      }
      fs.writeFileSync(appDelegatePath, src);
      return cfg;
    },
  ]);
}

module.exports = function withCarPlay(config) {
  config = withCarPlayEntitlement(config);
  config = withCarPlayScene(config);
  config = withCarPlayNative(config);
  return config;
};
