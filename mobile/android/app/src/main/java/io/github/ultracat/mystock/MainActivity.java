package io.github.ultracat.mystock;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.webkit.CookieManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 앱 안 플러그인은 super.onCreate(브리지 생성) 전에 등록해야 한다. GoogleAuthPlugin: Google 시트 읽기 권한.
        registerPlugin(GoogleAuthPlugin.class);
        // AppLockPlugin: 앱 잠금(기기 인증)·화면 가리기.
        registerPlugin(AppLockPlugin.class);
        // 화면 캡처·최근 앱 미리보기 막기(FLAG_SECURE, 설정 기본 켜짐) — 웹 화면이 만들어지기 전에 걸어 첫 화면부터 가린다.
        AppLockPlugin.applyScreenSecurity(this);
        super.onCreate(savedInstanceState);
        // WebView 기본 바탕은 흰색 — 페이지가 그려지기 전에 시작 화면 색(밝음·어두움)으로 둔다(설정의 backgroundColor는 색 하나뿐).
        // WebView를 만들지 못한 기기에서는 Capacitor가 브리지 없이 안내 화면만 띄운다 — 그때는 건너뛴다.
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(getColor(R.color.app_background));
            clearOldCookies();
        }
        EdgeToEdge.enable(this);
    }

    /** 0.2.0까지 Capacitor가 WebView 저장소에 남긴 증권사 응답 쿠키를 한 번 지운다 — 이제는 쿠키를 받지 않는다(capacitor.config.ts CapacitorCookies). */
    private void clearOldCookies() {
        SharedPreferences prefs = getSharedPreferences("mystock_migrations", MODE_PRIVATE);
        if (prefs.getBoolean("cookies_cleared", false)) return;
        CookieManager cookies = CookieManager.getInstance();
        cookies.removeAllCookies((removed) -> {
            cookies.flush();
            prefs.edit().putBoolean("cookies_cleared", true).apply();
        });
    }
}
