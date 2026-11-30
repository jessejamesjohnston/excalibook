// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.List;

/** Spec section 3: the page's color is used only when it is a color, and bar icons stay readable over it. */
final class CanvasColorTest {
  private CanvasColorTest() {}

  public static void onlyRrggbbIsAColor() {
    Check.equal(0xFF121212, CanvasColor.parse("#121212"), "dark canvas");
    Check.equal(0xFFFFFFFF, CanvasColor.parse("#FFFFFF"), "upper case");
    Check.equal(0xFFFFEC99, CanvasColor.parse("#ffec99"), "lower case");
    for (String bad : List.of("", "#fff", "121212", "#12121", "#1212123", "#12121g", "red", "rgb(0,0,0)", " #121212")) {
      Check.equal(null, CanvasColor.parse(bad), "refuses " + bad);
    }
    Check.equal(null, CanvasColor.parse(null), "refuses null");
  }

  public static void iconsAreDarkOnLightColorsAndLightOnDarkOnes() {
    for (String light : List.of("#ffffff", "#f8f9fa", "#fff9db", "#ebfbee", "#e7f5ff", "#ffc9c9")) {
      Check.that(CanvasColor.wantsDarkIcons(CanvasColor.parse(light)), light + " gets dark icons");
    }
    for (String dark : List.of("#121212", "#000000", "#1e1e1e", "#343a40", "#6965db", "#c92a2a")) {
      Check.that(!CanvasColor.wantsDarkIcons(CanvasColor.parse(dark)), dark + " gets light icons");
    }
  }

  public static void theLineIsARelativeLuminanceOfOneHalf() {
    Check.that(Math.abs(CanvasColor.luminance(0xFFFFFFFF) - 1.0) < 1e-9, "white is 1");
    Check.that(CanvasColor.luminance(0xFF000000) < 1e-9, "black is 0");
    Check.that(CanvasColor.wantsDarkIcons(0xFFBCBCBC), "#bcbcbc (0.50) is light");
    Check.that(!CanvasColor.wantsDarkIcons(0xFFBBBBBB), "#bbbbbb (0.49) is dark");
  }
}
