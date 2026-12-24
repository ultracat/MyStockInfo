package io.github.ultracat.mystock;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.ArrayList;
import java.util.List;

/**
 * Google 사용자 데이터 권한(시트 읽기) — Play 서비스 AuthorizationClient만 부르는 앱 안 플러그인.
 * 빌드에 Client ID·Secret이 없다: Google이 패키지 이름 + 서명 SHA-1로 Cloud 콘솔의 Android OAuth 클라이언트를 찾는다.
 * 리프레시 토큰·서버 인증 코드는 요청하지 않는다(액세스 토큰만, JS 메모리에만 둔다).
 * 토큰·이메일은 로그·오류 메시지에 넣지 않는다. 노트: mobile/notes/모바일-골격.md "Google 권한 플러그인"
 */
@CapacitorPlugin(name = "MyStockGoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    /** 요청을 허용하는 단 하나의 scope — src/platform/googleAuth.ts의 SHEETS_READONLY_SCOPE와 같아야 한다(test/hardening.test.ts가 확인). */
    private static final String ALLOWED_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    /** 권한 창을 띄운 호출 — 한 번에 하나만. */
    private String pendingCallId;

    @Override
    public void load() {
        // load()는 BridgeActivity.onCreate 중에 불린다 — registerForActivityResult는 액티비티가 STARTED 되기 전에 해야 한다.
        consentLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onConsentResult
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        // JS가 준 scope를 그대로 Google에 넘기지 않는다 — 앱이 쓰는 것(시트 읽기) 하나만 허용한다(iOS GoogleAuthPlugin.swift와 같은 규칙).
        // WebView 안 코드가 바뀌어도 이 앱 이름으로 다른 권한의 동의 창을 띄우지 못하게.
        List<Scope> scopes = new ArrayList<>();
        JSArray raw = call.getArray("scopes");
        if (raw == null || raw.length() != 1 || !ALLOWED_SCOPE.equals(raw.optString(0, ""))) {
            call.reject("scopes가 잘못되었습니다.", "INVALID");
            return;
        }
        scopes.add(new Scope(ALLOWED_SCOPE));
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("화면이 없습니다.", "FAILED");
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        Identity.getAuthorizationClient(activity)
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    resolveToken(call, result);
                    return;
                }
                if (!interactive) {
                    JSObject ret = new JSObject();
                    ret.put("needsResolution", true);
                    call.resolve(ret);
                    return;
                }
                PendingIntent pendingIntent = result.getPendingIntent();
                if (pendingIntent == null) {
                    call.reject("Google 권한 창을 열 수 없습니다.", "FAILED");
                    return;
                }
                if (pendingCallId != null) {
                    call.reject("Google 권한 창이 이미 열려 있습니다.", "BUSY");
                    return;
                }
                getBridge().saveCall(call);
                pendingCallId = call.getCallbackId();
                try {
                    consentLauncher.launch(new IntentSenderRequest.Builder(pendingIntent.getIntentSender()).build());
                } catch (RuntimeException e) {
                    pendingCallId = null;
                    getBridge().releaseCall(call);
                    call.reject("Google 권한 창을 열 수 없습니다.", "FAILED");
                }
            })
            .addOnFailureListener(e -> call.reject("Google 권한 요청이 실패했습니다." + statusSuffix(e), "FAILED"));
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        String token = call.getString("token");
        Activity activity = getActivity();
        if (token == null || token.isEmpty() || activity == null) {
            call.reject("지울 토큰이 없습니다.", "INVALID");
            return;
        }
        Identity.getAuthorizationClient(activity)
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnSuccessListener(v -> call.resolve())
            .addOnFailureListener(e -> call.reject("토큰을 지우지 못했습니다." + statusSuffix(e), "FAILED"));
    }

    private void onConsentResult(ActivityResult activityResult) {
        String id = pendingCallId;
        pendingCallId = null;
        PluginCall call = id == null ? null : getBridge().getSavedCall(id);
        // 프로세스가 죽었다 살아난 경우 등 — 기다리는 호출이 없으면 버린다(JS는 다시 부르면 된다).
        if (call == null) return;
        getBridge().releaseCall(call);
        // 결과 코드만 보고 "취소"로 단정하지 않는다 — data가 있으면 먼저 결과를 꺼내 본다(OK가 아니어도 토큰이 있으면 성공,
        // 오류면 Google 상태 코드로 취소와 실패를 가른다). data가 없을 때만 결과 코드로 판단한다.
        Intent data = activityResult.getData();
        if (data == null) {
            if (activityResult.getResultCode() == Activity.RESULT_CANCELED) {
                call.reject("Google 권한 요청을 취소했습니다.", "CANCELED");
            } else {
                call.reject("Google 권한 요청이 실패했습니다. (result " + activityResult.getResultCode() + ")", "FAILED");
            }
            return;
        }
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getContext()).getAuthorizationResultFromIntent(data);
            resolveToken(call, result);
        } catch (ApiException e) {
            if (e.getStatusCode() == CommonStatusCodes.CANCELED) {
                call.reject("Google 권한 요청을 취소했습니다.", "CANCELED");
            } else {
                call.reject("Google 권한 요청이 실패했습니다." + statusSuffix(e), "FAILED");
            }
        }
    }

    private void resolveToken(PluginCall call, AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty()) {
            call.reject("Google 액세스 토큰을 받지 못했습니다.", "FAILED");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", token);
        call.resolve(ret);
    }

    /** 오류 메시지에는 Google 상태 코드 숫자만 붙인다(예외 메시지에 계정 정보가 섞일 수 있어 그대로 넘기지 않는다). */
    private static String statusSuffix(Exception e) {
        if (e instanceof ApiException) return " (" + ((ApiException) e).getStatusCode() + ")";
        return "";
    }
}
