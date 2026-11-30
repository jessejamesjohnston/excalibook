#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Drives Excalibook's page over Chrome DevTools, from a debug build on a device or emulator.

  devtools.py eval "<expression>"     prints the expression's value (promises are awaited)
  devtools.py shot FILE.png           a screenshot of the page (the canvas itself is GPU-drawn
                                      and doesn't show; adb's screencap does)

A debug build turns WebView debugging on, which opens a socket named
webview_devtools_remote_<pid> on the device. adb forwards it to a local port; the page's target
is found in the port's /json/list, and the protocol runs over a WebSocket to it. The WebSocket
framing is in tools/wsframe.py (tested by tools/test_wsframe.py). Set ANDROID_SERIAL to pick the
device.
"""
import base64
import itertools
import json
import os
import select
import socket
import subprocess
import sys
import time
import urllib.request

import wsframe

PACKAGE = "com.merrimentlabs.excalibook"
# How much one read takes off the socket; a reply larger than this arrives over several reads.
READ_SIZE = 256 * 1024
ORIGIN = "https://appassets.androidplatform.net"


def adb(*args, check=True):
    """Runs adb with the given arguments and returns its output."""
    return subprocess.run(["adb", *args], capture_output=True, text=True, check=check).stdout


class DevToolsError(Exception):
    pass


def forward_devtools_socket():
    """A local port forwarded to the running app's DevTools socket."""
    pids = adb("shell", "pidof", PACKAGE, check=False).split()
    if not pids:
        raise DevToolsError("the app isn't running")
    return int(adb("forward", "tcp:0", f"localabstract:webview_devtools_remote_{pids[0]}").strip())


def editor_target_path(port):
    """The WebSocket path of the editor page among the port's DevTools targets."""
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=10) as reply:
        targets = json.load(reply)
    for target in targets:
        if target.get("type") == "page" and target.get("url", "").startswith(ORIGIN):
            url = target["webSocketDebuggerUrl"]
            return url[url.index("/devtools"):]
    raise DevToolsError("the editor page isn't up yet")


class CdpConnection:
    """One WebSocket to a DevTools target. It owns the socket: requests go out as masked frames,
    replies are read until the one with the request's id arrives, and events in between are set
    aside (nothing here needs them)."""

    def __init__(self, port, path, timeout=60):
        self.timeout = timeout
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        self.reader = wsframe.FrameReader()
        self.ids = itertools.count(1)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        self.sock.sendall(wsframe.upgrade_request("127.0.0.1", port, path, key))
        head, rest = self._read_head()
        wsframe.check_upgrade_reply(head, key)
        self.replies = {}
        self._absorb(self.reader.feed(rest))

    def _read_head(self):
        data = b""
        while b"\r\n\r\n" not in data:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise DevToolsError("the DevTools socket closed during the upgrade")
            data += chunk
        head, _, rest = data.partition(b"\r\n\r\n")
        return head, rest

    def _absorb(self, messages):
        for opcode, payload in messages:
            if opcode == wsframe.OP_TEXT:
                message = json.loads(payload)
                if "id" in message:
                    self.replies[message["id"]] = message

    def request(self, method, params):
        """Sends one command and returns its reply message (with "result" or "error")."""
        request_id = next(self.ids)
        body = json.dumps({"id": request_id, "method": method, "params": params}).encode()
        self.sock.sendall(wsframe.masked_frame(body, os.urandom(4)))
        deadline = time.time() + self.timeout
        while request_id not in self.replies:
            left = deadline - time.time()
            if left <= 0 or not select.select([self.sock], [], [], left)[0]:
                raise DevToolsError(f"{method}: no reply within {self.timeout} s")
            chunk = self.sock.recv(READ_SIZE)
            if not chunk:
                raise DevToolsError("the DevTools socket closed")
            self._absorb(self.reader.feed(chunk))
        return self.replies.pop(request_id)

    def close(self):
        self.sock.close()


class Page:
    """The editor page of the running app, over DevTools."""

    def __init__(self, timeout=30):
        deadline = time.time() + timeout
        problem = "the app isn't running"
        while time.time() < deadline:
            try:
                self.port = forward_devtools_socket()
                self.conn = CdpConnection(self.port, editor_target_path(self.port))
                return
            except (DevToolsError, wsframe.ProtocolError, OSError, subprocess.CalledProcessError, ValueError) as e:
                problem = str(e)
                time.sleep(1)
        raise DevToolsError(f"no DevTools page: {problem}")

    def close(self):
        try:
            self.conn.close()
        finally:
            adb("forward", "--remove", f"tcp:{self.port}", check=False)

    def call(self, method, **params):
        """One DevTools command; returns its result, or raises with the error DevTools gave."""
        reply = self.conn.request(method, params)
        if "error" in reply:
            raise DevToolsError(f"{method}: {reply['error'].get('message')}")
        return reply.get("result", {})

    def eval(self, expression, gesture=True):
        """The value of a JavaScript expression in the page, as JSON; promises are awaited.
        With gesture, it runs as if from a tap, which pickers and links require."""
        r = self.call("Runtime.evaluate", expression=expression, awaitPromise=True, returnByValue=True,
                      userGesture=gesture, timeout=60000)
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            raise DevToolsError(f"page error: {d.get('exception', {}).get('description') or d.get('text')}")
        return r.get("result", {}).get("value")

    def key(self, key, code, key_code, modifiers=0, text=None):
        """Presses and releases a key in the page (modifiers: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift). A key
        that types (Enter is "\r") passes its text, so the page also sees the press activate."""
        down = {"type": "keyDown", "text": text} if text else {"type": "rawKeyDown"}
        for event in (down, {"type": "keyUp"}):
            self.call("Input.dispatchKeyEvent", key=key, code=code, windowsVirtualKeyCode=key_code,
                      nativeVirtualKeyCode=key_code, modifiers=modifiers, **event)

    def wait(self, expression, timeout=20, what=None):
        """Waits until an expression is truthy and returns its value."""
        deadline = time.time() + timeout
        last = ""
        while True:
            try:
                value = self.eval(expression, gesture=False)
            except DevToolsError as e:
                # A page still loading can throw (a hook not defined yet); keep waiting.
                value, last = None, f" ({e})"
            if value:
                return value
            if time.time() > deadline:
                raise DevToolsError(f"timed out waiting for {what or expression}{last}")
            time.sleep(0.3)

    def screenshot(self, path):
        data = self.call("Page.captureScreenshot", format="png")["data"]
        with open(path, "wb") as f:
            f.write(base64.b64decode(data))


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("eval", "shot"):
        sys.exit(__doc__)
    page = Page()
    try:
        if sys.argv[1] == "eval":
            print(json.dumps(page.eval(sys.argv[2]), indent=1))
        else:
            page.screenshot(sys.argv[2])
    finally:
        page.close()


if __name__ == "__main__":
    main()
