package com.manpai.atvt;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.manpai.atvt.plugins.NativeFilesPlugin;
import com.manpai.atvt.plugins.NativePrintPlugin;
import com.manpai.atvt.plugins.SecureSessionPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        try {
            WebView.enableSlowWholeDocumentDraw();
        } catch (Throwable ignored) {}
        registerPlugin(NativeFilesPlugin.class);
        registerPlugin(NativePrintPlugin.class);
        registerPlugin(SecureSessionPlugin.class);
        super.onCreate(savedInstanceState);
        configureWebViewDefaults();
    }

    @Override
    public void onResume() {
        super.onResume();
        configureWebViewDefaults();
    }

    @Override
    public void onPause() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        super.onPause();
    }

    @Override
    public void onStop() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        super.onStop();
    }

    private void configureWebViewDefaults() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                WebSettings settings = webView.getSettings();
                if (settings != null) {
                    if (settings.getTextZoom() != 100) {
                        settings.setTextZoom(100);
                    }
                    settings.setDomStorageEnabled(true);
                    settings.setDatabaseEnabled(true);
                    settings.setAllowFileAccess(true);
                    settings.setAllowContentAccess(true);
                    settings.setDisplayZoomControls(false);
                }
            }
        } catch (Throwable ignored) {}
    }
}
