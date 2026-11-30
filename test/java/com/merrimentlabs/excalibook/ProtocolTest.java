// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The shell's message names and limits are the ones in test/protocol.json, which the page's tests also read. */
final class ProtocolTest {
  private ProtocolTest() {}

  public static void theShellsNamesAndLimitsMatchTheSharedList() throws IOException, IllegalAccessException {
    String json = Files.readString(Path.of(System.getProperty("excalibook.root", "."), "test", "protocol.json"));
    String messages = json.substring(json.indexOf("\"messages\""), json.indexOf('}', json.indexOf("\"messages\"")));
    Set<String> shared = new HashSet<>();
    Matcher m = Pattern.compile("\"\\w+\":\\s*\"([^\"]+)\"").matcher(messages);
    while (m.find()) shared.add(m.group(1));
    Set<String> shell = new HashSet<>();
    for (Field f : Protocol.class.getDeclaredFields()) {
      if (Modifier.isStatic(f.getModifiers()) && f.getType() == String.class && !f.getName().equals("CHANNEL")) {
        shell.add((String) f.get(null));
      }
    }
    Check.equal(shared, shell, "message names");
    Check.equal(number(json, "chunkBytes"), (long) Protocol.CHUNK_BYTES, "chunk size");
    Check.equal(number(json, "maxFileBytes"), Protocol.MAX_FILE_BYTES, "file limit");
  }

  private static long number(String json, String key) {
    Matcher m = Pattern.compile("\"" + key + "\":\\s*(\\d+)").matcher(json);
    Check.that(m.find(), key + " in protocol.json");
    return Long.parseLong(m.group(1));
  }
}
