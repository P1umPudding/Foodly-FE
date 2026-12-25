package io.github.p1umpudding.foodly;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // „Teilen an Foodly“ (#645) and timer notifications (#656). Before super.onCreate: the bridge loads its plugins
        // there. A share or a notification tap in the launch intent of an activity rebuilt after the process died was
        // handled before; Android only hands it over again.
        registerPlugin(ShareTargetPlugin.class);
        registerPlugin(TimerNotificationsPlugin.class);
        registerPlugin(OnDeviceSpeechPlugin.class);
        String action = getIntent().getAction();
        if (savedInstanceState != null && (Intent.ACTION_SEND.equals(action) || TimerNotifications.ACTION_OPEN.equals(action))) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        super.onCreate(savedInstanceState);
        // Android 12+ stretches the whole WebView when the page is dragged past its top or bottom, so the sticky
        // header and the fixed tab bar moved with it (#564). The CSS overscroll-behavior in styles.css covers the
        // browser; this turns the WebView's own effect off. iOS: Capacitor already sets scrollView.bounces = false.
        // No bridge when the device has no usable WebView: Capacitor then shows its own notice instead of crashing.
        if (bridge != null) {
            bridge.getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
        }
    }
}
