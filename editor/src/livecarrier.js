// Writing together: a WebSocket for liverelay.js that the editor's page itself may not open. The page's policy
// (prose/ui/index.html) allows no address but its own; a worker, prose/ui/js/relaysocket.js, is served with a
// policy that allows the relay in Settings alone, read as each worker starts, so an address changed there needs no
// window opened again. A worker isn't slowed while its window is hidden, either.
import { fileUrl } from "./rpc.js";

export function workerSocket(url) {
  const worker = new Worker(fileUrl("live/relaysocket.js"));
  const s = {
    readyState: 0, binaryType: "arraybuffer",
    onopen: null, onmessage: null, onclose: null, onerror: null,
    send(data) {
      if (s.readyState !== 1) return;
      if (typeof data === "string") return worker.postMessage({ do: "send", data });
      const own = data.slice().buffer;   // (the sender keeps its bytes: they may have to go again)
      worker.postMessage({ do: "send", data: own }, [own]);
    },
    close(code = 1000) {
      if (s.readyState >= 2) return;
      s.readyState = 2;
      worker.postMessage({ do: "close", code });
    },
  };
  worker.onmessage = ({ data: m }) => {
    if (s.readyState >= 2) return;
    if (m.is === "open") { s.readyState = 1; s.onopen?.({}); }
    if (m.is === "message") s.onmessage?.({ data: m.data });
    if (m.is === "error") s.onerror?.({});
    if (m.is === "close") { s.readyState = 3; worker.terminate(); s.onclose?.({ code: m.code }); }
  };
  worker.onerror = (e) => { e.preventDefault?.(); if (s.readyState < 3) { s.readyState = 3; worker.terminate(); s.onerror?.({}); s.onclose?.({ code: 1006 }); } };
  worker.postMessage({ do: "open", url });
  return s;
}
