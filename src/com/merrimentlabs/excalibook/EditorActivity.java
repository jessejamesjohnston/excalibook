// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.os.Process;
import android.view.KeyEvent;
import android.view.KeyboardShortcutGroup;
import android.view.KeyboardShortcutInfo;
import android.view.Menu;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.JavaScriptReplyProxy;
import java.util.ArrayList;
import java.util.List;

/**
 * Excalibook's one window: the editor page in a web view, laid out inside the system bars, the
 * caption bar and any cutout, in the canvas's color. It routes Open with and Share to the
 * page, the page's requests to the parts that carry them out, and Back and Escape as the spec's
 * section 7 says.
 */
public final class EditorActivity extends Activity implements Bridge.Handler, Gatekeeper.Outside, PageUi.Window {
  private final Jobs jobs = new Jobs();
  private WindowTint tint;
  private PageHost host;
  private FileInbox inbox;
  private WriteBack writeBack;
  private DrawingFiles drawingFiles;
  private Pickers pickers;
  private NativeDialogs dialogs;
  private Runnable detachHooks;
  private final OnBackInvokedCallback backToPage = this::backToPage;
  private boolean backRegistered;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    tint = new WindowTint(this);
    FrameLayout root = new FrameLayout(this);
    root.setOnApplyWindowInsetsListener((v, insets) -> {
      android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
          | WindowInsets.Type.captionBar());
      v.setPadding(i.left, i.top, i.right, i.bottom);
      return WindowInsets.CONSUMED;
    });
    setContentView(root);
    tint.apply();

    dialogs = new NativeDialogs(this);
    // (The lambdas read host and inbox when a dialog answers, after both exist.)
    drawingFiles = new DrawingFiles(getContentResolver(), jobs, () -> inbox, () -> host.current(),
        Variant.mayWrite(this::hasWriteGrant), this::placeOf, this::inTrash);
    pickers = new Pickers(this, drawingFiles, this::toast);
    host = new PageHost(this, root, new Gatekeeper(getAssets(), this), new PageUi(this, dialogs, pickers), this);
    inbox = new FileInbox(getContentResolver(), jobs, Variant.opener(getContentResolver()),
        Variant.mayWrite(this::hasWriteGrant), this::placeOf, host::current, this::toast);
    writeBack = new WriteBack(getContentResolver(), jobs, host::current, this::inTrash);

    host.load(tint.color());
    // The weekly update check's schedule follows its switch (asks GitHub nothing).
    Updates.syncWithSwitch(this);
    detachHooks = Variant.attach(this, host, inbox);
    // The launch intent's files count once (FileRules.takesLaunchFiles).
    boolean fromHistory = (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
    if (FileRules.takesLaunchFiles(state != null, fromHistory)) inbox.add(filesIn(getIntent()));
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    inbox.add(filesIn(intent));
  }

  /** Every file an Open with or Share intent carries (FileInbox keeps only content: ones); the launcher brings none. */
  private static List<Uri> filesIn(Intent intent) {
    List<Uri> out = new ArrayList<>();
    if (intent == null || intent.getAction() == null) return out;
    switch (intent.getAction()) {
      case Intent.ACTION_VIEW:
      case Intent.ACTION_EDIT:
        out.add(intent.getData());
        break;
      case Intent.ACTION_SEND:
        out.add(intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class));
        break;
      case Intent.ACTION_SEND_MULTIPLE:
        List<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
        if (many != null) out.addAll(many);
        break;
      default:
        break;
    }
    return out;
  }

  private String placeOf(Uri uri) {
    return ProviderFiles.place(getApplicationContext(), uri);
  }

  private boolean inTrash(Uri uri) {
    return ProviderFiles.inTrash(getApplicationContext(), uri);
  }

  private boolean hasWriteGrant(Uri uri) {
    return checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        == PackageManager.PERMISSION_GRANTED;
  }

  @Override
  protected void onResume() {
    super.onResume();
    // Back from Android's notification settings, Settings' updates row shows what is true now.
    Page page = host.current();
    if (page != null) sendUpdateState(page);
  }

  @Override
  protected void onPause() {
    super.onPause();
    // The last sure chance to save before Android may end the process.
    Page page = host.current();
    if (page != null) page.call("flush");
  }

  @Override
  protected void onDestroy() {
    if (detachHooks != null) detachHooks.run();
    Page page = host.current();
    if (page != null) page.view.destroy();
    jobs.shutdown();
    super.onDestroy();
  }

  @Override
  public void onConfigurationChanged(Configuration config) {
    super.onConfigurationChanged(config);
    // Handled in place (the manifest's configChanges); only the text size needs pinning again,
    // and the page's own text told the new font scale.
    Page page = host.current();
    if (page == null) return;
    PageHost.pinTextSize(page.view.getSettings());
    sendTextScale(page);
  }

  /**
   * The system font scale and layout direction, which the page applies to its own UI (Settings,
   * notices, the bar), never to Excalidraw's editor.
   */
  private void sendTextScale(Page page) {
    page.send(Protocol.TEXT_SCALE, "scale", Float.toString(getResources().getConfiguration().fontScale));
    boolean rtl = getResources().getConfiguration().getLayoutDirection() == android.view.View.LAYOUT_DIRECTION_RTL;
    page.send(Protocol.LAYOUT_DIR, "dir", rtl ? "rtl" : "ltr");
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    pickers.onResult(requestCode, resultCode, data);
  }

  /** The app's shortcuts, on the system's shortcuts sheet (Meta+/). */
  @Override
  public void onProvideKeyboardShortcuts(List<KeyboardShortcutGroup> data, Menu menu, int deviceId) {
    // The page handles these keys (web/src/openCommands.ts, windowHooks.ts); listing them here puts
    // them on the system's shortcuts sheet (Meta+/).
    int ctrl = KeyEvent.META_CTRL_ON;
    data.add(new KeyboardShortcutGroup(getString(R.string.shortcuts_group), List.of(
        new KeyboardShortcutInfo(getString(R.string.shortcut_open), KeyEvent.KEYCODE_O, ctrl),
        new KeyboardShortcutInfo(getString(R.string.shortcut_save), KeyEvent.KEYCODE_S, ctrl),
        new KeyboardShortcutInfo(getString(R.string.shortcut_save_as), KeyEvent.KEYCODE_S, ctrl | KeyEvent.META_SHIFT_ON),
        new KeyboardShortcutInfo(getString(R.string.shortcut_settings), KeyEvent.KEYCODE_COMMA, ctrl))));
  }

  /** Escape always goes to the page and is never turned into Back, so it never closes the window. */
  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    if (event.getKeyCode() == KeyEvent.KEYCODE_ESCAPE) {
      getWindow().superDispatchKeyEvent(event);
      return true;
    }
    return super.dispatchKeyEvent(event);
  }

  // Back: while the page has something open, Back closes it; otherwise Android's default applies.

  private void setBackToPage(boolean open) {
    OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
    if (open && !backRegistered) d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backToPage);
    if (!open && backRegistered) d.unregisterOnBackInvokedCallback(backToPage);
    backRegistered = open;
  }

  private void backToPage() {
    Page page = host.current();
    if (page != null) page.call("back");
  }

  // The page's messages (Bridge.Handler), on the main thread.

  @Override
  public void ready(Page page, JavaScriptReplyProxy reply) {
    page.markReady(reply);
    sendTextScale(page);
    setBackToPage(false);
    AppLog.info("page is up", LogValue.of(inbox.waiting()));
    inbox.deliver();
  }

  @Override
  public void overlay(Page page, boolean open) {
    if (page == host.current()) setBackToPage(open);
  }

  @Override
  public void theme(int argb) {
    tint.report(argb);
    Page page = host.current();
    if (page != null) page.view.setBackgroundColor(argb);
  }

  @Override
  public void ask(Page page, String id, String title, String body, String yes, String no) {
    dialogs.ask(title, body, yes, no, answer -> {
      if (page == host.current()) page.send(Protocol.ASK_DONE, "id", id, "yes", Boolean.toString(answer));
    });
  }

  @Override
  public void writeback(Page page, String token, long size, String expect) {
    writeBack.begin(page, token, size, expect);
  }

  @Override
  public void writebackBytes(Page page, byte[] bytes) {
    writeBack.chunk(page, bytes);
  }

  @Override
  public void writebackEnd(Page page, String token) {
    writeBack.end(page, token);
  }

  @Override
  public void pickOpen(Page page, String id) {
    pickers.pageOpen(page, id);
  }

  @Override
  public void pickSave(Page page, String id, String name) {
    pickers.pageSave(page, id, name);
  }

  @Override
  public void resume(Page page, String id, String uri) {
    drawingFiles.resume(page, id, uri);
  }

  @Override
  public void checkFile(Page page, String id, String token) {
    writeBack.check(page, id, token);
  }

  @Override
  public void openLink(Page page, String url) {
    if (page == host.current()) openLink(url);
  }

  // The update check (Settings, About). The page only asks: the request,
  // the schedule and the release page's address are all the shell's.

  private static final int ASK_NOTIFICATIONS = 4302;
  private boolean checking;

  @Override
  public void updateCheck(Page page) {
    // Once per press: a second press while a check runs does nothing.
    if (page != host.current() || checking) return;
    checking = true;
    String installed = Updates.installedVersion(this);
    new Thread(() -> {
      UpdateCheck.Result r = Updates.logged(UpdateCheck.network().check(installed));
      runOnUiThread(() -> {
        checking = false;
        page.send(Protocol.UPDATE_RESULT, "outcome", outcomeName(r.outcome()), "version", r.version(),
            "shortMs", Long.toString(barTimeout(6000, false)), "longMs", Long.toString(barTimeout(10000, true)));
      });
    }, "excalibook-update-check").start();
  }

  /**
   * How long the page's message bar shows: Android's recommended time (the person's "time to take
   * action" setting) for a bar of text with a Close icon, and controls when it has an action.
   */
  private long barTimeout(int base, boolean controls) {
    android.view.accessibility.AccessibilityManager am = getSystemService(android.view.accessibility.AccessibilityManager.class);
    int flags = android.view.accessibility.AccessibilityManager.FLAG_CONTENT_TEXT
        | android.view.accessibility.AccessibilityManager.FLAG_CONTENT_ICONS
        | (controls ? android.view.accessibility.AccessibilityManager.FLAG_CONTENT_CONTROLS : 0);
    return am == null ? base : am.getRecommendedTimeoutMillis(base, flags);
  }

  private static String outcomeName(UpdateCheck.Outcome o) {
    switch (o) {
      case AVAILABLE:
        return "available";
      case UP_TO_DATE:
        return "latest";
      case NO_RELEASE:
        return "none";
      case OFFLINE:
        return "offline";
      case FAILED:
      default:
        return "failed";
    }
  }

  @Override
  public void updateWeekly(Page page, boolean on) {
    if (page != host.current()) return;
    Updates.setWeekly(this, on);
    sendUpdateState(page);
  }

  @Override
  public void updateQuery(Page page) {
    if (page == host.current()) sendUpdateState(page);
  }

  private void sendUpdateState(Page page) {
    UpdateRules.Notifications n = Updates.notifications(this);
    page.send(Protocol.UPDATE_STATE, "weekly", Boolean.toString(Updates.weekly(this)),
        "notifications", n.name().toLowerCase(java.util.Locale.ROOT), "askOwed", Boolean.toString(Updates.askOwed(this, n)));
  }

  /** Android's question, only after the page showed its sentence and the person chose Continue. */
  @Override
  public void notifyAsk(Page page) {
    if (page != host.current()) return;
    Updates.recordAnswered(this);
    if (Updates.notifications(this) != UpdateRules.Notifications.ASK) {
      sendUpdateState(page);
      return;
    }
    Updates.recordAsked(this);
    requestPermissions(new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
  }

  /** "Not now" on the page's sentence: it isn't shown again until the switch is turned on again. */
  @Override
  public void notifyNotNow(Page page) {
    if (page != host.current()) return;
    Updates.recordAnswered(this);
    sendUpdateState(page);
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
    super.onRequestPermissionsResult(requestCode, permissions, results);
    if (requestCode != ASK_NOTIFICATIONS) return;
    Updates.recordAnswer(this, results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
    Page page = host.current();
    if (page != null) sendUpdateState(page);
  }

  @Override
  public void notifySettings(Page page) {
    if (page != host.current()) return;
    try {
      startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
    } catch (ActivityNotFoundException e) {
      AppLog.warn("no notification settings screen");
    }
  }

  @Override
  public void releaseOpen(Page page) {
    if (page == host.current()) openLink(UpdateCheck.RELEASES_PAGE);
  }

  // Links and the renderer (Gatekeeper.Outside).

  /**
   * Opens a link by the shell's own check of its raw text (Routes.outbound): a web link in a new
   * tab of the default browser (never in another app that claims the site), a mail link, reduced
   * to its address, subject and body, in the mail app. Anything else is refused, and said so.
   */
  @Override
  public void openLink(String raw) {
    Routes.Outbound decision = Routes.outbound(raw);
    if (!decision.open()) {
      refusedLink(raw);
      return;
    }
    Uri uri = Uri.parse(decision.url());
    Intent view = decision.browser() ? Links.browserIntent(this, decision.url())
        : new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
    LogValue where = LogText.target(uri.getScheme(), uri.getHost());
    try {
      startActivity(view);
      AppLog.info("opened a link outside", where);
    } catch (ActivityNotFoundException e) {
      AppLog.warn("no app opens a link", where);
      toast(R.string.link_no_handler, null);
    }
  }

  /** A link that won't be opened: logged by its scheme and host kind, and said once. */
  @Override
  public void refusedLink(String raw) {
    Uri uri = Uri.parse(raw == null ? "" : raw);
    AppLog.warn("refused a link", LogText.target(uri.getScheme(), uri.getHost()));
    toast(R.string.link_refused, null);
  }

  @Override
  public void rendererGone(WebView view, boolean crashed) {
    Page page = host.current();
    if (page == null || page.view != view) return;
    AppLog.warn("page renderer ended; reloading", LogValue.of(crashed));
    pickers.forget(view);
    setBackToPage(false);
    host.load(tint.color());
    dialogs.dropQuestion();
    toast(R.string.page_reloaded, null);
  }

  // The window (PageUi.Window).

  @Override
  public void showTitle(String title) {
    tint.label(title);
  }

  @Override
  public boolean consoleToLog() {
    return Variant.consoleToLog(this);
  }

  /** A long toast with one of the shell's strings, and a file name for those that take one. */
  void toast(int resource, String name) {
    String text = name == null ? getString(resource) : getString(resource, name);
    Toast.makeText(this, text, Toast.LENGTH_LONG).show();
  }
}
