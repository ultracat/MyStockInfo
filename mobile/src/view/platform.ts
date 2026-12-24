// 플랫폼에 따라 달라지는 화면 판단·문구 — 순수(테스트). `platform`은 `Capacitor.getPlatform()` 값('android' · 'ios' · 'web'=개발 데모).

/** 설정의 키 저장 안내에 쓰는 기기 보안 저장소 이름. */
export function secureStoreName(platform: string): string {
  return platform === 'ios' ? 'iOS 키체인에 저장' : '보통 Android Keystore로 암호화';
}

/**
 * 설정 "파일에서 가져오기"의 파일 입력칸 `accept` — iOS는 값이 없으면 고르기 메뉴에 "사진 찍기"가 같이 나오는데, 앱에는 카메라 권한 설명이 없어
 * 누르면 안 된다. 이미지·동영상이 아닌 형식만 적으면 파일 고르기만 열린다(`application/octet-stream`은 모든 파일을 고를 수 있다).
 * Android는 값을 주지 않는다 — WebView가 첫 형식으로 걸러서, 확장자가 낯선 우리 파일이 회색으로 막힐 수 있다.
 */
export function phoneFileAccept(platform: string): string | undefined {
  return platform === 'ios' ? 'application/octet-stream,.mystock' : undefined;
}
