import UIKit
import Security
import Capacitor

/// 증권사 키·토큰을 두는 키체인 — **이 기기에서만**(ThisDeviceOnly: 백업·기기 이전으로 옮겨지지 않는다), iCloud 키체인 동기화 안 함.
/// Android의 앱 안 플러그인처럼 앱 안에만 있다(MainViewController가 등록). JS 쪽은 src/platform/iosKeychain.ts.
struct DeviceKeychain {
    static let service = "io.github.ultracat.mystock.keychain"
    /// capacitor-secure-storage-plugin이 iOS에서 쓰는 서비스 — iOS에서는 쓰지 않고, 첫 실행 때 지우기만 한다.
    static let pluginService = "cap_sec"
    /// Google 리프레시 토큰(GoogleAuthPlugin.swift) — 증권사 키와 서비스를 나눈다: JS가 `MyStockKeychain`의 get·keys로 읽지 못해야 한다.
    static let googleService = "io.github.ultracat.mystock.google"

    /// 이 인스턴스가 읽고 쓰는 서비스.
    let name: String
    /// 첫 호출 전에 비울 서비스(자기 것 포함). 서비스마다 한 인스턴스만 비운다 — 서로 다른 스레드에서 같은 서비스를 건드리지 않게.
    let staleServices: [String]

    init(name: String = DeviceKeychain.service, staleServices: [String] = [DeviceKeychain.service, DeviceKeychain.pluginService]) {
        self.name = name
        self.staleServices = staleServices
    }

    struct Failure: Error {
        let status: OSStatus
    }

    // MARK: - 이전 설치가 남긴 항목 지우기
    //
    // 앱을 지워도 키체인 항목은 남는다(UserDefaults는 지워진다). 그래서 서비스마다 "이번 설치에서 정리했음" 표시를 두고,
    // - 첫 플러그인 호출 바로 앞에서(앱이 화면을 띄운 뒤라 기기가 잠겨 있지 않다) 표시 없는 서비스를 비운다.
    // - 지우기에 성공했거나 지울 것이 없으면 그 서비스에만 표시를 남긴다 — 한 서비스가 계속 실패해도 다른 서비스를 다시 지우지 않는다.
    // - 이번 설치에서 `set`이 한 번이라도 성공하면 우리 서비스에 표시를 남긴다 → 사용자가 넣은 값은 절대 지우지 않는다.
    // - 우리 서비스에 표시가 없는 동안 읽히는 것은 모두 이전 설치의 것이므로 `get`·`keys`는 없는 것으로 답한다.

    private static func wipedFlag(_ service: String) -> String {
        "mystock.keychainWiped.\(service)"
    }

    private var ownServiceIsClean: Bool {
        UserDefaults.standard.bool(forKey: DeviceKeychain.wipedFlag(name))
    }

    /// 플러그인 호출마다 앞에서 부른다(증권사 키 플러그인은 Capacitor가 호출을 한 줄로 세우고, Google 플러그인은 메인 스레드에서만 부른다). 표시가 다 있으면 아무것도 안 한다.
    func wipeStaleItemsIfNeeded() {
        let defaults = UserDefaults.standard
        for name in staleServices where !defaults.bool(forKey: DeviceKeychain.wipedFlag(name)) {
            // 첫 잠금 해제 전에는 UserDefaults를 못 읽어 표시가 없는 것처럼 보일 수 있다 — 그때는 지우지 않는다.
            guard DeviceKeychain.protectedDataAvailable() else { return }
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: name,
                kSecAttrSynchronizable as String: kSecAttrSynchronizableAny
            ]
            let status = SecItemDelete(query as CFDictionary)
            if status == errSecSuccess || status == errSecItemNotFound {
                defaults.set(true, forKey: DeviceKeychain.wipedFlag(name))
            } else {
                NSLog("[mobile] 예전 키체인 항목을 지우지 못했습니다(%d)", status)
            }
        }
    }

    private static func protectedDataAvailable() -> Bool {
        if Thread.isMainThread {
            return UIApplication.shared.isProtectedDataAvailable
        }
        return DispatchQueue.main.sync { UIApplication.shared.isProtectedDataAvailable }
    }

    func set(_ value: String, forKey key: String) throws {
        let attributes: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemAdd(itemQuery(key).merging(attributes) { $1 } as CFDictionary, nil)
        if status == errSecDuplicateItem {
            status = SecItemUpdate(itemQuery(key) as CFDictionary, attributes as CFDictionary)
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
        UserDefaults.standard.set(true, forKey: DeviceKeychain.wipedFlag(name))
    }

    /// 없으면 nil.
    func get(_ key: String) throws -> String? {
        guard ownServiceIsClean else { return nil }
        var query = itemQuery(key)
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecReturnData as String] = true
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw Failure(status: status) }
        guard let data = result as? Data, let value = String(data: data, encoding: .utf8) else {
            throw Failure(status: errSecDecode)
        }
        return value
    }

    /// 없는 키면 아무것도 안 한다.
    func remove(_ key: String) throws {
        let status = SecItemDelete(itemQuery(key) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }

    func keys() throws -> [String] {
        guard ownServiceIsClean else { return [] }
        var query = serviceQuery()
        query[kSecMatchLimit as String] = kSecMatchLimitAll
        query[kSecReturnAttributes as String] = true
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return [] }
        guard status == errSecSuccess else { throw Failure(status: status) }
        let items = result as? [[String: Any]] ?? []
        return items.compactMap { $0[kSecAttrAccount as String] as? String }
    }

    private func serviceQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: name,
            kSecAttrSynchronizable as String: false
        ]
    }

    private func itemQuery(_ key: String) -> [String: Any] {
        var query = serviceQuery()
        query[kSecAttrAccount as String] = key
        return query
    }
}

@objc(MyStockKeychainPlugin)
public class MyStockKeychainPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MyStockKeychainPlugin"
    public let jsName = "MyStockKeychain"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keys", returnType: CAPPluginReturnPromise)
    ]
    private let keychain = DeviceKeychain()

    @objc func get(_ call: CAPPluginCall) {
        run(call, needsKey: true) { key in
            guard let value = try keychain.get(key) else { return [:] }
            return ["value": value]
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        run(call, needsKey: true) { key in
            guard let value = call.getString("value") else { throw DeviceKeychain.Failure(status: errSecParam) }
            try keychain.set(value, forKey: key)
            return [:]
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        run(call, needsKey: true) { key in
            try keychain.remove(key)
            return [:]
        }
    }

    @objc func keys(_ call: CAPPluginCall) {
        run(call, needsKey: false) { _ in
            ["value": try keychain.keys()]
        }
    }

    /// 실패는 상태 코드만 알린다 — 키 이름·값은 넣지 않는다.
    private func run(_ call: CAPPluginCall, needsKey: Bool, _ body: (String) throws -> PluginCallResultData) {
        let key = call.getString("key") ?? ""
        if needsKey && key.isEmpty {
            call.reject("key가 없습니다")
            return
        }
        keychain.wipeStaleItemsIfNeeded()
        do {
            call.resolve(try body(key))
        } catch let failure as DeviceKeychain.Failure {
            call.reject("키체인 오류", String(failure.status))
        } catch {
            call.reject("키체인 오류")
        }
    }
}
