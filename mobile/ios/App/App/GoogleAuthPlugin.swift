import UIKit
import AuthenticationServices
import CryptoKit
import Capacitor

/// Google 사용자 데이터 권한(시트 읽기) — Android `GoogleAuthPlugin.java`와 같은 JS 이름·모양(`MyStockGoogleAuth`)의 앱 안 플러그인.
/// SDK 없이 `ASWebAuthenticationSession` + OAuth 2.0 인증 코드 + PKCE(S256) + state.
/// - 리프레시 토큰은 **네이티브에만**: 이 기기 전용 키체인(`DeviceKeychain.googleService`). JS에는 액세스 토큰만 준다.
/// - 액세스 토큰은 네이티브에 두지 않는다(JS 메모리에 55분) — 부를 때마다 리프레시 토큰으로 새로 받는다.
/// - 토큰·이메일·응답 내용은 로그·오류 메시지에 넣지 않는다.
/// 노트: mobile/notes/모바일-골격.md "iOS Google 로그인"
enum GoogleOAuth {
    /// 공개 iOS OAuth 클라이언트 ID — 비밀이 아니다(iOS 클라이언트에는 secret이 없다). 빌드에 넣는 유일한 개발자 키.
    static let clientID = "64140259265-dufbgrj7npn780onm3c9vaupifsm90bs.apps.googleusercontent.com"
    /// 리디렉션 스킴 = 클라이언트 ID를 거꾸로 쓴 것. ASWebAuthenticationSession이 가로채므로 Info.plist URL 타입은 필요 없다.
    static var redirectScheme: String { clientID.split(separator: ".").reversed().joined(separator: ".") }
    static var redirectURI: String { "\(redirectScheme):/oauth2redirect" }
    static let authorizeEndpoint = "https://accounts.google.com/o/oauth2/v2/auth"
    static let tokenEndpoint = URL(string: "https://oauth2.googleapis.com/token")!
    /// 이 앱이 요청할 수 있는 범위는 이것뿐이다.
    static let allowedScope = "https://www.googleapis.com/auth/spreadsheets.readonly"
}

