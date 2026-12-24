# The live protocol, version 1

How two copies of prose that are open on one document exchange their edits as they are made, through a
relay that puts the edits in order and can't read them. The relay is in [`relay/`](../relay/README.md);
prose's side is `editor/src/livecrypt.js` (keys, sealing), `liverelay.js` (the connection) and
`livedoor.js` (joining by a link). A change to anything here that an older copy would misread needs a
new version number.

Words used here: a **session** is one stretch of writing together on one document. A **member** is one
open connection of one copy of prose. The **log** is the session's numbered list of sealed messages. All
numbers in frames are big-endian. `||` joins bytes. "Text" is UTF-8.

## 1. What each side is trusted with

| | Session key | Reads the text | Decides |
|---|---|---|---|
| A member | yes | yes | what it writes |
| The relay | never | no | which of two messages that arrive together comes first |
| Someone with a link | not until let in | no | nothing |

Whoever has the session key can read and write everything in the session. Members trust each other, as
people who send each other a file do.

## 2. Keys

The **session key** `S` is 32 random bytes from the system's generator, made by the copy of prose that
starts the session and used for that session only. Everything else comes from it with HKDF-SHA-256
(RFC 5869; salt: the text `prose-live/1`), each with its own `info`:

| Value | `info` | Length | Who sees it |
|---|---|---|---|
| Session id | `session id` | 16 bytes, written as 32 hex digits | members, the relay, whatever stands before the relay |
| Access token | `access` | 32 bytes | members, the relay as it arrives (the relay keeps its SHA-256 only) |
| Log key of a sender | `log key` \|\| sender id | AES-256 | members |
| Presence key of a sender | `presence key` \|\| sender id | AES-256 | members |

The token lets the relay turn away someone who has only the session id. Neither the token nor the id
says anything about the keys.

A **sender id** is 16 random bytes made anew every time prose starts or joins a session, and never kept or
used again. It says nothing about the person or the computer.

### How the second person gets the session key

**From the shared file's folder.** prose writes the *invitation* in a hidden file beside the document:

```json
{"prose-live": 1, "relay": "wss://relay.example.org", "key": "<S, base64url>",
 "from": {"n": 214, "version": 180, "chain": "<chain(214), base64url>"}, "by": "Robin", "since": 1800000000.0, "at": 1800000300.0}
```

`from` is where to join: a place in the log with the whole document after it (section 5), or null for the log's
beginning. `by` and `since` say who started and when, `at` when the file was last written. A copy of prose passes over an
invitation nobody has written again for two days.

Whoever can open the document can read it, and nobody else has been given it. It is removed when the session
ends. Whoever runs the shared folder can read this file; they can read the document as well.

**From a link.** A link can be forwarded, so it doesn't hold the session key. It holds a **door key** `L`:
32 other random bytes, in the link's fragment (after the `#`), the part of a link that is never sent to a
server:

```
prose://join#1.<relay address, base64url>.<L, base64url>
```

`L` opens a second, small session on the same relay, the **door**, which follows this whole protocol with
`L` in the place of `S`. The person who made the link waits there. The two copies exchange these notes
(section 5, `n` is the note's name):

1. Newcomer: `ask` `{name, commit}`. `commit` = SHA-256(`prose-live/1 door commit` || `P` || `r`), with `P` the
   newcomer's new P-256 public key (65 bytes, uncompressed) and `r` 32 random bytes.
2. Host: `answer` `{to, key}`: the host's own new P-256 public key `Q`, made for this newcomer. `to` is the
   newcomer's sender id.
3. Newcomer: `reveal` `{key, r}`: `P` and `r`. The host checks them against `commit`.
4. Both show the same four words, from SHA-256(`prose-live/1 door words` || `P` || `Q` || `r`): one word of
   a list of 256 for each of its first four bytes. The host sees "Someone calling themselves … wants to
   join" and chooses.
5. Host: `in` `{to, sealed}`, or `no` `{to}`. `sealed` is the session's invitation under AES-256-GCM; its key
   is HKDF-SHA-256 of the ECDH secret of `P` and `Q`, salt `L`, info `door seal` || `P` || `Q`. That
   key seals one message, so the nonce is twelve zero bytes.
6. The newcomer opens it, says `got`, leaves the door, and joins the session. The host ends the door session when
   someone has come in (after their `got`, or 5 seconds), the link is taken back or the live session ends.

A forwarded link therefore gives a place at the door and nothing more, and someone who records the relay's
traffic and gets the link later still can't work out `S`: both private keys are gone. The commitment in step
1 stops someone in the middle from trying keys until the four words agree; they have one chance in 2^32.
Being in the middle takes both the link and the relay.

## 3. Frames

A sealed message is one binary WebSocket message:

| Bytes | |
|---|---|
| 0 | version: 1 |
| 1 | kind: 1 log, 2 presence |
| 2–9 | number: the place in the log; 0 for presence |
| 10–25 | sender id |
| 26–33 | counter: 1, 2, 3 … for every message this sender seals, of either kind |
| 34– | AES-256-GCM ciphertext, then its 16-byte tag |

- **Key:** the sender's log key or presence key. **Nonce:** four zero bytes || counter. A sender id is never
  used by two copies and a counter is never used twice by a sender, so no nonce repeats under a key. A
  message that has to be sealed again (section 5) takes the next counter.
- **Additional data:** log: bytes 0–33 || the chain value before this message (section 4). Presence: bytes
  0–33.
- **Plaintext:** one byte of flags (1: the content is compressed, raw DEFLATE), the content's length (4
  bytes), the content (JSON text), zeros. The zeros bring the plaintext to a power of two from 256 bytes to
  64 KiB, and to a multiple of 64 KiB above, so sizes say little. A receiver stops at 32 MiB of content.

