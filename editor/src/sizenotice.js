// "ResizeObserver loop completed with undelivered notifications": the browser's notice that something changed its size
// just as its size was being told (a window that opens with the pages shown, its styles arriving at that moment). The
// size is told in the next frame, so nothing is wrong, and it's no error of the page's. Many of them in one second are:
// two parts of the window changing each other's size without end. That is noted, once.
export function sizeNotices({ most = 20, within = 1000 } = {}) {
  let at = [], noted = false;
  // (true: nothing to note)
  return (message, now = performance.now()) => {
    if (!/^ResizeObserver loop/.test(message)) return false;
    at = [...at.filter((t) => now - t < within), now];
    if (at.length < most || noted) return true;
    noted = true;
    return false;
  };
}
