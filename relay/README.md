# The relay for writing together

When two people write in one document at the same time, their copies of prose send each edit to a relay, which
puts the edits in one order and passes them on. The edits are sealed before they leave prose, and the relay has no
key: it holds a numbered list of sealed messages and forgets it a day after the last person has left. What it can
and can't learn or do is in [the protocol](../docs/live-protocol.md), section 9.

The relay isn't part of the prose people install (`.gitattributes` leaves this folder out of a release). Whoever
starts sessions needs the address of one; whoever joins gets it with the invitation.

There are two, with one protocol and the same tests:

| | [`relay.py`](relay.py) | [`cloudflare/`](cloudflare/) |
|---|---|---|
| Runs on | Any computer with Python 3.11 or newer that the internet can reach | Cloudflare Workers, with a Durable Object for each session |
| Needs | Nothing to install; a web server before it for TLS | A Cloudflare account |
| Upkeep | The computer's, and its web server's | None |

## relay.py

```sh
python3 relay.py
```

listens on `127.0.0.1:8787` and keeps its sessions in `./relay-data`. `python3 relay.py --help` lists the settings;
each can also be given as `RELAY_<NAME>`. Worth setting:

- `RELAY_CODE`: a code of your own that prose must give to *start* a session, so that strangers can't use the relay.
  Joining needs no code.
- `RELAY_BEHIND_PROXY=1`: behind the web server below, so that the limits count people's own addresses. Only
  with a proxy that every connection comes through.

**TLS.** prose refuses a relay without it, except on the same computer. The relay leaves it to a web server on the
same machine that passes WebSockets on. With [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy), which gets and renews
the certificate by itself, the whole `Caddyfile` is:

```
relay.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

The machine needs a name that points to it, and ports 80 and 443 open. The address for prose is then
`relay.example.org`.

**As a service** (Linux with systemd), `/etc/systemd/system/prose-relay.service`:

```ini
[Unit]
Description=prose relay
After=network.target

[Service]
ExecStart=/usr/bin/python3 /opt/prose-relay/relay.py
Environment=RELAY_DATA=/var/lib/prose-relay RELAY_BEHIND_PROXY=1
EnvironmentFile=/etc/prose-relay.env
DynamicUser=yes
StateDirectory=prose-relay
Restart=always
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes

[Install]
WantedBy=multi-user.target
```

with `RELAY_CODE=…` in `/etc/prose-relay.env` (readable by root only), then `systemctl enable --now prose-relay`.

**Looking after it.** `GET /health` answers `{"ok": true, …}`. Each event is a line of JSON on standard output, with
no message, token or address in it. If whatever reads those lines stops, lines are left out (and counted), and the relay
goes on. To update, replace `relay.py` and restart the service: sessions are on disk,
every message before anyone is told of it, and prose comes back by itself. One relay at a time can use a data folder.
A relay that is stopped, killed or loses its power loses nothing it has confirmed.

## cloudflare/

`npx wrangler dev` in that folder runs it on your own computer, with no account. Deploying is `npx wrangler
deploy`, or connecting the repository in the dashboard (Workers & Pages, root directory `relay/cloudflare`). Settings, as
variables of the Worker: `RELAY_CODE` (as a secret; the same as above) and `RELAY_PLACE` (`eu` or `us`: sessions run and are kept
there only; to be set before the first session, since those begun elsewhere are no longer found).

It has no limits for each address: use `RELAY_CODE`. One message in the log is one row written. The rest of the limits are at the top of `src/worker.js`.

## Tests

- `python -m pytest tests/test_live_relay.py`: relay.py against broken and hostile connections, and the
  protocol's values worked out with another library.
- `node --test editor/tests/livetransport.test.mjs`: two people through the relay on good and bad networks, through
  restarts, and past a relay that cheats. `LIVE_MESSAGES=10000` sends that many in each kind of bad network;
  `LIVE_HOSTED=ws://127.0.0.1:8787` runs the hosted relay's tests against `wrangler dev`.