The primitives are the web view's own Web Crypto (SHA-256, HKDF, AES-GCM, ECDH P-256).

## 4. The chain

Each member keeps a running hash of the log:

```
chain(0) = SHA-256("prose-live/1 chain start" || session id's 16 bytes)
chain(n) = SHA-256("prose-live/1 chain" || chain(n-1) || the whole frame n)
```

A log message is sealed with `chain(n-1)` in its additional data, so it opens only for a member with exactly the
same messages before it, in the same order. Presence messages carry the sender's `n` and `chain(n)`, and
every member compares them with its own. Two members given different logs therefore find out with the
first message of either kind that crosses between them.

A member **stops** for good, says why, and never applies the message when:

| Why | What was seen |
|---|---|
| `altered` | A log message with the next number doesn't open: changed, renumbered, sealed on another history, or not from this session |
| `forked` | A second, different message with a number already had, or another member's `chain(n)` differs |
| `lost` | The relay's last number is lower than one it has already given out |
| `withheld` | Another member has message `n` and the relay, asked afterwards, says the log ends before `n` |
| `protocol` | The relay, or a member, sent something that isn't in this document |

## 5. The log

The relay's rule is the whole of the ordering: **a log frame is accepted only if its number is the last
number plus one.** The first to arrive with a number gets it; the other is refused, receives what it had
missed, and tries again after it. A member has one log message on its way at a time.

Content of a log message, as JSON:

