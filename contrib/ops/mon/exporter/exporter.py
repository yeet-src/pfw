"""The fleet's firewalls, as targets Prometheus can scrape from one place.

pfw answers on 127.0.0.1 of its own machine, on a port with no login where
the same reach that reads the metrics can change the policy. So nothing is
forwarded: for each scrape this opens a channel over SSH to that port, asks
for /metrics and nothing else, and hands back what came.

  /targets            the machines in inventory/, for http_sd_configs
  /probe?target=NAME  the metrics of one of them
"""

import glob
import http.client
import io
import json
import os
import re
import stat
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

INVENTORY = "/fleet/inventory"
KNOWN_HOSTS = "/fleet/known_hosts"
KEY, AGENT = "/ssh/key", "/ssh/agent.sock"
PFW_PORT = os.environ.get("PFW_PORT", "9477")
REQUEST = b"GET /metrics HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"


def hosts():
    """The machines, by name: where SSH finds each, its group and its tags."""
    found = {}
    for path in sorted(glob.glob(f"{INVENTORY}/*.yml")):
        with open(path, encoding="utf-8") as file:
            text = file.read()
        groups = re.findall(r"^([A-Za-z_][A-Za-z0-9_]*):$", text, re.M)
        field = lambda key: next(iter(re.findall(rf"^ +{key}: *(\S+)", text, re.M)), "")
        name = os.path.basename(path)[: -len(".yml")]
        if groups and field("ansible_host"):
            found[name] = {
                "host": field("ansible_host"),
                "user": field("ansible_user") or os.environ.get("MON_SSH_USER", ""),
                "port": field("ansible_port"),
                "group": groups[0],
                "tags": groups[1:],
            }
    return found


def credentials():
    """An agent when one was given, else the key, as a copy only we can read."""
    if os.path.exists(AGENT) and stat.S_ISSOCK(os.stat(AGENT).st_mode):
        return [], {"SSH_AUTH_SOCK": AGENT}
    mine = "/tmp/key"
    if not os.path.exists(mine):
        with open(KEY, "rb") as given, open(os.open(mine, os.O_WRONLY | os.O_CREAT, 0o600), "wb") as kept:
            kept.write(given.read())
    return ["-i", mine, "-o", "IdentitiesOnly=yes"], {}


def metrics(host):
    """What the firewall on `host` publishes, and the type it says it is."""
    identity, env = credentials()
    command = [
        "ssh", "-T", *identity,
        "-o", "BatchMode=yes",
        "-o", "ConnectTimeout=5",
        "-o", "StrictHostKeyChecking=yes",
        "-o", f"UserKnownHostsFile={KNOWN_HOSTS}",
        # One connection a machine is kept, so a scrape is one channel on it.
        "-o", "ControlMaster=auto", "-o", "ControlPath=/tmp/%C", "-o", "ControlPersist=120",
        *(["-p", host["port"]] if host["port"] else []),
        "-W", f"127.0.0.1:{PFW_PORT}",
        f"{host['user']}@{host['host']}" if host["user"] else host["host"],
    ]
    ssh = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={**os.environ, **env})
    late = threading.Timer(12, ssh.kill)
    late.start()
    try:
        # The request is left open: pfw hangs up on a sender that has, and
        # it is pfw closing its end that says the answer is whole.
        ssh.stdin.write(REQUEST)
        ssh.stdin.flush()
        sent = ssh.stdout.read()
        ssh.stdin.close()
        said = ssh.stderr.read().decode(errors="replace").strip()
        ssh.wait()
    finally:
        late.cancel()
    if not sent:
        raise RuntimeError(said or "pfw sent nothing back")

    class Answer:
        def makefile(self, *_):
            return io.BytesIO(sent)

    answer = http.client.HTTPResponse(Answer())
    answer.begin()
    if answer.status != 200:
        raise RuntimeError(f"pfw answered {answer.status} for /metrics")
    return answer.read(), answer.getheader("Content-Type", "text/plain; version=0.0.4")


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body, kind="text/plain; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/targets":
            listed = [
                {"targets": [name], "labels": {"fleet_group": host["group"], "fleet_tags": ",".join(host["tags"])}}
                for name, host in hosts().items()
            ]
            return self.reply(200, json.dumps(listed).encode(), "application/json")
        if url.path != "/probe":
            return self.reply(404, b"/targets, or /probe?target=NAME\n")

        # Only a machine of the inventory: the name never reaches a shell.
        host = hosts().get(parse_qs(url.query).get("target", [""])[0])
        if host is None:
            return self.reply(404, b"No such machine in inventory/\n")
        try:
            body, kind = metrics(host)
        except (RuntimeError, OSError, subprocess.TimeoutExpired, http.client.HTTPException) as error:
            return self.reply(502, f"{error}\n".encode())
        return self.reply(200, body, kind)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    print("pfw-mon exporter: the machines of", INVENTORY, "on :9478", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 9478), Handler).serve_forever()
