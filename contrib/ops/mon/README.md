# mon: the fleet's firewalls on a dashboard

Prometheus and Grafana for as long as you want to look, with nothing to
install on a machine and nothing kept afterwards.

```sh
make mon
```

| | |
|---|---|
| Grafana, with the fleet dashboard as its home page | http://127.0.0.1:3000 |
| Prometheus, with pfw's alert rules loaded | http://127.0.0.1:9090 |

Both are on this machine only, and Grafana asks for no login. `make mon-down`
stops it and forgets every sample.

## How it reaches a machine

pfw answers on `127.0.0.1:9477` of its own machine. That port has no login,
and whoever reaches it can change the policy as well as read the metrics, so
it is not opened and not forwarded. The `exporter` container instead logs in
to each machine of `inventory/` over SSH, as the deploy does, opens a channel
to that port, asks for `/metrics` and nothing else, and hands the answer to
Prometheus. A machine added to `inventory/` is scraped within half a minute.

It checks each machine against the fleet's `known_hosts`, and needs:

- **To reach the machines**: run it where SSH to them works.
- **A key they accept.** `~/.ssh/id_ed25519` unless you say otherwise.
- **`AllowTcpForwarding`** left on in the machines' `sshd_config`, as it is
  unless someone turned it off.

| variable | what it changes | default |
|---|---|---|
| `MON_SSH_KEY` | the private key file; one with a passphrase will not do | `~/.ssh/id_ed25519` |
| `MON_SSH_AUTH_SOCK` | an SSH agent's socket, used in place of the key; with Docker Desktop that is `/run/host-services/ssh-auth.sock` | none |
| `MON_SSH_USER` | the user, for a machine whose file names none | yours |
| `MON_GRAFANA_PORT`, `MON_PROMETHEUS_PORT` | the ports on this machine | 3000, 9090 |
| `PFW_PORT` | pfw's port on the machines | 9477 |

Every series carries `instance`, the machine's name in `inventory/`, with
`fleet_group` and `fleet_tags` beside it. A machine that does not answer has
`up == 0`; `make mon-logs` and
http://127.0.0.1:9090/targets say why.

The first samples take half a minute to arrive and the rates a minute more,
so a dashboard opened at once says "No data" for a moment. It opens on the
last 15 minutes.

There are two dashboards. `pfw fleet` (`grafana/dashboards/fleet.json`) is
the home page and is this directory's own: every machine at once, with
`group` and `machine` to narrow it. `pfw` is one firewall, closely, and is
linked from the top of the other.

That one and the alert rules are copies of `contrib/grafana/pfw.json`
and `contrib/prometheus/alerts.yml` in github.com/yeet-src/pfw, the
dashboard but for the span it opens on. The alerts
are only evaluated: nothing here sends them anywhere.
