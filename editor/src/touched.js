// What a change touched, as places in the document it made: [[from, to]], in order, stretches that meet as one.
// Each map is gone through once, so coming back to a session with an hour's letters costs no more than a paste.
export function touchedBy(tr) {
  let on = [];
  for (const map of tr.mapping.maps) {
    on = on.map(([a, b]) => [map.map(a, -1), map.map(b, 1)]);
    const had = on.length;
    map.forEach((from, to, a, b) => on.push([a, b]));
    if (on.length === had || on.length < 2) continue;
    on.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    on = on.reduce((out, r) => { const last = out[out.length - 1]; if (last && last[1] >= r[0]) last[1] = Math.max(last[1], r[1]); else out.push(r); return out; }, []);
  }
  return on;
}
