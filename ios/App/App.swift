import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = RotaViewController()
        window.makeKeyAndVisible()
        self.window = window
    }

    // After this returns, everything typed is on disk, even if iOS closes the app next.
    func sceneWillResignActive(_ scene: UIScene) { Store.shared.flush() }
    func sceneDidEnterBackground(_ scene: UIScene) { Store.shared.flush() }
}
