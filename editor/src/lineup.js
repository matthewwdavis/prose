// Two lists compared (words, paragraphs): which of one are which of the other. (Browser-free.)
// Lists lined up: [i, j] pairs, in order (the same at both ends first, then the longest run in common)
const CELLS = 4e6;
export function lineUp(a, b) {
  const out = [];
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) { out.push([s, s]); s++; }
  const tail = [];
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; tail.push([ea, eb]); }
  const n = ea - s, m = eb - s;
  if (n && m && n * m <= CELLS) {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[s + i] === b[s + j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[s + i] === b[s + j]) { out.push([s + i, s + j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
  }
  return [...out, ...tail.reverse()];
}
