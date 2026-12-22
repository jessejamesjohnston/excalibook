// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Runs every JVM test: each public static no-argument method of the classes below is one test,
 * named for what it specifies. Exits non-zero on the first failure in each class.
 */
public final class RunTests {
  private RunTests() {}

  private static final List<Class<?>> TESTS = List.of(RoutesTest.class, LogTextTest.class, LogCallScanTest.class,
      ProtocolTest.class, CanvasColorTest.class, FileRulesTest.class,
      DrawingFileRulesTest.class, SaveWriteTest.class, UpdateCheckTest.class, UpdateRulesTest.class, OfflineTest.class, JobsTest.class);

  public static void main(String[] args) {
    int failures = 0;
    int tests = 0;
    for (Class<?> c : TESTS) {
      Method[] methods = c.getDeclaredMethods();
      Arrays.sort(methods, Comparator.comparing(Method::getName));
      for (Method m : methods) {
        if (!Modifier.isStatic(m.getModifiers()) || !Modifier.isPublic(m.getModifiers()) || m.getParameterCount() != 0) {
          continue;
        }
        tests++;
        try {
          m.invoke(null);
        } catch (InvocationTargetException e) {
          failures++;
          System.out.println("FAIL " + c.getSimpleName() + "." + m.getName() + ": " + e.getCause());
        } catch (ReflectiveOperationException e) {
          failures++;
          System.out.println("FAIL " + c.getSimpleName() + "." + m.getName() + ": " + e);
        }
      }
    }
    System.out.println("JVM tests: " + tests + " tests, " + Check.cases + " cases, " + failures + " failed");
    if (failures > 0) System.exit(1);
  }
}
