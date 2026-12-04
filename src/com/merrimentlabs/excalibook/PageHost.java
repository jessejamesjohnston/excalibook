// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.view.ViewGroup;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Set;

/**
 * Makes the web view that shows the page, with what the page may and may not do (spec section
 * 2.6), and replaces it with a fresh one when its renderer ends (section 9).
 */
final class PageHost {
  private final Activity activity;
  private final ViewGroup container;
  private final Gatekeeper gatekeeper;
  private final PageUi ui;
  private final Bridge.Handler handler;
  private Page current;

  PageHost(Activity activity, ViewGroup container, Gatekeeper gatekeeper, PageUi ui, Bridge.Handler handler) {
    this.activity = activity;
    this.container = container;
    this.gatekeeper = gatekeeper;
    this.ui = ui;
    this.handler = handler;
  }

  /** The page now in the window, or null before the first one. */
  Page current() {
    return current;
  }

  /** Puts a new page in the window, dropping the old one and everything it held. */
  void load(int background) {
    if (current != null) {
      WebView old = current.view;
      container.removeView(old);
      old.destroy();
    }
    WebView view = new WebView(activity);
    view.setBackgroundColor(background);
    configure(view.getSettings());
    view.setWebViewClient(gatekeeper);
    view.setWebChromeClient(ui);
    Page page = new Page(view);
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) {
      AppLog.warn("this web view lacks the message channel; files can't reach the page");
    } else {
      WebViewCompat.addWebMessageListener(view, Protocol.CHANNEL, Set.of(Routes.ORIGIN), new Bridge(page, handler));
    }
    // Before any page script: the WebRTC, WebSocket, EventSource and beacon entry points go
    // (PageGuards). The policy header still limits connections where this isn't supported.
    String guards = guardsScript();
    if (guards != null && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      WebViewCompat.addDocumentStartJavaScript(view, guards, Set.of(Routes.ORIGIN));
    } else {
      AppLog.warn("this web view can't run a script at document start; the page keeps its WebRTC entry points");
    }
    container.addView(view, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT));
    current = page;
    view.loadUrl(Routes.ORIGIN + "/");
    view.requestFocus();
  }

  /** The document-start script from the assets, read once; null (and logged) if it can't be read. */
  private String guardsScript() {
    if (guards == null) {
      try (java.io.InputStream in = activity.getAssets().open(PageGuards.SCRIPT_ASSET)) {
        guards = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
      } catch (java.io.IOException e) {
        AppLog.warn("couldn't read the page's document-start script", LogText.error(e));
      }
    }
    return guards;
  }

  private String guards;

  /**
   * JavaScript is on: the page is the app's own code, served from the APK and nowhere else.
   * Network loads are blocked: the app holds INTERNET only for the shell's update check
   * (UpdateCheck), and the page stays offline. Every request still passes the Gatekeeper first,
   * which serves the app's files and answers anything else 403; the block makes a load it doesn't
   * see fail too. The web view's service worker gets the same settings.
   */
  private static void configure(WebSettings s) {
    s.setBlockNetworkLoads(true);
    ServiceWorkerWebSettings worker = ServiceWorkerController.getInstance().getServiceWorkerWebSettings();
    worker.setBlockNetworkLoads(true);
    worker.setAllowFileAccess(false);
    worker.setAllowContentAccess(false);
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setSupportMultipleWindows(false);
    s.setJavaScriptCanOpenWindowsAutomatically(false);
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setDisplayZoomControls(false);
    s.setAlgorithmicDarkeningAllowed(false);
    s.setGeolocationEnabled(false);
    s.setMediaPlaybackRequiresUserGesture(true);
    pinTextSize(s);
  }

  /**
   * Keeps the system font size from scaling Excalidraw's text: its toolbar and hints are
   * fixed-size and overlap at 200% (the README states the exception). The app's own text follows
   * the font size instead through text.scale (EditorActivity.sendTextScale). Called again after
   * every configuration change, since the font size can change while the window stays.
   */
  static void pinTextSize(WebSettings s) {
    s.setTextZoom(100);
  }
}
