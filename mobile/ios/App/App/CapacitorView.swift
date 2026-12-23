import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        MainViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// 앱 안 플러그인 등록(Android MainActivity의 registerPlugin에 해당) — 웹 화면을 불러오기 전에 불린다.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(MyStockKeychainPlugin())
        bridge?.registerPluginInstance(MyStockGoogleAuthPlugin())
    }
}
