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
        // 페이지가 처음 그려지기 전의 바탕 = 시작 화면 색(밝음·어두움). Capacitor 설정의 backgroundColor는 색 하나뿐이라 여기서 준다.
        let background = UIColor(named: "AppBackground")
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
        bridge?.registerPluginInstance(MyStockKeychainPlugin())
        bridge?.registerPluginInstance(MyStockGoogleAuthPlugin())
    }
}
