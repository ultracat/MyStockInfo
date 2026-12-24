package io.github.ultracat.mystock;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * 앱 잠금(기기 인증)과 화면 가리기(FLAG_SECURE) — Android 기본 API만 쓰는 앱 안 플러그인(새 의존성 없음).
 * - 화면 가리기: 창에 FLAG_SECURE — 최근 앱 미리보기·화면 캡처·녹화·화면 공유에 앱 내용이 나오지 않는다. 기본 켜짐, 끄면 플래그를 내린다.
 *   MainActivity.onCreate가 웹 화면을 만들기 전에 applyScreenSecurity를 부른다(첫 화면부터 적용).
 * - 기기 인증: Android 10(API 29)부터 프레임워크 BiometricPrompt(지문·얼굴 + 기기 PIN·패턴·암호),
 *   Android 8~9(API 26~28)는 KeyguardManager의 기기 암호 확인 화면. API 28의 BiometricPrompt에는 기기 암호로 넘어가는 길이 없어 쓰지 않는다.
 * - 설정은 SharedPreferences(앱 전용, 백업 꺼짐)에 둔다. 값에 비밀은 없다.
 * - 뒤에 가 있던 시간은 부팅 뒤 흐른 시간(elapsedRealtime, 기기 시계와 무관)으로 잰다. 인증 화면 때문에 생긴 정지는 세지 않는다.
 * 노트: mobile/notes/모바일-골격.md "앱 잠금·화면 가리기"
 */
@CapacitorPlugin(name = "MyStockAppLock")
public class AppLockPlugin extends Plugin {

    private static final String PREFS = "mystock_app_lock";
    private static final String KEY_HIDE_SCREEN = "hideScreen";
    private static final String KEY_LOCK_ENABLED = "lockEnabled";
    private static final String KEY_LOCK_AFTER = "lockAfterSeconds";
    private static final int DEFAULT_LOCK_AFTER = 30;
    private static final String DEFAULT_REASON = "MyStock";

