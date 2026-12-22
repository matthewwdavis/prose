// One question at a time: ask(x) for each x in the order they come, the next only once the last is
// answered, so a list of slow ones (History's pictures of each checkpoint) never takes up all the
// window's connections to prose, and a click's own call goes straight through. wanted(): whether the
// answers are still any use (the panel still open); once not, those left are answered null, not asked.
// One that fails is null too.
export function inTurn(ask, wanted = () => true) {
  let last = Promise.resolve();
  return (x) => (last = last.then(() => (wanted() ? ask(x) : null)).catch(() => null));
}
