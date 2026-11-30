// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
import android.view.WindowInsetsController;

/**
 * The window in the canvas's color (spec section 3): its background, the area behind the system
 * bars and the caption bar, and the task's color in recents. Bar icons are dark over light colors
 * and light over dark ones. The color is kept, so the next launch opens in it.
 */
final class WindowTint {
  private static final String PREFS = "window";
  private static final String KEY = "canvas-color";
  private final Activity activity;
  private final SharedPreferences prefs;
  private int color;
  private String label;

  WindowTint(Activity activity) {
    this.activity = activity;
    this.prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    boolean night = (activity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
        == Configuration.UI_MODE_NIGHT_YES;
    int fallback = night ? CanvasColor.DARK_DEFAULT : CanvasColor.LIGHT_DEFAULT;
    this.color = prefs.contains(KEY) ? prefs.getInt(KEY, fallback) : fallback;
  }

  /** The color the window shows now. */
  int color() {
    return color;
  }

  /** A color the page reported; kept for the next launch. */
  void report(int argb) {
    if (argb == color && prefs.contains(KEY)) return;
    color = argb;
    prefs.edit().putInt(KEY, argb).apply();
    apply();
    // Android draws the next launch's splash screen before any app code runs; it remembers this
    // choice, so the window opens light or dark as the canvas last was.
    activity.getSplashScreen().setSplashScreenTheme(CanvasColor.wantsDarkIcons(argb)
        ? R.style.Theme_Excalibook_LightCanvas : R.style.Theme_Excalibook_DarkCanvas);
  }

  /** The window's and task's title (the page's title). */
  void label(String title) {
    label = title;
    activity.setTitle(title);
    apply();
  }

  /** Applies the current color to the window, its bars and the task. */
  void apply() {
    activity.getWindow().setBackgroundDrawable(new ColorDrawable(color));
    View decor = activity.getWindow().getDecorView();
    decor.setBackgroundColor(color);
    WindowInsetsController bars = decor.getWindowInsetsController();
    if (bars != null) {
      int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
          | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
          | WindowInsetsController.APPEARANCE_LIGHT_CAPTION_BARS;
      bars.setSystemBarsAppearance(CanvasColor.wantsDarkIcons(color) ? light : 0, light);
      // The caption bar draws no background of its own, so the window's color shows through.
      bars.setSystemBarsAppearance(WindowInsetsController.APPEARANCE_TRANSPARENT_CAPTION_BAR_BACKGROUND,
          WindowInsetsController.APPEARANCE_TRANSPARENT_CAPTION_BAR_BACKGROUND);
    }
    activity.setTaskDescription(new ActivityManager.TaskDescription.Builder()
        .setPrimaryColor(color).setBackgroundColor(color).setStatusBarColor(color).setNavigationBarColor(color)
        .setLabel(label).build());
  }
}