    private ActivityResultLauncher<Intent> credentialLauncher;
    /** 기기 암호 확인 화면(API 26~28)을 띄운 호출과 성공했을 때 할 일 — 한 번에 하나만. */
    private String pendingCallId;
    private Runnable pendingSuccess;
    /** 기기 인증 창이 떠 있다 — 그 때문에 액티비티가 멈춰도 "뒤로 갔다"로 세지 않는다. */
    private volatile boolean authenticating = false;
    /** awayStart·stopped를 지킨다 — 생명주기는 메인 스레드, 플러그인 호출은 다른 스레드. */
    private final Object awayLock = new Object();
    /** 아직 꺼내 가지 않은 외출 중 가장 이른 것이 시작된 시각(elapsedRealtime ms). 없으면 -1. */
    private long awayStart = -1;
    /** 지금 뒤에 있다(onStop ~ onStart). */
    private boolean stopped = false;
    /** awayStart가 onStop이 아니라 인증 성공 때 적힌 것이다(authSucceeded). */
    private boolean stampedByAuth = false;
    /** 인증에 성공하고 이 안에 돌아왔으면 외출이 아니라 인증 화면이 닫힌 것으로 본다. */
    private static final long AUTH_RETURN_GRACE_MS = 2000;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** 화면 가리기 설정대로 창 플래그를 맞춘다. 설정이 없으면 켠다(기본값). UI 스레드에서 부른다. */
    static void applyScreenSecurity(Activity activity) {
        boolean hide = prefs(activity).getBoolean(KEY_HIDE_SCREEN, true);
        if (hide) {
            activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @Override
    public void load() {
        // load()는 BridgeActivity.onCreate 중에 불린다 — registerForActivityResult는 액티비티가 STARTED 되기 전에 해야 한다.
        credentialLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            this::onCredentialResult
        );
    }

    // 뒤로 간 시각은 JS가 꺼내 갈 때(takeAway)와 인증에 성공했을 때만 지운다. pause에서 지우거나 stop마다 덮어쓰면, 돌아왔다가 JS의
    // 꺼내기가 닿기 전에 다시 나갔을 때 앞의 긴 외출이 사라져 잠기지 않는다(2026-12-25 리뷰).

    @Override
    protected void handleOnStart() {
        synchronized (awayLock) {
            stopped = false;
        }
    }

    @Override
    protected void handleOnStop() {
        synchronized (awayLock) {
            stopped = true;
            if (authenticating) return;
            // 진짜 외출 — 인증 직후라고 봐주지 않는다.
            stampedByAuth = false;
            if (awayStart < 0) awayStart = SystemClock.elapsedRealtime();
        }
    }

    /**
     * 인증에 성공했다 — 그 전의 외출은 끝난 일이다(방금 켠 잠금이나 "즉시"가 옛 시각으로 다시 잠그지 않게).
     * 성공한 순간 나갔으면(인증 중의 stop은 세지 않았다) 지금부터 센다 — 안 그러면 한참 뒤에 돌아와도 묻지 않는다.
     * Android 10(API 29) 이하는 빼 둔다: 기기 암호 화면이 다른 액티비티라 우리 앱이 멈춘 채 성공이 올 수 있어, 세면 "즉시"가 끝없이 다시 묻는다.
     * 11 이상에서도 그 화면을 액티비티로 띄우는 기기가 있을 수 있어, 곧바로 돌아온 것은 takeAway가 외출로 치지 않는다(AUTH_RETURN_GRACE_MS).
     */
    private void authSucceeded(Runnable onSuccess) {
        synchronized (awayLock) {
            stampedByAuth = stopped && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
            awayStart = stampedByAuth ? SystemClock.elapsedRealtime() : -1;
        }
        onSuccess.run();
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        call.resolve(settings());
    }

    @PluginMethod
    public void setHideScreen(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        Activity activity = getActivity();
        if (enabled == null || activity == null) {
            call.reject("값이 잘못되었습니다.", "INVALID");
            return;
        }
        // commit(동기) — 저장이 끝난 뒤에 플래그를 맞추고 답한다.
        if (!prefs(getContext()).edit().putBoolean(KEY_HIDE_SCREEN, enabled).commit()) {
            call.reject("설정을 저장하지 못했습니다.", "FAILED");
            return;
        }
        activity.runOnUiThread(() -> {
            applyScreenSecurity(activity);
            call.resolve();
        });
    }

    @PluginMethod
    public void enableLock(PluginCall call) {
        final int after = normalizeAfter(call.getInt("afterSeconds", DEFAULT_LOCK_AFTER));
        // 기기 인증에 성공해야만 켠다 — 기기 잠금이 없으면 runAuth가 NO_DEVICE_LOCK으로 거부한다.
        runAuth(call, () -> {
            boolean saved = prefs(getContext()).edit().putBoolean(KEY_LOCK_ENABLED, true).putInt(KEY_LOCK_AFTER, after).commit();
            if (saved) {
                call.resolve();
            } else {
                call.reject("설정을 저장하지 못했습니다.", "FAILED");
            }
        });
    }

    @PluginMethod
    public void disableLock(PluginCall call) {
        if (prefs(getContext()).edit().putBoolean(KEY_LOCK_ENABLED, false).commit()) {
            call.resolve();
        } else {
            call.reject("설정을 저장하지 못했습니다.", "FAILED");
        }
    }

    @PluginMethod
    public void setLockAfter(PluginCall call) {
        Integer seconds = call.getInt("seconds");
        if (seconds == null || normalizeAfter(seconds) != seconds) {
            call.reject("값이 잘못되었습니다.", "INVALID");
            return;
        }
        if (prefs(getContext()).edit().putInt(KEY_LOCK_AFTER, seconds).commit()) {
            call.resolve();
        } else {
            call.reject("설정을 저장하지 못했습니다.", "FAILED");
        }
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        runAuth(call, () -> call.resolve());
    }

    @PluginMethod
    public void takeAway(PluginCall call) {
        final long now = SystemClock.elapsedRealtime();
        final long start;
        final boolean returning;
        synchronized (awayLock) {
            start = awayStart;
            // 다시 나간 뒤에 늦게 닿은 호출이면 지우지 않는다 — 지우면 지금 이어지는 외출의 시작이 사라진다.
            if (!stopped) awayStart = -1;
            returning = stampedByAuth && start >= 0 && now - start < AUTH_RETURN_GRACE_MS;
            if (!stopped) stampedByAuth = false;
        }
        JSObject ret = new JSObject();
        if (start < 0 || returning) {
            ret.put("awayMs", JSONObject.NULL);
        } else {
            ret.put("awayMs", Math.max(0L, now - start));
        }
        call.resolve(ret);
    }

    private JSObject settings() {
        SharedPreferences p = prefs(getContext());
        JSObject ret = new JSObject();
        ret.put("lockEnabled", p.getBoolean(KEY_LOCK_ENABLED, false));
        ret.put("lockAfterSeconds", normalizeAfter(p.getInt(KEY_LOCK_AFTER, DEFAULT_LOCK_AFTER)));
        ret.put("hideScreen", p.getBoolean(KEY_HIDE_SCREEN, true));
        return ret;
    }

    /** 즉시(0)·30초·5분만 — 그 밖의 값은 기본값(src/view/appLock.ts LOCK_AFTER_OPTIONS와 같아야 한다). */
    private static int normalizeAfter(Integer seconds) {
        if (seconds == null) return DEFAULT_LOCK_AFTER;
        return (seconds == 0 || seconds == 30 || seconds == 300) ? seconds : DEFAULT_LOCK_AFTER;
    }

    private void runAuth(PluginCall call, Runnable onSuccess) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("화면이 없습니다.", "FAILED");
            return;
        }
        KeyguardManager keyguard = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            call.reject("기기에 화면 잠금이 없습니다.", "NO_DEVICE_LOCK");
            return;
        }
        String reason = call.getString("reason", DEFAULT_REASON);
        final String title = (reason == null || reason.isEmpty()) ? DEFAULT_REASON : reason;
        activity.runOnUiThread(() -> {
            if (authenticating) {
                call.reject("기기 인증 창이 이미 열려 있습니다.", "BUSY");
                return;
            }
            authenticating = true;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    promptBiometric(activity, call, title, onSuccess);
                } else {
                    promptCredential(keyguard, call, title, onSuccess);
                }
            } catch (RuntimeException e) {
                authenticating = false;
                pendingCallId = null;
                pendingSuccess = null;
                getBridge().releaseCall(call);
                call.reject("기기 인증을 시작하지 못했습니다.", "FAILED");
            }
        });
    }

    /** Android 10+ — 지문·얼굴(강한 생체 인증) 또는 기기 PIN·패턴·암호. 기기 암호를 허용하면 취소 버튼은 시스템이 만든다. */
    @RequiresApi(Build.VERSION_CODES.Q)
    @SuppressWarnings("deprecation")
    private void promptBiometric(Activity activity, PluginCall call, String title, Runnable onSuccess) {
        BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity).setTitle(title);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            builder.setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            );
        } else {
            builder.setDeviceCredentialAllowed(true);
        }
        builder.build().authenticate(new CancellationSignal(), activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                authenticating = false;
                authSucceeded(onSuccess);
            }

            @Override
            public void onAuthenticationError(int errorCode, CharSequence errString) {
                authenticating = false;
                // 시스템 오류 문구는 싣지 않는다(코드만).
                if (errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) {
                    call.reject("기기 인증을 취소했습니다.", "CANCELED");
                } else if (errorCode == BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL) {
                    call.reject("기기에 화면 잠금이 없습니다.", "NO_DEVICE_LOCK");
                } else {
                    call.reject("기기 인증을 하지 못했습니다. (" + errorCode + ")", "FAILED");
                }
            }
            // onAuthenticationFailed(지문이 맞지 않음)는 창이 그대로 떠 있으므로 아무것도 하지 않는다.
        });
    }

    /** Android 8~9 — 기기 암호 확인 화면(지문을 등록해 두었으면 시스템이 그 화면에서 지문도 받는다). */
    @SuppressWarnings("deprecation")
    private void promptCredential(KeyguardManager keyguard, PluginCall call, String title, Runnable onSuccess) {
        Intent intent = keyguard.createConfirmDeviceCredentialIntent(title, null);
        if (intent == null) {
            authenticating = false;
            call.reject("기기에 화면 잠금이 없습니다.", "NO_DEVICE_LOCK");
            return;
        }
        getBridge().saveCall(call);
        pendingCallId = call.getCallbackId();
        pendingSuccess = onSuccess;
        credentialLauncher.launch(intent);
    }

    private void onCredentialResult(ActivityResult result) {
        String id = pendingCallId;
        Runnable onSuccess = pendingSuccess;
        pendingCallId = null;
        pendingSuccess = null;
        authenticating = false;
        PluginCall call = id == null ? null : getBridge().getSavedCall(id);
        // 프로세스가 죽었다 살아난 경우 등 — 기다리는 호출이 없으면 버린다(앱은 잠긴 채 다시 시작한다).
        if (call == null) return;
        getBridge().releaseCall(call);
        if (result.getResultCode() == Activity.RESULT_OK && onSuccess != null) {
            authSucceeded(onSuccess);
        } else {
            call.reject("기기 인증을 취소했습니다.", "CANCELED");
        }
    }
}
