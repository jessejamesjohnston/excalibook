// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

/**
 * Unguessable tokens for files the page may save back to (spec section 8). Each token is 128
 * bits from a cryptographically secure source. A save back names a file only by its token: the
 * page also keeps the file's address with the drawing, to ask for write access again after a
 * restart (spec 8.13), but an address alone writes nothing. One table belongs to one page and is
 * dropped with it.
 */
final class TokenTable<T> {
  private static final SecureRandom RANDOM = new SecureRandom();
  private final Map<String, T> files = new HashMap<>();

  /** A new token for {@code file}. */
  String add(T file) {
    byte[] bits = new byte[16];
    String token;
    do {
      RANDOM.nextBytes(bits);
      token = Base64.getUrlEncoder().withoutPadding().encodeToString(bits);
    } while (files.containsKey(token));
    files.put(token, file);
    return token;
  }

  /** The file behind a token, or null for a token this table didn't give out (or forgot). */
  T get(String token) {
    return token == null ? null : files.get(token);
  }

  /** Forgets one token. */
  void forget(String token) {
    if (token != null) files.remove(token);
  }
}
