import Capacitor
import LocalAuthentication
import UIKit

/// 앱 잠금(기기 인증)과 앱 전환 화면 가리기 — iOS 시스템 프레임워크만 쓰는 앱 안 플러그인(새 의존성 없음). Android `AppLockPlugin.java`와 같은 JS 모양.
/// - 화면 가리기: 앱이 비활성이 되는 순간(`willResignActive` — 앱 전환 화면·제어 센터·뒤로 감) 창을 불투명한 뷰(시작 화면 색)로 덮고,
///   다시 활성(`didBecomeActive`)이 되면 걷는다. iOS는 뒤로 갈 때 찍는 화면을 앱 전환 화면에 쓰므로 그 전에 덮어야 한다. 기본 켜짐.
///   iOS에는 화면 캡처를 막는 공개 API가 없다 — 캡처·녹화는 막지 못한다.
/// - 기기 인증: `LAContext.evaluatePolicy(.deviceOwnerAuthentication)` — Face ID·Touch ID, 안 되면 기기 암호. 암호가 없는 기기는 `NO_DEVICE_LOCK`.
/// - 설정은 UserDefaults에 둔다(값에 비밀 없음). 뒤에 가 있던 시간은 잠자는 동안에도 흐르는 단조 시계로 잰다(기기 시계와 무관).
/// 노트: mobile/notes/모바일-골격.md "앱 잠금·화면 가리기"
final class MyStockAppLockPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "MyStockAppLockPlugin"
    let jsName = "MyStockAppLock"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHideScreen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enableLock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disableLock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLockAfter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeAway", returnType: CAPPluginReturnPromise)
    ]

    private static let hideScreenKey = "mystock.appLock.hideScreen"
    private static let lockEnabledKey = "mystock.appLock.lockEnabled"
    private static let lockAfterKey = "mystock.appLock.lockAfterSeconds"
    private static let defaultLockAfter = 30
    private static let defaultReason = "MyStock"

    // 아래 상태는 모두 메인 스레드에서만 만진다.
    private var cover: UIView?
    /// 기기 인증 창이 떠 있다(또는 앱이 활성이 되기를 기다리는 중).
    private var authenticating = false
    /// 아직 꺼내 가지 않은 외출 중 가장 이른 것이 시작된 시각(단조 시계 ns). 없으면 nil.
    /// JS가 꺼내 갈 때와 인증에 성공했을 때만 지운다 — 비활성이 될 때 지우거나 뒤로 갈 때마다 덮어쓰면, 돌아왔다가 JS의 꺼내기가
    /// 닿기 전에 다시 나갔을 때 앞의 긴 외출이 사라져 잠기지 않는다(2026-12-25 리뷰).
    private var awayStart: UInt64?
    /// 지금 뒤에 있다(didEnterBackground ~ willEnterForeground).
    private var inBackground = false
    /// 인증 창을 띄운 뒤 앱이 뒤로 갔다(iOS 인증 창은 앱을 뒤로 보내지 않으므로 사용자가 나간 것이다).
    private var leftDuringAuth = false
    private var activeObserver: NSObjectProtocol?

    override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(willResignActive), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(didEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(willEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(didBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: 화면 가리기

    private static var hideScreen: Bool {
        // 설정이 없으면 켠다(기본값).
        UserDefaults.standard.object(forKey: hideScreenKey) as? Bool ?? true
    }

    @objc private func willResignActive() {
        if MyStockAppLockPlugin.hideScreen { showCover() }
    }

    @objc private func didEnterBackground() {
        inBackground = true
        if authenticating { leftDuringAuth = true }
        if !authenticating && awayStart == nil { awayStart = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) }
    }

    @objc private func willEnterForeground() {
        inBackground = false
    }

    @objc private func didBecomeActive() {
        hideCover()
    }

    private func showCover() {
        guard cover == nil, let window = bridge?.viewController?.view.window else { return }
        let view = UIView(frame: window.bounds)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.backgroundColor = UIColor(named: "AppBackground") ?? .systemBackground
        view.isUserInteractionEnabled = false
        window.addSubview(view)
        cover = view
    }

    private func hideCover() {
        cover?.removeFromSuperview()
        cover = nil
    }

    // MARK: 설정

    private static func normalizeAfter(_ seconds: Int?) -> Int {
        // 즉시(0)·30초·5분만 — src/view/appLock.ts LOCK_AFTER_OPTIONS와 같아야 한다.
        guard let seconds = seconds, [0, 30, 300].contains(seconds) else { return defaultLockAfter }
        return seconds
    }

    @objc func getSettings(_ call: CAPPluginCall) {
        let defaults = UserDefaults.standard
        call.resolve([
            "lockEnabled": defaults.bool(forKey: MyStockAppLockPlugin.lockEnabledKey),
            "lockAfterSeconds": MyStockAppLockPlugin.normalizeAfter(defaults.object(forKey: MyStockAppLockPlugin.lockAfterKey) as? Int),
            "hideScreen": MyStockAppLockPlugin.hideScreen
        ])
    }

    @objc func setHideScreen(_ call: CAPPluginCall) {
        guard let enabled = call.getBool("enabled") else {
            call.reject("값이 잘못되었습니다.", "INVALID")
            return
        }
        UserDefaults.standard.set(enabled, forKey: MyStockAppLockPlugin.hideScreenKey)
        DispatchQueue.main.async {
            if !enabled { self.hideCover() }
            call.resolve()
        }
    }

    @objc func enableLock(_ call: CAPPluginCall) {
        let after = MyStockAppLockPlugin.normalizeAfter(call.getInt("afterSeconds"))
        // 기기 인증에 성공해야만 켠다 — 기기 암호가 없으면 runAuth가 NO_DEVICE_LOCK으로 거부한다.
        runAuth(call) {
            UserDefaults.standard.set(true, forKey: MyStockAppLockPlugin.lockEnabledKey)
            UserDefaults.standard.set(after, forKey: MyStockAppLockPlugin.lockAfterKey)
            call.resolve()
        }
    }

    @objc func disableLock(_ call: CAPPluginCall) {
        UserDefaults.standard.set(false, forKey: MyStockAppLockPlugin.lockEnabledKey)
        call.resolve()
    }

    @objc func setLockAfter(_ call: CAPPluginCall) {
        guard let seconds = call.getInt("seconds"), MyStockAppLockPlugin.normalizeAfter(seconds) == seconds else {
            call.reject("값이 잘못되었습니다.", "INVALID")
            return
        }
        UserDefaults.standard.set(seconds, forKey: MyStockAppLockPlugin.lockAfterKey)
        call.resolve()
    }

    // MARK: 기기 인증

    @objc func authenticate(_ call: CAPPluginCall) {
        runAuth(call) { call.resolve() }
    }

    @objc func takeAway(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let start = self.awayStart
            // 다시 나간 뒤에 늦게 닿은 호출이면 지우지 않는다 — 지우면 지금 이어지는 외출의 시작이 사라진다.
            if !self.inBackground { self.awayStart = nil }
            guard let start = start else {
                call.resolve(["awayMs": NSNull()])
                return
            }
            let now = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)
            call.resolve(["awayMs": now > start ? Double(now - start) / 1_000_000 : 0])
        }
    }

    private func runAuth(_ call: CAPPluginCall, onSuccess: @escaping () -> Void) {
        let reason = call.getString("reason").flatMap { $0.isEmpty ? nil : $0 } ?? MyStockAppLockPlugin.defaultReason
        DispatchQueue.main.async {
            if self.authenticating {
                call.reject("기기 인증 창이 이미 열려 있습니다.", "BUSY")
                return
            }
            let context = LAContext()
            var error: NSError?
            guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
                // 이 정책이 안 되는 경우는 사실상 기기 암호가 없을 때뿐이다.
                if error?.code == LAError.Code.passcodeNotSet.rawValue {
                    call.reject("기기에 화면 잠금이 없습니다.", "NO_DEVICE_LOCK")
                } else {
                    call.reject("기기 인증을 쓸 수 없습니다. (\(error?.code ?? 0))", "FAILED")
                }
                return
            }
            self.authenticating = true
            // 앞으로 오는 중(아직 비활성)에 부르면 시스템이 인증을 바로 취소한다 — 활성이 된 뒤에 띄운다.
            self.whenActive {
                self.leftDuringAuth = false
                context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, evalError in
                    DispatchQueue.main.async {
                        self.authenticating = false
                        if success {
                            // 앱이 멈춰 있다가 돌아온 뒤에야 도착한 성공 — 얼마나 나가 있었는지 모르니 받지 않는다(잠긴 채 [잠금 해제]).
                            if self.leftDuringAuth && !self.inBackground {
                                call.reject("기기 인증을 취소했습니다.", "CANCELED")
                                return
                            }
                            // 인증 전의 외출은 끝난 일이다 — 방금 켠 잠금이나 "즉시"가 옛 시각으로 다시 잠그지 않게.
                            // 성공한 순간 나갔으면(인증 중에 뒤로 간 것은 세지 않았다) 지금부터 센다.
                            self.awayStart = self.inBackground ? clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) : nil
                            onSuccess()
                            return
                        }
                        // 시스템 오류 문구는 싣지 않는다(코드만).
                        let code = (evalError as NSError?)?.code ?? 0
                        switch code {
                        case LAError.Code.userCancel.rawValue, LAError.Code.systemCancel.rawValue, LAError.Code.appCancel.rawValue:
                            call.reject("기기 인증을 취소했습니다.", "CANCELED")
                        case LAError.Code.passcodeNotSet.rawValue:
                            call.reject("기기에 화면 잠금이 없습니다.", "NO_DEVICE_LOCK")
                        default:
                            call.reject("기기 인증을 하지 못했습니다. (\(code))", "FAILED")
                        }
                    }
                }
            }
        }
    }

    /// 메인 스레드에서 부른다. 앱이 활성이면 바로, 아니면 활성이 되는 순간 한 번.
    private func whenActive(_ work: @escaping () -> Void) {
        if UIApplication.shared.applicationState == .active {
            work()
            return
        }
        activeObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in
            if let observer = self?.activeObserver {
                NotificationCenter.default.removeObserver(observer)
                self?.activeObserver = nil
            }
            work()
        }
    }
}
