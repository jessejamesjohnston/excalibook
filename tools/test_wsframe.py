# SPDX-License-Identifier: MIT
"""The WebSocket pieces the DevTools helper uses (tools/wsframe.py), checked without a device.
./build.sh test runs these with the other tests."""
import base64
import hashlib
import struct
import unittest

import wsframe

# A key of the test's own (16 bytes, base64, as a client makes one) and the accept value worked
# out here from the RFC's rule, independently of wsframe.
KEY = base64.b64encode(bytes(range(7, 23))).decode()
ACCEPT = base64.b64encode(hashlib.sha1((KEY + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()


def server_frame(payload, opcode=wsframe.OP_TEXT, fin=True):
    """A frame as a browser sends it: unmasked."""
    n = len(payload)
    head = bytes([(0x80 if fin else 0) | opcode])
    if n < 126:
        head += bytes([n])
    elif n < 1 << 16:
        head += bytes([126]) + struct.pack(">H", n)
    else:
        head += bytes([127]) + struct.pack(">Q", n)
    return head + payload


def unmask(frame):
    """The payload of a client frame, unmasked, read independently of masked_frame."""
    n, at = frame[1] & 0x7F, 2
    if n == 126:
        n, at = struct.unpack(">H", frame[2:4])[0], 4
    elif n == 127:
        n, at = struct.unpack(">Q", frame[2:10])[0], 10
    mask, body = frame[at:at + 4], frame[at + 4:]
    assert len(body) == n
    return bytes(b ^ mask[i % 4] for i, b in enumerate(body))


class Handshake(unittest.TestCase):
    def test_the_accept_value_follows_the_rfcs_rule(self):
        self.assertEqual(wsframe.expected_accept(KEY), ACCEPT)

    def test_a_reply_that_switches_protocols_with_the_right_accept_is_taken(self):
        head = f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: {ACCEPT}".encode()
        wsframe.check_upgrade_reply(head, KEY)

    def test_a_refusal_or_a_wrong_accept_is_refused(self):
        for head in (b"HTTP/1.1 404 Not Found", b"HTTP/1.1 101 OK\r\nSec-WebSocket-Accept: wrong", b"", b"garbage",
                     f"HTTP/1.1 200 OK\r\nSec-WebSocket-Accept: {ACCEPT}".encode()):
            with self.assertRaises(wsframe.ProtocolError):
                wsframe.check_upgrade_reply(head, KEY)

    def test_the_request_names_the_path_host_and_key(self):
        req = wsframe.upgrade_request("127.0.0.1", 9222, "/devtools/page/1", "k3y").decode()
        self.assertTrue(req.startswith("GET /devtools/page/1 HTTP/1.1\r\n"))
        self.assertIn("Host: 127.0.0.1:9222\r\n", req)
        self.assertIn("Sec-WebSocket-Key: k3y\r\n", req)
        self.assertTrue(req.endswith("\r\n\r\n"))


class ClientFrames(unittest.TestCase):
    def test_every_length_form_round_trips_through_the_mask(self):
        for n in (0, 1, 125, 126, 65535, 65536, 200000):
            payload = bytes(i % 251 for i in range(n))
            frame = wsframe.masked_frame(payload, b"\x01\x02\x03\x04")
            self.assertEqual(frame[0], 0x81)
            self.assertTrue(frame[1] & 0x80, "client frames are masked")
            self.assertEqual(unmask(frame), payload)

    def test_a_mask_must_be_four_bytes(self):
        with self.assertRaises(ValueError):
            wsframe.masked_frame(b"x", b"\x00")


class ServerFrames(unittest.TestCase):
    def test_a_message_split_across_reads_arrives_once_whole(self):
        reader = wsframe.FrameReader()
        frame = server_frame(b'{"id":1}' * 40)
        got = []
        for i in range(0, len(frame), 7):
            got += reader.feed(frame[i:i + 7])
        self.assertEqual(got, [(wsframe.OP_TEXT, b'{"id":1}' * 40)])

    def test_fragments_are_joined_and_pings_in_between_are_skipped(self):
        reader = wsframe.FrameReader()
        data = (server_frame(b"hel", fin=False) + server_frame(b"", wsframe.OP_PING)
                + server_frame(b"lo", wsframe.OP_CONTINUATION))
        self.assertEqual(reader.feed(data), [(wsframe.OP_TEXT, b"hello")])

    def test_several_messages_in_one_read_all_come_out_in_order(self):
        reader = wsframe.FrameReader()
        data = server_frame(b"a") + server_frame(b"b" * 300) + server_frame(b"c" * 70000)
        self.assertEqual([p[:1] for _, p in reader.feed(data)], [b"a", b"b", b"c"])

    def test_a_close_a_masked_frame_or_a_stray_continuation_is_refused(self):
        for data in (server_frame(b"", wsframe.OP_CLOSE), b"\x81\x81abcdx",
                     server_frame(b"x", wsframe.OP_CONTINUATION)):
            with self.assertRaises(wsframe.ProtocolError):
                wsframe.FrameReader().feed(data)


if __name__ == "__main__":
    unittest.main()
