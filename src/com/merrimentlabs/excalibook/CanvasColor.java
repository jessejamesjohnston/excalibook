// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

/** The canvas color the page reports, parsed and judged for the bars' icons (spec section 3). */
final class CanvasColor {
  private CanvasColor() {}

  /** The canvas color in light mode before the page has reported one. */
  static final int LIGHT_DEFAULT = 0xFFFFFFFF;
  /** The canvas color in dark mode before the page has reported one (Excalidraw's dark canvas). */
  static final int DARK_DEFAULT = 0xFF121212;

  /** An opaque ARGB color from {@code #rrggbb} (either case), or null when it isn't one. */
  static Integer parse(String text) {
    if (text == null || text.length() != 7 || text.charAt(0) != '#') return null;
    int rgb = 0;
    for (int i = 1; i < 7; i++) {
      int digit = Character.digit(text.charAt(i), 16);
      if (digit < 0) return null;
      rgb = (rgb << 4) | digit;
    }
    return 0xFF000000 | rgb;
  }

  /** The color's relative luminance, 0 (black) to 1 (white), as WCAG defines it for sRGB. */
  static double luminance(int argb) {
    return 0.2126 * channel(argb >> 16) + 0.7152 * channel(argb >> 8) + 0.0722 * channel(argb);
  }

  /** Whether icons drawn over this color should be dark: its luminance is at least 0.5. */
  static boolean wantsDarkIcons(int argb) {
    return luminance(argb) >= 0.5;
  }

  private static double channel(int value) {
    double c = (value & 0xFF) / 255.0;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
}
