// One question at a time: ask(x) for each x in the order they come, the next only once the last is
// answered, so a list of slow ones (History's pictures of each checkpoint) never takes up all the
// window's connections to prose, and a click's own call goes straight through. wanted(): whether the
// answers are still any use (the panel still open); once not, those left are answered null, not asked.
// One that fails is null too.
export function inTurn(ask, wanted = () => true) {
  let last = Promise.resolve();
  return (x) => (last = last.then(() => (wanted() ? ask(x) : null)).catch(() => null));
}

// A question asked again while it's being answered: once more after that, one time for everyone who asked
// meanwhile, since the answer on its way may be of before what they ask about. busy(): one is on its way.
export function onceMore(ask) {
  let now = null, next = null;
  const go = () => {
    if (now) return (next ||= now.then(() => { next = null; return go(); }));
    return (now = Promise.resolve().then(ask).catch(() => null).finally(() => { now = null; }));
  };
  go.busy = () => !!now;
  return go;
}
