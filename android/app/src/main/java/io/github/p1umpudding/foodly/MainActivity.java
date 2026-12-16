package io.github.p1umpudding.foodly;

import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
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
