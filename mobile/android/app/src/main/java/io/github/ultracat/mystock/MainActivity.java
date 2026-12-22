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
        EdgeToEdge.enable(this);
    }
}
