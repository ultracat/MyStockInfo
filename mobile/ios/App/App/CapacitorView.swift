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
        bridge?.registerPluginInstance(MyStockTextScalePlugin())
        bridge?.registerPluginInstance(MyStockAppLockPlugin())
    }
}

/// iOS 글자 크기(Dynamic Type) 배율을 웹 화면에 알린다 — WKWebView는 Android WebView와 달리 시스템 글자 크기를 따르지 않는다.
/// 배율은 본문 글꼴(17pt)이 지금 설정에서 몇 배가 되는지. 상·하한과 적용은 JS(src/view/textScale.ts)가 한다.
final class MyStockTextScalePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "MyStockTextScalePlugin"
    let jsName = "MyStockTextScale"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "getScale", returnType: CAPPluginReturnPromise)]

    override func load() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(sizeCategoryChanged), name: UIContentSizeCategory.didChangeNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc func getScale(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["scale": MyStockTextScalePlugin.currentScale()]) }
    }

    @objc private func sizeCategoryChanged() {
        DispatchQueue.main.async { [weak self] in
            self?.notifyListeners("change", data: ["scale": MyStockTextScalePlugin.currentScale()])
        }
    }

    private static func currentScale() -> Double {
        let traits = UITraitCollection(preferredContentSizeCategory: UIApplication.shared.preferredContentSizeCategory)
        return Double(UIFontMetrics(forTextStyle: .body).scaledValue(for: 17, compatibleWith: traits) / 17)
    }
}
