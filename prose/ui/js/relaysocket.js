// Writing together: the one script of prose's that may reach a relay. It runs as a worker, served as
// live/relaysocket.js with a policy of its own (prose/live.py policy) that allows the relay in Settings and
// nothing else; the editor's page may reach neither. It carries messages both ways and reads none: they come
// sealed (editor/src/livecarrier.js is the other end).
"use strict";
let socket = null;
self.onmessage = ({ data: m }) => {
  if (m.do === "open") {
    try { socket = new WebSocket(m.url); } catch (e) { self.postMessage({ is: "error", why: e.name }); self.postMessage({ is: "close", code: 1006 }); return; }
    const s = socket, closed = (code) => { if (!told) { told = true; self.postMessage({ is: "close", code }); } };
    let told = false;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => self.postMessage({ is: "open" });
    socket.onmessage = (e) => self.postMessage({ is: "message", data: e.data }, typeof e.data === "string" ? [] : [e.data]);
    socket.onclose = (e) => closed(e.code);
    // (a connection the policy refuses ends with an error alone in Chrome's engine, on Windows and Linux, and with
    // a close after it in Safari's: the other end is told it's closed either way)
    socket.onerror = () => { self.postMessage({ is: "error" }); setTimeout(() => { if (s.readyState === 3) closed(1006); }, 0); };
  } else if (m.do === "send") {
    if (socket?.readyState === 1) socket.send(m.data);
  } else if (m.do === "close") {
    // (gone once the other side has said goodbye, or a moment later)
    const over = () => self.close();
    if (!socket || socket.readyState === 3) return over();
    socket.onclose = over;
    setTimeout(over, 3000);
    try { socket.close(m.code); } catch { over(); }
  }
};
