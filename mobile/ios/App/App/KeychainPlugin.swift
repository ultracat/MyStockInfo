import Foundation
import Security
import Capacitor

/// 증권사 키·토큰을 두는 키체인 — **이 기기에서만**(ThisDeviceOnly: 백업·기기 이전으로 옮겨지지 않는다), iCloud 키체인 동기화 안 함.
/// Android의 앱 안 플러그인처럼 앱 안에만 있다(MainViewController가 등록). JS 쪽은 src/platform/iosKeychain.ts.
struct DeviceKeychain {
    static let service = "io.github.ultracat.mystock.keychain"
    /// capacitor-secure-storage-plugin이 iOS에서 쓰는 서비스 — iOS에서는 쓰지 않고, 첫 실행 때 지우기만 한다.
    static let pluginService = "cap_sec"

    struct Failure: Error {
        let status: OSStatus
    }

    /// 앱을 지워도 키체인 항목은 남는다 → 설치 뒤 첫 실행(UserDefaults 표시가 없음)이면 우리 항목을 모두 지운다.
    /// 기기가 잠겨 있으면 UserDefaults를 못 읽어 "첫 실행"으로 보일 수 있으므로 아무것도 하지 않는다.
    static func wipeOnFirstLaunch(protectedDataAvailable: Bool) {
        let flag = "mystock.installed"
        let defaults = UserDefaults.standard
        guard protectedDataAvailable, !defaults.bool(forKey: flag) else { return }
        var cleared = true
        for name in [service, pluginService] {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: name,
                kSecAttrSynchronizable as String: kSecAttrSynchronizableAny
            ]
            let status = SecItemDelete(query as CFDictionary)
            cleared = cleared && (status == errSecSuccess || status == errSecItemNotFound)
        }
        // 지우지 못했으면 표시를 남기지 않는다 — 다음 실행에서 다시 시도.
        if cleared {
            defaults.set(true, forKey: flag)
        } else {
            NSLog("[mobile] 예전 키체인 항목을 지우지 못했습니다")
        }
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
    }

    /// 없으면 nil.
    func get(_ key: String) throws -> String? {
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
            kSecAttrService as String: DeviceKeychain.service,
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
        do {
            call.resolve(try body(key))
        } catch let failure as DeviceKeychain.Failure {
            call.reject("키체인 오류", String(failure.status))
        } catch {
            call.reject("키체인 오류")
        }
    }
}