@objc(MyStockGoogleAuthPlugin)
public class MyStockGoogleAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "MyStockGoogleAuthPlugin"
    public let jsName = "MyStockGoogleAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signOut", returnType: CAPPluginReturnPromise)
    ]

    private static let refreshKey = "refreshToken"
    // 아래 상태와 키체인은 메인 스레드에서만 건드린다.
    private let keychain = DeviceKeychain(name: DeviceKeychain.googleService, staleServices: [DeviceKeychain.googleService])
    /// 로그인 창을 띄운 호출이 있는가 — 한 번에 하나만.
    private var signingIn = false
    private var authSession: ASWebAuthenticationSession?
    private weak var anchor: UIWindow?
    /// 연결 해제 세대 — 해제 전에 시작한 요청이 토큰을 다시 저장하거나 돌려주지 않게.
    private var generation = 0

    private let urlSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 15
        configuration.timeoutIntervalForResource = 30
        return URLSession(configuration: configuration)
    }()

    /// 앱을 지웠다 다시 깐 뒤 남은 리프레시 토큰은 시트를 연결하기 전에도 지운다.
    public override func load() {
        Task { @MainActor in self.keychain.wipeStaleItemsIfNeeded() }
    }

    private struct Failure: Error {
        let message: String
        let code: String

        init(_ message: String, code: String = "FAILED") {
            self.message = message
            self.code = code
        }

        static let canceled = Failure("Google 권한 요청을 취소했습니다.", code: "CANCELED")
        /// 요청 도중 연결 해제(signOut) — 사용자의 취소가 아니라 JS가 아무것도 알리지 않는다.
        static let signedOut = Failure("Google 연결을 해제했습니다.", code: "SIGNED_OUT")
    }

    private struct Tokens {
        let access: String
        let refresh: String?
        let scope: String?
    }

    /// 리프레시 토큰이 더는 통하지 않는다(권한 취소·만료).
    private struct InvalidGrant: Error {}

    // MARK: - JS에서 부르는 것

    @objc func authorize(_ call: CAPPluginCall) {
        let scopes = (call.getArray("scopes") ?? []).compactMap { $0 as? String }
        guard scopes == [GoogleOAuth.allowedScope] else {
            call.reject("scopes가 잘못되었습니다.", "INVALID")
            return
        }
        let interactive = call.getBool("interactive") ?? true
        Task { @MainActor in
            let started = self.generation
            do {
                if let token = try await self.accessToken(interactive: interactive) {
                    call.resolve(["accessToken": token])
                } else {
                    call.resolve(["needsResolution": true])
                }
            } catch _ where started != self.generation {
                call.reject(Failure.signedOut.message, Failure.signedOut.code)
            } catch let failure as Failure {
                call.reject(failure.message, failure.code)
            } catch let failure as DeviceKeychain.Failure {
                call.reject("키체인 오류 (\(failure.status))", "FAILED")
            } catch {
                call.reject("Google 권한 요청이 실패했습니다.", "FAILED")
            }
        }
    }

    /// 네이티브에는 액세스 토큰 캐시가 없어 지울 것이 없다(Android와 모양만 같게).
    @objc func clearToken(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), !token.isEmpty else {
            call.reject("지울 토큰이 없습니다.", "INVALID")
            return
        }
        call.resolve()
    }

    /// 연결 해제 — 키체인의 리프레시 토큰만 지운다. Google에 취소(revoke)를 요청하지 않는다: 같은 Cloud 프로젝트의 PC·Android 연결까지
    /// 끊기기 때문이다(계정에는 "MyStock" 허가 하나로 보인다).
    @objc func signOut(_ call: CAPPluginCall) {
        Task { @MainActor in
            self.generation += 1
            self.keychain.wipeStaleItemsIfNeeded()
            do {
                try self.keychain.remove(MyStockGoogleAuthPlugin.refreshKey)
                call.resolve()
            } catch let failure as DeviceKeychain.Failure {
                call.reject("키체인 오류 (\(failure.status))", "FAILED")
            } catch {
                call.reject("Google 연결을 해제하지 못했습니다.", "FAILED")
            }
        }
    }

    // MARK: - 토큰

    /// nil = 로그인 창이 필요한데 `interactive`가 아니다.
    @MainActor
    private func accessToken(interactive: Bool) async throws -> String? {
        let started = generation
        keychain.wipeStaleItemsIfNeeded()
        if let refresh = try keychain.get(MyStockGoogleAuthPlugin.refreshKey) {
            do {
                let tokens = try await requestTokens([
                    "client_id": GoogleOAuth.clientID,
                    "grant_type": "refresh_token",
                    "refresh_token": refresh
                ])
                guard started == generation else { throw Failure.signedOut }
                if let renewed = tokens.refresh {
                    try keychain.set(renewed, forKey: MyStockGoogleAuthPlugin.refreshKey)
                }
                return tokens.access
            } catch is InvalidGrant {
                // 그 사이 새로 로그인해 저장된 토큰은 지우지 않는다.
                if try keychain.get(MyStockGoogleAuthPlugin.refreshKey) == refresh {
                    try keychain.remove(MyStockGoogleAuthPlugin.refreshKey)
                }
            }
        }
        guard started == generation else { throw Failure.signedOut }
        if !interactive { return nil }
        if signingIn { throw Failure("Google 권한 창이 이미 열려 있습니다.", code: "BUSY") }
        signingIn = true
        defer { signingIn = false }
        return try await signIn(started: started)
    }

    /// `forceConsent` = `prompt=consent`를 붙인다. 이미 허락한 계정은 코드 교환이 리프레시 토큰 없이 올 수 있어(기기에서만 지운 뒤 다시 연결·재설치)
    /// 그때 한 번만 다시 띄운다.
    @MainActor
    private func signIn(started: Int, forceConsent: Bool = false) async throws -> String {
        let verifier = try randomString()
        let state = try randomString()
        let challenge = base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))

        var components = URLComponents(string: GoogleOAuth.authorizeEndpoint)!
        var query = [
            URLQueryItem(name: "client_id", value: GoogleOAuth.clientID),
            URLQueryItem(name: "redirect_uri", value: GoogleOAuth.redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: GoogleOAuth.allowedScope),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "access_type", value: "offline")
        ]
        if forceConsent {
            query.append(URLQueryItem(name: "prompt", value: "consent"))
        }
        components.queryItems = query

        let callback = try await present(components.url!)
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        guard value("state") == state else { throw Failure("Google 응답을 확인할 수 없습니다.") }
        if let error = value("error") {
            throw error == "access_denied" ? Failure.canceled : Failure("Google 권한 요청이 실패했습니다.")
        }
        guard let code = value("code"), !code.isEmpty else { throw Failure("Google 권한 요청이 실패했습니다.") }

        let tokens: Tokens
        do {
            tokens = try await requestTokens([
                "client_id": GoogleOAuth.clientID,
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": verifier,
                "redirect_uri": GoogleOAuth.redirectURI
            ])
        } catch is InvalidGrant {
            throw Failure("Google 권한 요청이 실패했습니다.")
        }
        guard started == generation else { throw Failure.signedOut }
        if let scope = tokens.scope, !scope.split(separator: " ").contains(Substring(GoogleOAuth.allowedScope)) {
            throw Failure("시트 읽기 권한이 허용되지 않았습니다.")
        }
        if let refresh = tokens.refresh {
            try keychain.set(refresh, forKey: MyStockGoogleAuthPlugin.refreshKey)
        } else if !forceConsent, try keychain.get(MyStockGoogleAuthPlugin.refreshKey) == nil {
            return try await signIn(started: started, forceConsent: true)
        }
        return tokens.access
    }

    // MARK: - 로그인 창

    @MainActor
    private func present(_ url: URL) async throws -> URL {
        guard let window = bridge?.viewController?.view.window else { throw Failure("화면이 없습니다.") }
        anchor = window
        defer { authSession = nil }
        return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<URL, Error>) in
            // continuation은 정확히 한 번만 — start()가 false일 때 완료 콜백도 오는 경우를 대비한다. `pending`은 메인 액터에서만 건드린다.
            var pending: CheckedContinuation<URL, Error>? = continuation
            func finish(_ result: Result<URL, Error>) {
                pending?.resume(with: result)
                pending = nil
            }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: GoogleOAuth.redirectScheme) { callback, error in
                Task { @MainActor in
                    if let callback {
                        finish(.success(callback))
                    } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                        finish(.failure(Failure.canceled))
                    } else {
                        finish(.failure(Failure("Google 권한 창이 닫혔습니다.")))
                    }
                }
            }
            session.presentationContextProvider = self
            // Safari의 Google 로그인을 그대로 쓴다(계정을 다시 입력하지 않게).
            session.prefersEphemeralWebBrowserSession = false
            authSession = session
            if !session.start() {
                finish(.failure(Failure("Google 권한 창을 열 수 없습니다.")))
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }

    // MARK: - HTTP

    private func requestTokens(_ form: [String: String]) async throws -> Tokens {
        let (status, data) = try await post(GoogleOAuth.tokenEndpoint, form)
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        if status == 400 && body["error"] as? String == "invalid_grant" { throw InvalidGrant() }
        guard status == 200, let access = body["access_token"] as? String, !access.isEmpty else {
            throw Failure("Google 액세스 토큰을 받지 못했습니다. (\(status))")
        }
        let refresh = body["refresh_token"] as? String
        return Tokens(access: access, refresh: refresh?.isEmpty == false ? refresh : nil, scope: body["scope"] as? String)
    }

    private func post(_ url: URL, _ form: [String: String]) async throws -> (Int, Data) {
        var allowed = CharacterSet(charactersIn: "-._~")
        allowed.insert(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
        let encoded = form.map { name, value in
            "\(name)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")"
        }.joined(separator: "&")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(encoded.utf8)
        let (data, response) = try await urlSession.data(for: request)
        return ((response as? HTTPURLResponse)?.statusCode ?? 0, data)
    }

    // MARK: - PKCE

    /// 32바이트 난수의 base64url(43자) — code_verifier·state.
    private func randomString() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw Failure("난수를 만들지 못했습니다.")
        }
        return base64URL(Data(bytes))
    }

    private func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
