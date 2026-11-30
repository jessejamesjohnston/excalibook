// SPDX-License-Identifier: MIT
// Excalibook's document-start script. The shell (PageHost, PageGuards.SCRIPT_ASSET) runs it in the
// editor's window before any page script.
//
// Guards against: script running in the editor page (which no drawing is known to achieve) using a
// network channel that request interception never sees. It removes WebRTC (which no Content
// Security Policy governs) and WebSocket, WebSocketStream, EventSource, WebTransport and
// sendBeacon (which the policy already refuses) from the editor's window and from every frame
// window the page creates or reaches. Android doesn't run document-start scripts in a script-made
// frame's first, empty document (seen on a Googlebook), hence the frames.
//
// Does not guard against: a frame window used before the next wrapped call reaches it (the sweep
// below runs after each wrapped call and in an asynchronous observer), a DNS prefetch hint
// injected into the page, or anything outside the page (the shell's own update check). It is
// defense in depth, not a formal guarantee; the policy header and blocked network loads are the
// other layers (PageGuards, PageHost).
//
// How: a frame's window is scrubbed before the call that made it returns: after every wrapped DOM
// insertion method (the inserted nodes and their shadow roots are searched for iframe, frame,
// object and embed), in the contentWindow and contentDocument getters, and on each frame's load.
// After every wrapped call, every window reachable as window[i] (and theirs) is scrubbed too, which
// reaches frames inserted by paths nobody wraps (a table's caption, tHead and tFoot setters,
// document.body =, a select's add, declarative shadow roots) at the next wrapped call, not before:
// until then such a frame's window is unscrubbed. A scrubbed window is armed the same way. srcdoc and javascript: frame addresses
// are refused. Everything the script calls is captured at install and called through
// Reflect.apply with indexed loops, so page script that later replaces an iterator, matches or
// querySelectorAll changes nothing, and the wrappers are non-configurable and non-writable.
// The built page uses none of the removed entry points (tools/offline_check.py).
(() => {
  "use strict";
    const apply = Reflect.apply;
  const rget = Reflect.get;
  const rdelete = Reflect.deleteProperty;
  const define = Object.defineProperty;
  const own = Object.getOwnPropertyDescriptor;
  const freeze = Object.freeze;
  const fn = (proto, name) => (proto && own(proto, name) ? own(proto, name).value : undefined);
  const getter = (proto, name) => (proto && own(proto, name) ? own(proto, name).get : undefined);

  const REMOVED = freeze([
    "RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCSessionDescription",
    "RTCIceCandidate", "RTCRtpSender", "RTCRtpReceiver", "RTCRtpTransceiver", "RTCDtlsTransport",
    "RTCIceTransport", "RTCSctpTransport", "RTCCertificate", "RTCDTMFSender", "RTCEncodedAudioFrame",
    "RTCEncodedVideoFrame", "RTCRtpScriptTransform", "RTCPeerConnectionIceEvent", "RTCDataChannelEvent",
    "RTCTrackEvent", "WebSocket", "WebSocketStream", "WebSocketError", "EventSource", "WebTransport",
  ]);
  const FRAMES = "iframe,frame,object,embed";
  const ARMED = Symbol.for("excalibook.guards");
  const MAX_FRAMES = 256;
  const MAX_DEPTH = 6;

  // The built-ins the guards use, from the editor's realm; they work on any window's nodes.
  const top = self;
  const topElement = top.Element.prototype;
  const matches = fn(topElement, "matches");
  const qsaElement = fn(topElement, "querySelectorAll");
  const qsaDocument = fn(top.Document.prototype, "querySelectorAll");
  const qsaFragment = fn(top.DocumentFragment.prototype, "querySelectorAll");
  const hasAttribute = fn(topElement, "hasAttribute");
  const getAttribute = fn(topElement, "getAttribute");
  const removeAttribute = fn(topElement, "removeAttribute");
  const addEventListener = fn(top.EventTarget.prototype, "addEventListener");
  const nodeType = getter(top.Node.prototype, "nodeType");
  const parentNode = getter(top.Node.prototype, "parentNode");
  const ownerDocument = getter(top.Node.prototype, "ownerDocument");
  const childNodes = getter(top.Node.prototype, "childNodes");
  const listLength = getter(top.NodeList.prototype, "length");
  const listItem = fn(top.NodeList.prototype, "item");
  const commonAncestor = top.Range && getter(top.Range.prototype, "commonAncestorContainer");
  const regexExec = fn(RegExp.prototype, "exec");
  const JAVASCRIPT = /^\s*javascript:/i;
  const wmGet = fn(WeakMap.prototype, "get");
  const wmSet = fn(WeakMap.prototype, "set");
  const wsHas = fn(WeakSet.prototype, "has");
  const wsAdd = fn(WeakSet.prototype, "add");
  const MutationObserverOf = (win) => win.MutationObserver;

  const shadows = new WeakMap();
  const watched = new WeakSet();
  const frameGetters = []; // the original contentWindow getters, from every armed window
  let shadowCount = 0;
  let sweeping = false;

  const call = (f, self, ...args) => apply(f, self, args);
  const isJavascript = (v) => call(regexExec, JAVASCRIPT, "" + v) !== null;

  /** Removes the entry points from `win` and arms it; safe on any window, any number of times. */
  function scrub(win) {
    if (!win) return;
    let armed;
    try {
      armed = rget(win, ARMED);
    } catch (e) {
      return; // another origin's window: nothing of the page's runs there
    }
    for (let i = 0; i < REMOVED.length; i++) {
      try {
        rdelete(win, REMOVED[i]);
      } catch (e) { /* not configurable: nothing more to do */ }
    }
    try {
      const nav = rget(win, "Navigator");
      if (nav) rdelete(nav.prototype, "sendBeacon");
    } catch (e) { /* as above */ }
    if (!armed) arm(win);
  }

  /** Scrubs every frame window reachable as win[i], and theirs, down to MAX_DEPTH. */
  function sweep(win, depth) {
    for (let i = 0; i < MAX_FRAMES; i++) {
      let child;
      try {
        child = rget(win, i);
      } catch (e) {
        break;
      }
      if (child === undefined || child === null) break;
      scrub(child);
      if (depth < MAX_DEPTH) sweep(child, depth + 1);
    }
  }

  /** After a wrapped call: every frame window from the editor down. Never re-entered. */
  function sweepAll() {
    if (sweeping) return;
    sweeping = true;
    try {
      sweep(top, 0);
    } finally {
      sweeping = false;
    }
  }

  function all(node) {
    const type = call(nodeType, node);
    const qsa = type === 1 ? qsaElement : type === 9 ? qsaDocument : type === 11 ? qsaFragment : null;
    return qsa ? (selector) => call(qsa, node, selector) : null;
  }

  /** Scrubs the window of every frame in or under `node`, shadow roots included. */
  function scan(node) {
    if (!node || typeof node !== "object") return;
    try {
      if (call(nodeType, node) === 1 && call(matches, node, FRAMES)) frameWindow(node);
      const find = all(node);
      if (!find) return;
      const frames = find(FRAMES);
      for (let i = 0, n = call(listLength, frames); i < n; i++) frameWindow(call(listItem, frames, i));
      if (shadowCount === 0) return;
      const root = call(wmGet, shadows, node);
      if (root) scan(root);
      const hosts = find("*");
      for (let i = 0, n = call(listLength, hosts); i < n; i++) {
        const r = call(wmGet, shadows, call(listItem, hosts, i));
        if (r) scan(r);
      }
    } catch (e) { /* a node we can't read holds no frame of ours */ }
  }

  /** Scrubs a frame element's window (if it has one now) and watches its future loads. */
  function frameWindow(el) {
    try {
      // A frame whose own markup or a javascript: address could run script before its load event.
      if (call(hasAttribute, el, "srcdoc")) call(removeAttribute, el, "srcdoc");
      const src = call(getAttribute, el, "src");
      if (src !== null && isJavascript(src)) call(removeAttribute, el, "src");
    } catch (e) { /* not an element we can change */ }
    if (!call(wsHas, watched, el)) {
      call(wsAdd, watched, el);
      try {
        call(addEventListener, el, "load", () => scrub(rawWindow(el)), true);
      } catch (e) { /* no events: the getters and the sweep still scrub */ }
    }
    scrub(rawWindow(el));
  }

  function rawWindow(el) {
    for (let i = 0; i < frameGetters.length; i++) {
      try {
        const w = call(frameGetters[i], el);
        if (w !== undefined) return w;
      } catch (e) { /* not this element's kind */ }
    }
    return null;
  }

  /** Wraps the insertion methods, frame getters and addresses of `win`'s own prototypes. */
  function arm(win) {
    try {
      define(win, ARMED, { value: true });
    } catch (e) {
      return;
    }
    const lock = (proto, name, desc) => {
      try {
        define(proto, name, { ...desc, configurable: false });
      } catch (e) { /* the platform refused: the wrapper stays as it is */ }
    };
    const wrap = (proto, name, after) => {
      const original = proto && own(proto, name);
      if (!original || typeof original.value !== "function") return;
      const f = original.value;
      lock(proto, name, {
        enumerable: original.enumerable,
        writable: false,
        value: function (...args) {
          // A fragment empties into the tree: its children are what to scan afterward.
          const nodes = [];
          for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a && typeof a === "object" && call(nodeType, a) === 11) {
              const list = call(childNodes, a);
              for (let j = 0, n = call(listLength, list); j < n; j++) nodes[nodes.length] = call(listItem, list, j);
            } else {
              nodes[nodes.length] = a;
            }
          }
          const result = apply(f, this, args);
          try {
            after(this, nodes, result);
          } finally {
            sweepAll();
          }
          return result;
        },
      });
    };
    const wrapSetter = (proto, name, scanWhat) => {
      const original = proto && own(proto, name);
      if (!original || !original.set) return;
      const set = original.set;
      lock(proto, name, {
        enumerable: original.enumerable,
        get: original.get,
        set(value) {
          const parent = call(parentNode, this);
          call(set, this, value);
          try {
            scan(scanWhat(this, parent));
          } finally {
            sweepAll();
          }
        },
      });
    };
    const scanArgs = (self, nodes) => { for (let i = 0; i < nodes.length; i++) scan(nodes[i]); };
    const scanSelf = (self) => scan(self);
    const scanParent = (self) => scan(call(parentNode, self) || call(ownerDocument, self));
    const scanRange = (self) => scan(call(commonAncestor, self));
    const nodeProto = win.Node && win.Node.prototype;
    const elementProto = win.Element && win.Element.prototype;
    const documentProto = win.Document && win.Document.prototype;
    const fragmentProto = win.DocumentFragment && win.DocumentFragment.prototype;
    const shadowProto = win.ShadowRoot && win.ShadowRoot.prototype;
    const nodeMethods = ["appendChild", "insertBefore", "replaceChild"];
    for (let i = 0; i < nodeMethods.length; i++) wrap(nodeProto, nodeMethods[i], scanArgs);
    const holders = [elementProto, documentProto, fragmentProto, win.CharacterData && win.CharacterData.prototype, win.DocumentType && win.DocumentType.prototype];
    const childMethods = ["append", "prepend", "replaceChildren", "moveBefore"];
    const siblingMethods = ["before", "after", "replaceWith"];
    for (let h = 0; h < holders.length; h++) {
      for (let i = 0; i < childMethods.length; i++) wrap(holders[h], childMethods[i], scanArgs);
      for (let i = 0; i < siblingMethods.length; i++) wrap(holders[h], siblingMethods[i], scanParent);
    }
    const adjacent = ["insertAdjacentElement", "insertAdjacentHTML", "insertAdjacentText"];
    for (let i = 0; i < adjacent.length; i++) wrap(elementProto, adjacent[i], scanParent);
    wrap(elementProto, "setHTMLUnsafe", scanSelf);
    wrap(elementProto, "setHTML", scanSelf);
    wrap(shadowProto, "setHTMLUnsafe", scanSelf);
    wrap(win.Range && win.Range.prototype, "insertNode", scanRange);
    wrap(win.Range && win.Range.prototype, "surroundContents", scanRange);
    wrap(documentProto, "write", scanSelf);
    wrap(documentProto, "writeln", scanSelf);
    wrap(documentProto, "execCommand", scanSelf);
    wrap(elementProto, "attachShadow", (self, nodes, root) => {
      call(wmSet, shadows, self, root);
      shadowCount++;
    });
    wrapSetter(elementProto, "innerHTML", (self) => self);
    wrapSetter(elementProto, "outerHTML", (self, parent) => parent);
    wrapSetter(shadowProto, "innerHTML", (self) => self);

    const kinds = ["HTMLIFrameElement", "HTMLFrameElement", "HTMLObjectElement"];
    for (let k = 0; k < kinds.length; k++) {
      const proto = win[kinds[k]] && win[kinds[k]].prototype;
      if (!proto) continue;
      const cw = own(proto, "contentWindow");
      if (cw && cw.get) {
        const get = cw.get;
        frameGetters[frameGetters.length] = get;
        lock(proto, "contentWindow", {
          enumerable: cw.enumerable,
          get() {
            const w = call(get, this);
            frameWindow(this);
            return w;
          },
        });
      }
      const cd = own(proto, "contentDocument");
      if (cd && cd.get) {
        const get = cd.get;
        lock(proto, "contentDocument", {
          enumerable: cd.enumerable,
          get() {
            frameWindow(this);
            return call(get, this);
          },
        });
      }
    }
    const iframeProto = win.HTMLIFrameElement && win.HTMLIFrameElement.prototype;
    const srcdoc = iframeProto && own(iframeProto, "srcdoc");
    if (srcdoc && srcdoc.set) lock(iframeProto, "srcdoc", { enumerable: srcdoc.enumerable, get: srcdoc.get, set() { /* refused */ } });
    const src = iframeProto && own(iframeProto, "src");
    if (src && src.set) {
      const set = src.set;
      lock(iframeProto, "src", {
        enumerable: src.enumerable,
        get: src.get,
        set(value) {
          if (!isJavascript(value)) call(set, this, value);
        },
      });
    }
    // srcdoc and javascript: addresses set later by attribute are taken off too.
    const attributeMethods = ["setAttribute", "setAttributeNS", "setAttributeNode", "toggleAttribute"];
    for (let i = 0; i < attributeMethods.length; i++) {
      wrap(elementProto, attributeMethods[i], (self) => {
        try {
          if (call(matches, self, FRAMES)) frameWindow(self);
        } catch (e) { /* not an element */ }
      });
    }

    try {
      const Observer = MutationObserverOf(win);
      new Observer((records) => {
        for (let i = 0; i < records.length; i++) {
          const added = records[i].addedNodes;
          for (let j = 0, n = call(listLength, added); j < n; j++) scan(call(listItem, added, j));
        }
        sweepAll();
      }).observe(win.document, { childList: true, subtree: true });
    } catch (e) { /* no observer: the synchronous paths above still hold */ }
  }

  scrub(top);
})();
