// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.Browser;

/**
 * The one place a web link becomes an intent, so every link opens the same way: a new tab of the
 * default browser, never another app that claims the site. EditorActivity opens links with it, and the
 * update notification's tap is built from it.
 */
final class Links {
  private Links() {}

  /** An intent that opens {@code url} in a new tab of the default browser. */
  static Intent browserIntent(Context context, String url) {
    Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
    String browser = defaultBrowser(context);
    if (browser != null) view.setPackage(browser);
    view.putExtra(Browser.EXTRA_CREATE_NEW_TAB, true);
    return view;
  }

  /**
   * The default browser's package: the app that opens a plain https link with no site in it
   * (apps that claim a site's links name their sites, so only browsers answer), or null when the
   * person hasn't chosen one (Android would ask) or none is installed.
   */
  private static String defaultBrowser(Context context) {
    Intent plain = new Intent(Intent.ACTION_VIEW, Uri.parse("https://")).addCategory(Intent.CATEGORY_BROWSABLE);
    ResolveInfo r = context.getPackageManager().resolveActivity(plain, PackageManager.MATCH_DEFAULT_ONLY);
    if (r == null || r.activityInfo == null) return null;
    String pkg = r.activityInfo.packageName;
    return "android".equals(pkg) ? null : pkg;
  }
}
