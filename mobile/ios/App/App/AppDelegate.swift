import UIKit
import Capacitor

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // 증권사 응답(보유·계좌)이 URLSession 캐시로 디스크에 남지 않게 — WebView가 뜨기 전, 첫 요청 전에.
        URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
        excludeDataFromBackup()
        // 증권사 서버의 쿠키를 저장하지 않는다(키·토큰 헤더로만 인증, 데스크톱도 쿠키를 두지 않는다). Capacitor 네이티브 HTTP는 끄는
        // 옵션이 없어 공용 저장소의 정책으로 막는다.
        HTTPCookieStorage.shared.cookieAcceptPolicy = .never
        return true
    }

    /// 데이터는 이 기기를 벗어나지 않는다(Android의 allowBackup="false"에 해당).
    /// 앱 데이터(Capacitor `Directory.Data` = Documents/mystock)와 WebView 저장소를 iCloud·컴퓨터 백업에서 뺀다.
    /// 폴더의 제외 표시는 그 안의 모든 파일에 적용되고, 나중에 만든 하위 폴더(mystock)도 덮는다. 켤 때마다 다시 건다.
    private func excludeDataFromBackup() {
        let fileManager = FileManager.default
        guard let documents = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first,
              let library = fileManager.urls(for: .libraryDirectory, in: .userDomainMask).first else {
            return
        }
        let directories = [
            documents,
            library.appendingPathComponent("Application Support", isDirectory: true),
            library.appendingPathComponent("WebKit", isDirectory: true),
            library.appendingPathComponent("Cookies", isDirectory: true),
            library.appendingPathComponent("HTTPStorages", isDirectory: true)
        ]
        for directory in directories {
            var url = directory
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            do {
                try fileManager.createDirectory(at: url, withIntermediateDirectories: true)
                try url.setResourceValues(values)
            } catch {
                // 경로·내용은 남기지 않는다.
                NSLog("[mobile] 백업 제외를 설정하지 못했습니다")
            }
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