- Steps: `{"k": "s", "v": <version>, "c": <client id>, "s": [<step>, …]}`. `v` is the number of steps in the
  log before these. Since a frame is only accepted on top of everything its sender had seen, `v` always equals
  the receiver's own count; anything else is `protocol`. A refused member rebases its steps on what
  came and sends them anew (the editor's collaboration module does this).
- Notes: `{"k": "n", "n": <name>, "d": <anything>}`, for what must be ordered and kept but isn't a step: the
  document as the session starts, a save, the door's messages. A refused note is sealed again and sent after
  what came.

**The notes of a session** (what they are for: [design.md](design.md), "Writing together"):

| `n` | `d` | |
|---|---|---|
| `doc` | `{id, at, v, i, of, text}` | A part of the whole document, as JSON, as it was at the place `at` (null: the beginning) |
| `here` | `{name, id, file, began, was?}` | Someone is in: whether they have the shared file, whether they started; `was`, the sender id they had before prose stopped |
| `left` | `{}` | They have left |
| `keeper` | `{to}` | Who has the starter's duties from here on, by sender id |
| `track` | `{on}` | The one Track Changes switch |
| `settings` | `{settings, meta, name}` | The document's settings and Document Info, from whoever has the duties |
| `save?` | `{id}` | A save asked for |
| `saved` | `{v, mark, saved, by, ids, last}` | The shared file has the document at version `v`; `ids`, the asks it answers; `last`, the session ends with it |
| `unsaved` | `{ids, last}` | A save that didn't happen |
| `returned` | `{n}` | What someone wrote during a long time away came in tracked |
| `end?` | `{}` | An end for everyone, asked of whoever has the duties |
| `close`, `done` | `{}` | The end begins: everyone sends what they have and stops; the others' answer |

**Joining later.** Whoever joins at `from` takes `from.chain` as the running hash there and checks every frame after it
(section 4), the document's among them. Those frames are sealed and chained like any other, so a relay can neither
make up a document nor pass off an older one: a frame from elsewhere in the log doesn't open in that place.

**Turns.** Someone near the relay who writes without a pause could always be first. So whoever is refused because
others came first has the next number to themselves for up to a second: anyone else who sends it meanwhile gets
`refused` with `"why": "turn"`, and sends the same bytes again after 0.1 s, unless a message with that number has come by then.

**What was on its way when a connection broke** is settled by the log: the member asks for everything since the
last number it has. If its own frame is there, it was accepted. If the log ends before it, it sends the
very same bytes again. A relay that is sent the frame it already holds under that number answers `ok`. So a
message is never in the log twice.

## 6. Presence

Content: `{"d": <the application's: name, cursor>, "at": [n, "<chain(n), base64url>"], "heard": [<sender id>, …],
"bye": true?}`. Sent when it changes (at most every 150 ms) and every 5 seconds besides. The relay passes it to the
other members and never stores it; it may drop it.

- A receiver takes a presence message only if its counter is higher than the last from that sender.
- What prose puts in `d` besides the name: `alike` (a version and a checksum of the text there, so two copies that
  differ are noticed) and `cur`, where the sender's cursor is: `[version, anchor, head, kind]`, positions in the text at that
  version, kind `t` (text), `n` (a figure, an equation) or `c` (a table's cells). Absent while it isn't known.
- `heard` holds the sender ids heard from in the last 20 seconds. A person is shown as here only once their presence names
  the receiver's own sender id, which is new for each joining: an old recording can't.
- After 20 seconds without one, a person is no longer shown as here. `bye` says so at once.

## 7. Talking to the relay

`GET <relay address>/v1/<session id>` as a WebSocket over TLS. prose refuses an address without TLS, except
one on the same computer (`localhost`, `127.0.0.1`, `[::1]`), for tests. Control messages are JSON text:

| From a member | |
|---|---|
| `{"t": "hello", "versions": [1], "auth": <token, base64url>, "sender": <sender id, hex>}` | First message, within 10 s. With `"create": true` it makes the session if it isn't there; `"code"` is then the relay's own starting code, if it asks for one |
| `{"t": "since", "n": N, "q": q}` | Send the log after number N |
| `{"t": "ping"}` | |
| `{"t": "end"}` | Forget the session now |

| From the relay | |
|---|---|
| `{"t": "welcome", "version": 1, "last": n, "limits": {…}}` | Answer to `hello`; `version` is the highest both know |
| the frames asked for, then `{"t": "upto", "n": n, "last": n, "q": q}` | Answer to `since`. If `n` is less than `last`, ask again |
| `{"t": "ok", "n": n}` | Your frame `n` is in the log, on disk |
| `{"t": "refused", "n": n, "last": n}` | It isn't: the log has gone on. `"why": "full"`: the log may not grow any more. `"why": "turn"`: section 5 |
| `{"t": "pong"}` | |
| `{"t": "error", "code": …}`, then the connection closes | |

After its first `upto` with `n` = `last`, a member also gets every new frame from the others as it is accepted.

Error codes: `no-session` (never there, forgotten, or the wrong token: the relay doesn't say which), `code`
(starting needs the right code), `version`, `full` (two members are already in), `too-big`, `slow` (too many
messages), `busy` (too many sessions, for the address or the relay), `ended`, `bad` (not understood), `replaced`
(the same sender connected again). After `full`, `slow`, `busy`, `bad`, `replaced` and a broken connection prose tries again by itself, a
while later each time; after the others it doesn't.

**What the relay keeps:** for each session its id, the SHA-256 of its token, when the last member left, and the log's
frames. A frame is on disk before anyone is told of it. A session is deleted a day after its last member
left, or at `end`.

| Limit (the relay can be set to others) | |
|---|---|
| Members of a session | 2 |
| One message | 1 MiB |
| One presence message | 16 KiB |
| A session's log | 64 MiB, 200,000 messages |
| Messages from a member | 40 a second, 400 at once (a `since` counts as 10) |
| New sessions from an address | 30 an hour |
| Connections from an address | 20 |
| Sessions held | 500 |

A session's log that is full ends live typing for that session; both copies have the whole text, and a new
session can be started.

## 8. When the relay can't be reached

prose goes on as if alone: typing, saving and combining at a save work with no relay. It tries again after half a second,
then twice as long each time up to 30 seconds, each time shortened by a random part so that members don't all come
back in the same moment, and at once when the computer says it is online. On return it asks for what it
missed. How long it was away is in the status, so the editor can choose between following and combining.

## 9. What a relay that is broken into, or dishonest, can do

**It can learn:** that a session exists, when it began and ended, its members' internet addresses, what a web
browser sends when it connects (its kind and version, language, and the local port of the editor's page), when messages are
sent and their rounded sizes, and so roughly who writes when and how much. It sees which messages are
presence.

**It can do:** refuse service, delay, or stop passing messages on; forget a session; choose which of two
messages sent at the same moment comes first; keep the sealed messages for ever. Kept messages are of use only to
someone who also gets the session key.

**It can't, without being noticed:** read a message, change one, make one up, repeat one, leave one out and go on,
change the order, or give the two members different logs. Each of those stops the session (section 4).

**It can hide one thing for a while:** if it stops passing on *everything* from one member, presence too, the
other sees exactly what they would see if that member's connection had failed: "not here" after 20 seconds.
Neither side is given a false text; each has the common text up to then and its own words since.

**Not covered:** a member who misuses the key (they could write under the other's sender id, which in a session of
two is seen at once by the one whose id it is, but a larger session would need signatures); someone who can read the
shared folder; a computer that is broken into; and hiding that two addresses use the same relay. A
session's messages can all be read by whoever gets its key later: keys aren't changed during a session.
