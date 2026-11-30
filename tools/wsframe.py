# SPDX-License-Identifier: MIT
"""The pieces of the WebSocket protocol (RFC 6455) the DevTools helper needs, as plain functions
over bytes so tools/test_wsframe.py can check each one without a device.

A client sends text frames, masked; the browser sends unmasked frames, possibly split into
fragments. Nothing here touches a socket.
"""
import base64
import hashlib
import struct

# The fixed string the server appends to the client's key before hashing (RFC 6455, 1.3).
_ACCEPT_SUFFIX = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
OP_CONTINUATION, OP_TEXT, OP_BINARY, OP_CLOSE, OP_PING, OP_PONG = 0x0, 0x1, 0x2, 0x8, 0x9, 0xA
# The HTTP status a server answers an upgrade with when it agrees.
SWITCHING_PROTOCOLS = 101


class ProtocolError(Exception):
    """The other side sent something this client doesn't accept."""


def upgrade_request(host, port, path, key):
    """The HTTP request that asks the server to switch the connection to WebSocket."""
    lines = [f"GET {path} HTTP/1.1", f"Host: {host}:{port}", "Upgrade: websocket", "Connection: Upgrade",
             f"Sec-WebSocket-Key: {key}", "Sec-WebSocket-Version: 13", "", ""]
    return "\r\n".join(lines).encode("ascii")


def expected_accept(key):
    """The Sec-WebSocket-Accept value a server must answer a key with."""
    return base64.b64encode(hashlib.sha1(key.encode("ascii") + _ACCEPT_SUFFIX).digest()).decode("ascii")


def check_upgrade_reply(head, key):
    """Raises ProtocolError unless the reply's head switches protocols and answers this key."""
    lines = head.decode("latin-1").split("\r\n")
    status = lines[0].split(maxsplit=2) if lines else []
    if len(status) < 2 or not status[0].startswith("HTTP/") or status[1] != str(SWITCHING_PROTOCOLS):
        raise ProtocolError(f"no protocol switch: {lines[0] if lines else '(empty reply)'}")
    fields = {k.strip().lower(): v.strip() for k, _, v in (l.partition(":") for l in lines[1:] if ":" in l)}
    if fields.get("sec-websocket-accept") != expected_accept(key):
        raise ProtocolError("the server's accept value doesn't match the key")


def masked_frame(payload, mask, opcode=OP_TEXT):
    """One final client frame carrying payload (bytes), masked with the 4-byte mask."""
    if len(mask) != 4:
        raise ValueError("a mask is 4 bytes")
    n = len(payload)
    if n < 126:
        length = struct.pack(">B", 0x80 | n)
    elif n < 1 << 16:
        length = struct.pack(">BH", 0x80 | 126, n)
    else:
        length = struct.pack(">BQ", 0x80 | 127, n)
    body = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
    return bytes([0x80 | opcode]) + length + mask + body


class FrameReader:
    """Turns the bytes a server sends, in whatever chunks they arrive, into whole messages."""

    def __init__(self):
        self._pending = b""
        self._fragments = []

    def feed(self, data):
        """Adds received bytes; returns the (opcode, payload) of every message now complete."""
        self._pending += data
        done = []
        while True:
            frame = self._take_frame()
            if frame is None:
                return done
            fin, opcode, payload = frame
            if opcode in (OP_PING, OP_PONG):
                continue
            if opcode == OP_CLOSE:
                raise ProtocolError("the server closed the connection")
            if opcode != OP_CONTINUATION:
                self._fragments = [(opcode, payload)]
            elif not self._fragments:
                raise ProtocolError("a continuation frame with nothing to continue")
            else:
                self._fragments.append((opcode, payload))
            if fin:
                first = self._fragments[0][0]
                done.append((first, b"".join(p for _, p in self._fragments)))
                self._fragments = []

    def _take_frame(self):
        """The next whole frame from the pending bytes, or None until more arrive."""
        buf = self._pending
        if len(buf) < 2:
            return None
        fin, opcode = bool(buf[0] & 0x80), buf[0] & 0x0F
        if buf[1] & 0x80:
            raise ProtocolError("a server must not mask its frames")
        n, at = buf[1] & 0x7F, 2
        if n == 126:
            if len(buf) < 4:
                return None
            n, at = struct.unpack(">H", buf[2:4])[0], 4
        elif n == 127:
            if len(buf) < 10:
                return None
            n, at = struct.unpack(">Q", buf[2:10])[0], 10
        if len(buf) < at + n:
            return None
        self._pending = buf[at + n:]
        return fin, opcode, buf[at:at + n]
