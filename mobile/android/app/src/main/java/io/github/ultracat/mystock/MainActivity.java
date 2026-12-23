package io.github.ultracat.mystock;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 앱 안 플러그인은 super.onCreate(브리지 생성) 전에 등록해야 한다. GoogleAuthPlugin: Google 시트 읽기 권한.
        registerPlugin(GoogleAuthPlugin.class);
        super.onCreate(savedInstanceState);
        // WebView 기본 바탕은 흰색 — 페이지가 그려지기 전에 시작 화면 색(밝음·어두움)으로 둔다(설정의 backgroundColor는 색 하나뿐).
        // WebView를 만들지 못한 기기에서는 Capacitor가 브리지 없이 안내 화면만 띄운다 — 그때는 건너뛴다.
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(getColor(R.color.app_background));
        }
        EdgeToEdge.enable(this);
    }
}
