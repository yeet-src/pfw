#!/bin/sh
# The pfw command, where it needs no firewall: its help, its settings, its
# remotes, pulling, naming a policy, the options it refuses, and what it
# offers the shell to complete. Settings, cache and remotes are a temporary
# directory's, the remote is a git repository made here, and the service
# address is one nothing listens on, so no firewall is asked or changed.
#
#   sh test/cli.sh
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

export PFW_CONFIG="$root/config/config"
export PFW_CACHE="$root/cache"
export PFW_URL=ws://127.0.0.1:1/ctl
export PFW_SERVICE=pfw-cli-test
export NO_COLOR=1
pfw() { "$here/bin/pfw" "$@"; }

failures=0
pass() { printf 'ok    %s\n' "$1"; }
fail() {
	printf 'FAIL  %s\n' "$1"
	[ -z "${2:-}" ] || printf '      got: %s\n' "$2"
	failures=$((failures + 1))
}
# has NAME TEXT WANTED: TEXT holds WANTED.
has() {
	case $2 in *"$3"*) pass "$1" ;; *) fail "$1" "$2" ;; esac
}
lacks() {
	case $2 in *"$3"*) fail "$1" "$2" ;; *) pass "$1" ;; esac
}
# One a line, as one space-separated line.
flat() { tr '\n' ' ' | sed 's/ $//'; }
# refuses NAME WANTED COMMAND...: the command fails, saying WANTED.
refuses() {
	label=$1 wanted=$2
	shift 2
	if said=$("$@" 2>&1); then fail "$label (it did not fail)" "$said"; else has "$label" "$said" "$wanted"; fi
}

# ---- a remote to pull from --------------------------------------------------

repo=$root/repo
mkdir -p "$repo/http" "$repo/baseline"
cat >"$repo/http/web.pfc" <<'PFC'
// @description Guards a web port.
// @knob port  The port to guard.
filter {
  if (dport != knob("port") ?? 80) decide pass;
  if (kstr("bad_host")) decide drop("blocked_host");
  decide pass;
}
PFC
printf 'filter { decide pass; }\n' >"$repo/baseline/pass.pfc"
git -C "$repo" init --quiet
git -C "$repo" add .
git -C "$repo" -c user.name=test -c user.email=test@example.com commit --quiet -m policies

# ---- help and version -------------------------------------------------------

said=$(pfw help)
for word in 'pfw setup' 'pfw confirm' 'pfw rollback' 'pfw logs' 'pfw upgrade' 'pfw uninstall' '--confirm [TIME]'; do
	has "help lists $word" "$said" "$word"
done
has 'help gives each command a line, with what it does' "$(printf '%s\n' "$said" | grep '^  pfw up ' | tr -s ' ')" ' pfw up apply the pfw service from its build, and start it'
# The shell takes the last of two functions with one name, and says nothing.
lacks 'no function of pfw is defined twice' "$(grep -oE '^[a-z_]+\(\)' "$here/bin/pfw" | sort | uniq -d)" '()'
has 'the version of a build of one'"'"'s own is dev' "$(pfw --version)" 'pfw dev'

# ---- settings ---------------------------------------------------------------

pfw config set service other >/dev/null 2>&1
has 'a setting that was set is read back' "$(PFW_SERVICE='' pfw config get service)" 'other'
has 'the environment wins over the file' "$(pfw config get service)" 'pfw-cli-test'
pfw config unset service >/dev/null
has 'an unset setting is its default' "$(PFW_SERVICE='' pfw config get service)" 'pfw'
refuses 'an unknown setting is refused' 'which setting?' pfw config get nope

# ---- remotes and pulling ----------------------------------------------------

has 'the public rules are there to begin with' "$(pfw remote ls 2>&1)" 'https://github.com/yeet-src/pfw-rules.git'
pfw remote rm rules >/dev/null
pfw remote add local "$repo" >/dev/null
has 'a remote that was added is listed, not pulled' "$(pfw remote ls)" 'not pulled'
refuses 'a remote is not added twice' 'already a remote named local' pfw remote add local "$repo"
refuses 'a remote'"'"'s name is plain' 'letters, digits' pfw remote add 'a b' "$repo"
has 'pull clones it and counts its policies' "$(pfw pull)" '2 policies'
has 'pull again finds nothing new' "$(pfw pull)" 'up to date'
has 'pull says where to go next' "$(pfw pull)" 'pfw apply NUMBER'
refuses 'pull of an unknown remote is refused' 'no such remote' pfw pull nope

# ---- naming a policy --------------------------------------------------------

said=$(pfw ls 2>&1) || true
has 'ls without a service says so' "$said" 'not reachable'
has 'ls without a service still numbers the policies' "$said" '2 local:http/web.pfc'
refuses 'a number past the list is refused' 'no policy numbered 9' pfw apply 9
refuses 'a policy that is not there is refused' 'no such policy: local:nope.pfc' pfw apply local:nope.pfc
refuses 'a remote that is not there is refused' 'no such remote: nope' pfw apply nope:http/web.pfc
refuses 'a file that is not there is refused' 'no such file' pfw apply -f "$root/nope.pfc"
refuses 'apply reaches for the service last' 'not reachable' pfw apply local:http/web.pfc
refuses 'apply on trial names the policy the same way' 'not reachable' pfw apply --confirm 5m 2
refuses 'a time may come before the policy or after it' 'not reachable' pfw apply 2 --confirm

# ---- options that are refused -----------------------------------------------

refuses '--confirm is for apply and enforce' '--confirm goes with apply and enforce' pfw status --confirm
refuses 'unshadow, the old name of enforce, is still taken' 'not reachable' pfw unshadow --confirm 5m
refuses '--confirm is not for clear' '--confirm goes with apply and enforce' pfw clear --confirm 10m
refuses 'confirm takes no argument' 'pfw confirm' pfw confirm now
refuses 'setup has no --json' 'no --json' pfw --json setup
refuses 'setup refuses an option it does not know' 'pfw setup takes' pfw setup --nope
refuses 'upgrade from the source tree is refused' 'runs from its source tree' pfw upgrade
refuses 'uninstall from the source tree is refused' 'runs from its source tree' pfw uninstall --yes
refuses 'upgrade refuses an option it does not know' 'pfw upgrade takes' pfw upgrade --nope
[ -d "$PFW_CACHE" ] && pass 'a refused uninstall removed nothing' || fail 'a refused uninstall removed the cache'

# ---- completion -------------------------------------------------------------

offers() { pfw __complete "$@" | flat; }

said=$(offers '')
for word in setup confirm rollback apply knob new hosts menuconfig --json; do has "the commands offered include $word" " $said " " $word "; done
has 'global options are stepped over' " $(offers --json '') " ' status '
has 'apply offers the policies and its options' "$(offers apply '')" 'local:baseline/pass.pfc local:http/web.pfc --confirm -f'
has 'apply --confirm offers times, then the policies' "$(offers apply --confirm '')" '5m 10m 30m 1h local:baseline/pass.pfc'
has 'apply -f offers nothing: the shell completes a file' "[$(offers apply -f '')]" '[]'
has 'enforce offers --confirm' "$(offers enforce '')" '--confirm'
has 'enforce --confirm offers times' "$(offers enforce --confirm '')" '5m 10m 30m 1h'
has 'pull offers the remotes' "$(offers pull '')" 'local'
has 'ls offers the remotes and its filters' "$(offers ls '')" 'local --tag --severity --check'
has 'ls --severity offers the levels' "$(offers ls --severity '')" 'critical high medium low'
has 'remote offers its commands' "$(offers remote '')" 'add ls rm'
has 'remote rm offers the remotes' "$(offers remote rm '')" 'local'
has 'knob offers its commands' "$(offers knob '')" 'ls set unset'
has 'knob set offers the policies' "$(offers knob set '')" 'local:http/web.pfc'
has 'knob set POLICY offers that policy'"'"'s knobs' "$(offers knob set local:http/web.pfc '')" 'bad_host port'
has 'knob unset by number offers the same' "$(offers knob unset 2 '')" 'bad_host port'
has 'a policy with no knobs offers none' "[$(offers knob set local:baseline/pass.pfc '')]" '[]'
has 'config offers its commands' "$(offers config '')" 'ls get set unset'
has 'config set offers the settings' "$(offers config set '')" 'url service source cache yeet'
has 'setup offers its options' "$(offers setup '')" '--iface --policy --knob --yes'
has 'setup --policy offers the policies' "$(offers setup --policy '')" 'local:http/web.pfc'
has 'uninstall offers its options' "$(offers uninstall '')" '--yes --purge'
has 'a command with nothing to offer offers nothing' "[$(offers status '')]" '[]'
if [ -d /sys/class/net ]; then has 'attach offers the interfaces' " $(offers attach '') " ' lo '; fi

# A fleet: the repository `new` makes, and the machines `hosts` keeps in it.
# --no-scan, so no machine is asked for its SSH host key.
fleet="$root/fleet"
has 'new makes a fleet' "$(pfw new "$fleet")" 'a fleet at'
for made in inventory/group_vars/servers.yml policies/http/scrapers.pfc .github/workflows/deploy.yml AGENTS.md .git/HEAD; do
	if [ -e "$fleet/$made" ]; then pass "the fleet has $made"; else fail "the fleet has no $made"; fi
done
refuses 'new leaves a directory that holds something alone' 'not empty' pfw new "$fleet"
has 'a fleet starts with no hosts' "$(pfw -C "$fleet" hosts ls)" 'no hosts'
has 'hosts add says where the host is and its group' "$(pfw -C "$fleet" hosts add edge-1 deploy@203.0.113.10:2222 --canary --no-scan)" 'edge-1 = deploy@203.0.113.10:2222  in servers, a canary'
has 'a host is a file Ansible reads' "$(flat <"$fleet/inventory/edge-1.yml")" 'servers:   hosts:     edge-1:       ansible_host: 203.0.113.10       ansible_user: deploy       ansible_port: 2222 canary:   hosts:     edge-1:'
has 'a group not there yet is made, in shadow mode' "$(pfw -C "$fleet" hosts add build-1 10.0.4.20 --group internal --no-scan)" 'a new group: inventory/group_vars/internal.yml'
has 'the new group is in shadow mode' "$(cat "$fleet/inventory/group_vars/internal.yml")" 'pfw_shadow: true'
has 'hosts ls lists them with their groups' "$(pfw -C "$fleet" hosts ls | flat)" 'build-1  10.0.4.20                 internal   edge-1   deploy@203.0.113.10:2222  servers, a canary'
has 'hosts finds the fleet from inside it' "$(cd "$fleet/policies" && pfw hosts ls)" 'edge-1'
has 'an IPv6 address has no port taken from it' "$(pfw -C "$fleet" hosts add six root@2001:db8::1 --group servers --no-scan)" 'six = root@2001:db8::1  in servers'
refuses 'two groups, and none said, is refused' 'say which group' pfw -C "$fleet" hosts add other 10.0.4.21 --no-scan
refuses 'a host is added once' 'already a host named edge-1' pfw -C "$fleet" hosts add edge-1 10.0.0.1 --no-scan
refuses 'a host name Ansible keeps is refused' 'keeps for itself' pfw -C "$fleet" hosts add all 10.0.0.1 --group servers --no-scan
refuses 'a host name with a slash is refused' "a host's name is" pfw -C "$fleet" hosts add ../x 10.0.0.1 --group servers --no-scan
refuses 'a group name with a dash is refused' "a group's name is" pfw -C "$fleet" hosts add y 10.0.0.1 --group my-group --no-scan
refuses 'a port that is not a number is refused' 'a port is a number' pfw -C "$fleet" hosts add y 10.0.0.1:ssh --group servers --no-scan
# Tags: marks of the person's own, each a group Ansible can be limited to.
has 'hosts add takes tags' "$(pfw -C "$fleet" hosts add web-9 10.0.9.9 --group servers --tag prod,web --no-scan)" 'web-9 = 10.0.9.9  in servers  #prod #web'
has 'a tag is a group in the host'"'"'s file' "$(flat <"$fleet/inventory/web-9.yml")" 'prod:   hosts:     web-9: web:   hosts:     web-9:'
has 'hosts tag marks the hosts named, by pattern too' "$(pfw -C "$fleet" hosts tag stage 'build-*' six | flat)" 'build-1 tagged stage ✔ six tagged stage'
has 'tagging again says so and changes nothing' "$(pfw -C "$fleet" hosts tag stage six)" 'six is tagged stage already'
pfw -C "$fleet" hosts user web-9 admin >/dev/null
has 'hosts user changes who a deploy logs in as' "$(pfw -C "$fleet" hosts ls)" 'admin@10.0.9.9'
has 'and leaves the tags after it' "$(flat <"$fleet/inventory/web-9.yml")" 'ansible_user: admin prod:'
pfw -C "$fleet" hosts user web-9 ubuntu >/dev/null
has 'once, when it is changed again' "$(grep -c ansible_user "$fleet/inventory/web-9.yml")" '1'
pfw -C "$fleet" hosts user web-9 - >/dev/null
lacks 'and - takes it away' "$(cat "$fleet/inventory/web-9.yml")" 'ansible_user'
pfw -C "$fleet" hosts interfaces web-9 ens5 ens6 >/dev/null
has 'hosts interfaces are a machine'"'"'s own' "$(flat <"$fleet/inventory/web-9.yml")" 'pfw_interfaces: [ens5, ens6] prod:'
pfw -C "$fleet" hosts interfaces web-9 - >/dev/null
lacks 'and - leaves them to its group' "$(cat "$fleet/inventory/web-9.yml")" 'pfw_interfaces'
refuses 'an interface that is not a name is refused' 'not the name of an interface' pfw -C "$fleet" hosts interfaces web-9 'a;b'
refuses 'a user that is not a name is refused' "a user's name is" pfw -C "$fleet" hosts user web-9 'a b'
refuses 'a user of no machine is refused' 'no such host' pfw -C "$fleet" hosts user nope admin
has 'hosts ls shows the tags' "$(pfw -C "$fleet" hosts ls)" 'servers, a canary'
has 'hosts ls --tag lists the hosts with it' "$(pfw -C "$fleet" hosts ls --tag stage | flat)" 'build-1  10.0.4.20         internal  #stage   six      root@2001:db8::1  servers  #stage'
has 'hosts untag takes it off' "$(pfw -C "$fleet" hosts untag stage build-1)" 'build-1 no longer tagged stage'
lacks 'and the file no longer has it' "$(cat "$fleet/inventory/build-1.yml")" 'stage'
has 'the rest of the file is as it was' "$(flat <"$fleet/inventory/build-1.yml")" 'internal:   hosts:     build-1:       ansible_host: 10.0.4.20'
has 'a tag nothing has lists nothing' "$(pfw -C "$fleet" hosts ls --tag nope)" 'no host is tagged nope'
refuses 'a group is not a tag as well' 'cannot be a tag as well' pfw -C "$fleet" hosts tag servers six
refuses 'a tag is not a group as well' 'cannot be a group as well' pfw -C "$fleet" hosts add z 10.0.0.9 --group prod --no-scan
refuses 'a tag with a dash is refused' 'a tag is letters' pfw -C "$fleet" hosts tag my-tag six
refuses 'tagging a host not there is refused' 'no host is named nobody' pfw -C "$fleet" hosts tag prod nobody
has 'a tag with settings of its own is not a group to put hosts in' "$(printf 'pfw_shadow: false\n' >"$fleet/inventory/group_vars/prod.yml" && offers -C "$fleet" hosts add x --group '')" 'internal servers'
has 'hosts tag offers the tags, then the hosts' "$(offers -C "$fleet" hosts tag '' | flat) / $(offers -C "$fleet" hosts tag prod '' | flat)" 'canary prod stage web / build-1 edge-1 six web-9'
pfw -C "$fleet" hosts rm web-9 >/dev/null

has 'hosts rm takes one out' "$(pfw -C "$fleet" hosts rm six)" 'removed six'
lacks 'and it is gone from the list' "$(pfw -C "$fleet" hosts ls)" 'six'
refuses 'hosts rm of a host not there is refused' 'no such host' pfw -C "$fleet" hosts rm six
refuses 'hosts outside a fleet says so' 'is not a fleet' pfw -C "$root" hosts ls
refuses '-C goes with hosts only' 'goes with hosts' pfw -C "$fleet" remote ls
has 'hosts offers its commands' "$(offers hosts '')" 'add ls rm tag untag user interfaces inventory import'
has 'hosts import offers where from' "$(offers hosts import '')" 'tailscale aws'
has 'hosts import aws offers its options' "$(offers -C "$fleet" hosts import aws '')" '--tag --group --user --no-scan --dry-run --region --private'

# Importing asks the tailscale and aws commands. Here they are two scripts
# that answer as the real ones do, so no tailnet or account is asked.
mkdir -p "$root/stub"
cat >"$root/stub/tailscale" <<'STUB'
#!/bin/sh
cat <<'JSON'
{"Self": {"HostName": "Laptop", "DNSName": "laptop.tail1.ts.net.", "OS": "macOS", "TailscaleIPs": ["100.64.0.1"]},
 "Peer": {
  "a": {"HostName": "Web 1", "DNSName": "web-1.tail1.ts.net.", "OS": "linux", "TailscaleIPs": ["100.64.0.2"], "Tags": ["tag:edge"]},
  "b": {"HostName": "db-1", "DNSName": "", "OS": "linux", "TailscaleIPs": ["100.64.0.3"]},
  "d": {"HostName": "debian", "DNSName": "registry.tail1.ts.net.", "OS": "linux", "TailscaleIPs": ["100.64.0.5"], "Online": false},
  "c": {"HostName": "phone", "DNSName": "phone.tail1.ts.net.", "OS": "iOS", "TailscaleIPs": ["100.64.0.4"]}}}
JSON
STUB
cat >"$root/stub/aws" <<'STUB'
#!/bin/sh
case $* in
*describe-regions*) printf 'eu-west-1\tus-west-1\tap-east-1\n'; exit ;;
*'--region ap-east-1'*) echo 'You are not authorized' >&2; exit 254 ;;
*'--region us-west-1'*) printf 'i-0ccc\tapi-1\t198.51.100.9\t10.1.1.9\n'; exit ;;
esac
printf '%s\n' "$*" >"$(dirname "$0")/aws.args"
printf 'i-0aaa\tapi-1\t198.51.100.7\t10.0.1.7\n'
printf 'i-0bbb\tNone\tNone\t10.0.1.8\n'
STUB
cat >"$root/stub/ssh-keyscan" <<'STUB'
#!/bin/sh
for last; do :; done
printf '%s ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIStub\n' "$last"
STUB
chmod +x "$root/stub/tailscale" "$root/stub/aws" "$root/stub/ssh-keyscan"
imports() { PATH="$root/stub:$PATH" pfw -C "$fleet" hosts import "$@"; }

if command -v jq >/dev/null 2>&1; then
	said=$(imports tailscale --group tailnet --user deploy --dry-run)
	has 'a dry run of an import says what it would add' "$said" 'would add web-1 = deploy@web-1.tail1.ts.net  in tailnet'
	has 'a machine with no MagicDNS name is at its address' "$said" 'would add db-1 = deploy@100.64.0.3'
	lacks 'only the Linux machines are imported' "$said" 'phone'
	has 'a machine is named as Tailscale names it, not by its hostname' "$said" 'would add registry = deploy@registry.tail1.ts.net'
	has 'names and patterns narrow an import' "$(imports tailscale 'web-*' db-1 --group tailnet --dry-run)" 'tailscale: 2 to add, 0 already here'
	has 'and it counts them' "$said" 'tailscale: 3 to add, 0 already here'
	refuses 'a name the tailnet does not have is refused' 'no machine named nope' imports tailscale nope --group tailnet --dry-run
	lacks 'a dry run adds nothing' "$(pfw -C "$fleet" hosts ls)" 'web-1'
	has 'a tag narrows a tailscale import' "$(imports tailscale --tag edge --group tailnet --no-scan)" 'tailscale: 1 added, 0 already here'
	has 'the imported host is in the fleet' "$(pfw -C "$fleet" hosts ls)" 'web-1    web-1.tail1.ts.net'
	has 'importing again skips what is here' "$(imports tailscale --group tailnet --no-scan)" 'tailscale: 2 added, 1 already here'
else
	printf 'skip  jq is not installed: the tailscale import\n'
fi
said=$(imports aws --tag role=edge --region eu-west-1 --group cloud --user admin --no-scan)
has 'an AWS import adds an instance at its public address, by its Name' "$said" 'api-1 = admin@198.51.100.7  in cloud'
has 'one with no Name or public address is its id, at the private one' "$said" 'i-0bbb = admin@10.0.1.8  in cloud'
has 'aws is asked for the running instances with the tag, in the region' "$(cat "$root/stub/aws.args")" '--region eu-west-1 --filters Name=instance-state-name,Values=running Name=tag:role,Values=edge'
has 'importing again from AWS skips both' "$(imports aws --group cloud --dry-run)" '0 to add, 2 already here'
pfw -C "$fleet" hosts rm api-1 >/dev/null
has '--private is the address inside the network' "$(imports aws --private --group cloud --no-scan)" 'api-1 = 10.0.1.7  in cloud'
# Listing what is out there, which changes nothing.
lists() { PATH="$root/stub:$PATH" pfw "$@"; }
said=$(lists -C "$fleet" hosts inventory aws)
has 'inventory lists an instance with its id, and says the fleet holds it' "$said" 'api-1   198.51.100.7  i-0aaa  in the fleet, in cloud'
pfw -C "$fleet" hosts rm i-0bbb >/dev/null
said=$(lists -C "$fleet" hosts inventory aws)
has 'one the fleet does not hold has nothing after it' "$(printf '%s\n' "$said" | sed -n 2p)" 'i-0bbb  10.0.1.8      i-0bbb'
has 'and inventory says how to add it' "$said" '1 not in the fleet: pfw hosts import aws adds them'
said=$(lists -C "$fleet" hosts inventory aws --region all 2>&1)
has 'every region is asked, and each instance says which it is in' "$said" 'i-0bbb  eu-west-1'
has 'names shared between regions are told apart' "$said" '198.51.100.9  i-0ccc  us-west-1'
has 'a region that does not answer is said, and the rest are listed' "$said" 'aws did not answer for ap-east-1'
has 'fleet found says them for the page' "$(lists -C "$fleet" fleet found aws --region all | tr '\t' ' ')" 'missed ap-east-1'
has 'inventory needs no fleet' "$(cd "$root" && lists hosts inventory aws | flat)" 'api-1   198.51.100.7  i-0aaa   i-0bbb  10.0.1.8      i-0bbb'
if command -v jq >/dev/null 2>&1; then
	said=$(lists -C "$fleet" hosts inventory tailscale)
	has 'inventory lists the tailnet with its tags' "$said" 'web-1     web-1.tail1.ts.net     edge  in the fleet, in tailnet'
	has 'a machine that is offline is said to be' "$said" 'registry.tail1.ts.net  offline'
	has 'a name narrows the list' "$(lists -C "$fleet" hosts inventory tailscale 'reg*' | grep -c .)" '1'
	has 'a tag narrows it' "$(lists -C "$fleet" hosts inventory tailscale --tag edge | grep -c .)" '1'
fi
refuses 'inventory of somewhere else is refused' 'tailscale or aws' lists hosts inventory gcp
has 'inventory offers where from' "$(offers hosts inventory '')" 'tailscale aws'

pfw -C "$fleet" hosts rm api-1 >/dev/null
has 'an import that fetches host keys adds the machine' "$(imports aws api-1 --group cloud)" 'aws: 1 added, 0 already here'
has 'and its key is in known_hosts' "$(cat "$fleet/known_hosts")" '198.51.100.7 ssh-ed25519'
refuses 'an AWS tag without a value is refused' 'KEY=VALUE' imports aws --tag edge --group cloud
refuses 'an import from somewhere else is refused' 'tailscale or aws' imports gcp
refuses '--region goes with aws' 'go with aws' imports tailscale --region eu-west-1 --group cloud
has 'hosts rm offers the hosts' " $(offers -C "$fleet" hosts rm '') " ' build-1 '
has 'hosts add offers its options' "$(offers -C "$fleet" hosts add '')" '--group --tag --canary --no-scan'
has 'hosts add --group offers the groups' "$(offers -C "$fleet" hosts add x --group '')" 'prod servers'

lacks 'a new fleet holds no copy of the monitoring: pfw fleet mon runs pfw'"'"'s' "$(ls "$fleet")" 'mon'
has 'pfw has a dashboard of the whole fleet, which is JSON' "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["uid"])' "$here/contrib/ops/mon/grafana/dashboards/fleet.json" 2>&1)" 'pfw-fleet'
# But for where it opens: mon/ has minutes of samples, not hours.
opens() { grep -v '^  "refresh": \|^    "from": ' "$1"; }
[ "$(opens "$here/contrib/grafana/pfw.json")" = "$(opens "$here/contrib/ops/mon/grafana/dashboards/pfw.json")" ] && pass 'the dashboard in mon/ is the one in contrib/grafana' || fail 'the dashboard in mon/ is not the one in contrib/grafana: copy it over'
cmp -s "$here/contrib/prometheus/alerts.yml" "$here/contrib/ops/mon/prometheus/alerts.yml" && pass 'the alerts in mon/ are the ones in contrib/prometheus' || fail 'the alerts in mon/ are not the ones in contrib/prometheus: copy them over'

# menuconfig: the fleet set up from menus, its answers given here a line each.
menu="$root/menu"
answers() { printf '%s\n' "$@" | PATH="$root/stub:$PATH" pfw menuconfig "$menu" 2>&1; }
has 'menuconfig makes the fleet when it is not there' "$(answers "$menu" q)" 'a fleet at'
# The fleet's remote is one made here: no test asks the network for anything.
mkdir -p "$root/upstream/http" && printf '// @description Resets crawlers.\n// @knob port The port to guard.\n' >"$root/upstream/http/crawlers.pfc"
(cd "$root/upstream" && git init --quiet && git add -A && git -c user.name=t -c user.email=t@example.invalid commit --quiet -m rules)
sed -e "s|^\(    url: \).*|\1$root/upstream|" -e '/^    ref: /d' "$menu/inventory/group_vars/all.yml" >"$menu/all.next" && mv "$menu/all.next" "$menu/inventory/group_vars/all.yml"
said=$(answers 1 a web-1 deploy@10.0.0.1 servers prod b q)
has 'the policies of a remote of the fleet are offered, fetched for it' "$(answers 2 1 4 b b b q)" 'rules:http/crawlers.pfc  Resets crawlers.'
has 'self-hosted is a runner to choose' "$(answers 4 2 b b q)" 'self-hosted  a runner of yours'
answers 4 2 s b q >/dev/null
has 'and choosing it sets every workflow' "$(grep -h 'runs-on' "$menu"/.github/workflows/*.yml | sort -u | flat)" 'runs-on: self-hosted'
answers 4 2 u b q >/dev/null
has 'a machine is added from the menu' "$said" 'web-1 = deploy@10.0.0.1  in servers  #prod'
has 'a new fleet is in shadow mode' "$(cat "$menu/inventory/group_vars/servers.yml")" 'pfw_shadow: true'
lacks 'a new fleet has no health URL: it may have no site' "$(grep -v '^#' "$menu/inventory/group_vars/servers.yml")" 'pfw_health_urls'
answers 2 1 1 2 5m 3 'eth0 eth1' 4 1 6 a rules:http/crawlers.pfc udp/53 '' '' 6 a http/scrapers.pfc '' 10.1.2.3 eth1 7 1 port 443 7 2 port 8080 8 c 'pfw status' b b q >/dev/null
edge=$(flat <"$menu/inventory/group_vars/servers.yml")
has 'a group is set to enforce, with its trial and interfaces' "$edge" 'pfw_shadow: false pfw_trial: 5m pfw_interfaces: [eth0, eth1] pfw_default: http/scrapers.pfc'
has 'routes are written with only the parts they name' "$edge" 'pfw_routes:   - policy: rules:http/crawlers.pfc     port: udp/53   - policy: http/scrapers.pfc     dst: 10.1.2.3     iface: eth1'
has 'knobs are written by policy' "$edge" 'pfw_knobs:   http/scrapers.pfc:     port: 443   rules:http/crawlers.pfc:     port: 8080'
has 'a health command is added' "$edge" 'pfw_health_commands:   - "pfw status"'
has 'what the menu does not know is kept' "$(printf 'ansible_group_priority: 10\n' >>"$menu/inventory/group_vars/servers.yml" && answers 2 1 2 7m b b q >/dev/null && cat "$menu/inventory/group_vars/servers.yml")" 'ansible_group_priority: 10'
answers 2 1 6 1 b b q >/dev/null
edge=$(flat <"$menu/inventory/group_vars/servers.yml")
lacks 'a route is removed by its number' "$edge" 'udp/53'
lacks 'and the knobs of a policy that left go with it' "$edge" 'rules:http/crawlers.pfc'
has 'the menu shows what a group runs' "$(answers 2 1 b b q)" '(http/scrapers.pfc) Default policy'
has 'a flag reads as the kernel writes one' "$(answers 2 1 b b q)" '[ ] Shadow mode'
rm -rf "$menu/policies/census"
said=$(answers 2 1 9 b b q)
edge=$(flat <"$menu/inventory/group_vars/servers.yml")
has 'a group is given a census' "$edge" 'pfw_census: true'
has 'and the tap the census copies packets with is put in the fleet' "$(cat "$menu/policies/census/tap.pfc")" 'sample(1514, "census")'
has 'which the menu says' "$said" 'policies/census/tap.pfc is new in this fleet'
has 'the menu shows that a group counts' "$(answers 2 1 b b q)" '[*] Census'
printf 'pfw_agent_every: 15\npfw_alert_channel: "#alerts"\npfw_alert_rate: 20\n' >>"$menu/inventory/group_vars/servers.yml"
answers 2 1 9 b b q >/dev/null
lacks 'and it is taken away, with the keys of the alarm and the agent there once were' "$(cat "$menu/inventory/group_vars/servers.yml")" 'pfw_alert\|pfw_census\|pfw_agent'
answers 2 n stage b b q >/dev/null
has 'a new group is made, in shadow mode' "$(cat "$menu/inventory/group_vars/stage.yml")" 'pfw_shadow: true'
answers 3 a mine https://example.invalid/x.git 12345678 b q >/dev/null
has 'a remote is added, pinned, its commit in quotes' "$(flat <"$menu/inventory/group_vars/all.yml")" 'mine:     url: https://example.invalid/x.git     ref: "12345678"'
has 'the remote that was there stays' "$(cat "$menu/inventory/group_vars/all.yml")" 'rules:'
answers 3 r mine b q >/dev/null
lacks 'a remote is removed' "$(cat "$menu/inventory/group_vars/all.yml")" 'example.invalid'
answers 4 2 self-hosted b q >/dev/null
has 'every workflow runs where the menu says' "$(grep -h 'runs-on' "$menu"/.github/workflows/*.yml | sort -u | flat)" 'runs-on: self-hosted'
has 'the deploy key needs gh and a repository, and says how by hand' "$(answers 4 3 b q)" 'gh secret set PFW_DEPLOY_KEY'
has 'tagging from the menu' "$(answers 1 t stage 'web-*' b q)" 'web-1 tagged stage'
has 'an import from the menu is shown before it is made' "$(answers 1 i aws '' admin servers n b q)" 'would add api-1 = admin@198.51.100.7'
lacks 'and is not made unless agreed to' "$(pfw -C "$menu" hosts ls)" 'api-1'
has 'the commit is made from the menu' "$(cd "$menu" && git config user.name t && git config user.email t@example.invalid && answers 7 '' q)" 'committed'
answers 8 web-9 q >/dev/null
lacks 'the control page is not given to a machine the fleet does not have' "$(cat "$menu/inventory/group_vars/all.yml")" 'pfw_control_page'
answers 8 web-1 q >/dev/null
has 'the control page is given to a machine' "$(cat "$menu/inventory/group_vars/all.yml")" 'pfw_control_page: web-1'
answers 8 - q >/dev/null
lacks 'and taken away' "$(cat "$menu/inventory/group_vars/all.yml")" 'pfw_control_page'
answers 9 q >/dev/null
has 'the fleet is put in immutable mode' "$(cat "$menu/inventory/group_vars/all.yml")" 'pfw_control_immutable: true'
has 'and the menu says so' "$(answers q)" '[*] Immutable mode'
answers 9 q >/dev/null
lacks 'and to change things again' "$(cat "$menu/inventory/group_vars/all.yml")" 'pfw_control_immutable'
has 'menuconfig -T is the menus as lines of text' "$(printf 'q\n' | pfw menuconfig -T "$menu" 2>&1)" 'Machines (1)  --->'
refuses 'menuconfig refuses an option it does not know' 'pfw menuconfig takes -T' pfw menuconfig --nope
refuses 'menuconfig has no --json' 'no --json' pfw --json menuconfig "$menu"

# fleet: what the menus read and write, a line each, for the page of webconfig.
shown=$(pfw -C "$menu" fleet show)
has 'fleet show says where the fleet is' "$shown" "fleet	$menu"
has 'and names each machine' "$shown" 'machine	'
has 'and each group, with what its file says' "$shown" 'group	servers	group	yes'
has 'and each policy there is to choose' "$shown" 'policy	http/scrapers.pfc	'
printf 'set\tshadow\ttrue\nset\ttrial\t5m\nset\tinterfaces\teth0 eth1\nset\tdefault\thttp/scrapers.pfc\nroute\thttp/scrapers.pfc|8443|||\nknob\thttp/scrapers.pfc\tport\t8080\nknob\tgone.pfc\tport\t1\ncommand\tpfw status\n' | pfw -C "$menu" fleet group servers >/dev/null
written=$(cat "$menu/inventory/group_vars/servers.yml")
has 'fleet group writes the group as the menus would' "$written" 'pfw_interfaces: [eth0, eth1]'
has 'with its routes' "$written" '    port: 8443'
has 'and its knobs' "$written" '    port: 8080'
lacks 'but not a knob of a policy that has no place' "$written" 'gone.pfc'
has 'and fleet show reads it back' "$(pfw -C "$menu" fleet show)" 'route	servers	http/scrapers.pfc|8443|||'
said=$(printf 'set\ttrial\tsoon\n' | pfw -C "$menu" fleet group servers 2>&1 || true)
has 'fleet group refuses a trial that is not one' "$said" 'a trial is a number'
has 'and leaves the file as it was' "$(cat "$menu/inventory/group_vars/servers.yml")" 'pfw_trial: 5m'
refuses 'fleet found lists a tailnet or AWS, and nothing else' 'takes tailscale or aws' pfw -C "$menu" fleet found gcp
refuses 'fleet found aws refuses an option it does not know' 'takes --region' pfw -C "$menu" fleet found aws --nope
pfw -C "$menu" fleet runner self-hosted
has 'fleet show says the workflows can join a tailnet' "$(pfw -C "$menu" fleet show)" 'tailnet-step	yes'
has 'fleet runner says what the workflows run on' "$(pfw -C "$menu" fleet show)" 'runner	self-hosted'
pfw -C "$menu" fleet origin https://github.com/acme/fleet.git
has 'fleet origin names the repository' "$(pfw -C "$menu" fleet show)" 'origin	https://github.com/acme/fleet.git'
pfw -C "$menu" fleet origin -
has 'and - takes it away' "$(pfw -C "$menu" fleet show)" 'origin	'
refuses 'fleet group refuses all, which is not a group' 'not a name for a group' pfw -C "$menu" fleet group all
# A fleet holds what is its own, and says which pfw it uses.
lacks 'a new fleet holds no copy of the playbooks' "$(ls "$menu")" 'playbooks'
lacks 'nor of the role' "$(ls "$menu")" 'roles'
has 'a new fleet says which pfw it uses' "$(pfw -C "$menu" fleet show)" 'version	dev'
has 'and holds no copy of the tooling' "$(pfw -C "$menu" fleet show | grep '^copies')" 'copies	'
pfw -C "$menu" fleet version v9.9.9 >/dev/null
has 'fleet version says another' "$(pfw -C "$menu" fleet version)" 'v9.9.9'
has 'in all.yml, once' "$(grep -c '^pfw_version: ' "$menu/inventory/group_vars/all.yml")" '1'
# A fleet from v0.12.0 or before has the line above it in older words.
printf '%s\n' '# The pfw this fleet is kept with: the one that deploys it, and the one a' '# deploy installs on a machine. Moving to another is a commit that changes it.' >>"$menu/inventory/group_vars/all.yml"
pfw -C "$menu" fleet version v9.9.8 >/dev/null
lacks 'the older words above it are taken out' "$(cat "$menu/inventory/group_vars/all.yml")" 'kept with'
has 'and what it says now is there once' "$(grep -c '^# The pfw this fleet uses' "$menu/inventory/group_vars/all.yml")" '1'
refuses 'fleet version refuses what is not a version' 'is not one' pfw -C "$menu" fleet version latest
pfw -C "$menu" fleet version dev >/dev/null
# One made by an older pfw holds a copy of all of it: migrate takes it out.
old="$root/oldfleet"
cp -R "$menu" "$old"
for each in playbooks roles library module_utils ansible.cfg; do cp -R "$here/contrib/ops/$each" "$old/$each"; done
printf '# changed here\n' >>"$old/roles/pfw/defaults/main.yml"
has 'fleet show names what an older fleet holds a copy of' "$(pfw -C "$old" fleet show | grep '^copies')" 'playbooks roles library module_utils ansible.cfg'
cp -R "$old" "$root/oldfleet2"
refuses 'fleet migrate --keep refuses a name it holds no copy of' 'holds no role to leave' pfw -C "$old" fleet migrate v1.2.3 --keep role
has 'and takes nothing out for it' "$(ls "$old")" 'playbooks'
migrated=$(pfw -C "$old" fleet migrate v1.2.3 2>&1)
has 'fleet migrate takes the copy out' "$migrated" 'taken out'
lacks 'the playbooks are gone' "$(ls "$old")" 'playbooks'
lacks 'and the role, changed or not: a copy that differs is an older one' "$(ls "$old")" 'roles'
has 'fleet migrate --keep leaves a part' "$(pfw -C "$root/oldfleet2" fleet migrate v1.2.3 --keep roles 2>&1)" 'left, as asked: roles'
has 'which is still there' "$(ls "$root/oldfleet2")" 'roles'
has 'and the fleet says its version' "$(pfw -C "$old" fleet version)" 'v1.2.3'
tools=$(pfw -C "$menu" fleet tools)
has 'fleet tools says of Node whether it is there' "$tools" 'tool	node	'
has 'and of Ansible, Tailscale, AWS and gh' "$(printf '%s\n' "$tools" | cut -f 2 | tr '\n' ' ')" 'node ansible tailscale aws gh'
has 'fleet show says the fleet has an ID' "$(pfw -C "$menu" fleet show)" "id	$(pfw -C "$menu" fleet id)"
has 'and the ID is in all.yml, once' "$(grep -c '^pfw_fleet_id: ' "$menu/inventory/group_vars/all.yml")" '1'
# owner: the fleet a machine belongs to, in a file beside its saved state.
export PFW_OWNER_FILE="$root/owner/fleet"
has 'owner says when no fleet has the machine' "$(pfw owner)" 'no fleet owns this machine'
has 'owner as JSON is null then' "$(pfw --json owner)" 'null'
has 'owner claim marks the machine' "$(pfw owner claim one-1 --name acme --origin git@example.com:acme/fleet.git --commit abc1234 --by me@here)" 'belongs to the fleet acme'
has 'and owner says whose it is' "$(pfw owner)" 'acme'
has 'and as JSON' "$(pfw --json owner)" '"id":"one-1","name":"acme","origin":"git@example.com:acme/fleet.git","commit":"abc1234","by":"me@here"'
pfw owner claim one-1 --name acme --commit def5678 --by me@here >/dev/null
has 'the same fleet claims it again' "$(pfw --json owner)" '"commit":"def5678"'
refuses 'a claim names machines' 'names of machines' pfw -C "$fleet" fleet plan '--claim=web-1;id'
refuses 'and so does its older name' 'names of machines' pfw -C "$fleet" fleet plan '--adopt=web-1;id'
refuses 'another fleet is refused' 'belongs to another fleet: acme' pfw owner claim two-2 --name other
refuses 'and a dry run says the same, and writes nothing' 'belongs to another fleet: acme' pfw owner claim two-2 --name other --dry-run
has 'it is still the first fleet'"'"'s' "$(pfw --json owner)" '"id":"one-1"'
has 'unless it takes the machine over' "$(pfw owner claim two-2 --name other --take)" 'belongs to the fleet other'
refuses 'owner claim refuses an ID that is not one' "takes the fleet's ID" pfw owner claim 'not an id'
pfw owner release >/dev/null
has 'owner release leaves it to no fleet' "$(pfw --json owner)" 'null'
unset PFW_OWNER_FILE
refuses 'fleet control refuses a machine the fleet has not' 'not a machine of this fleet' pfw -C "$menu" fleet control nope
refuses 'webconfig refuses an option it does not know' 'pfw webconfig takes --listen' pfw webconfig --nope
refuses 'menuconfig --web is the page, and not lines of text as well' 'not both' pfw menuconfig -T --web "$menu"
refuses 'menuconfig --listen goes with --web' 'goes with --web' pfw menuconfig --listen 127.0.0.1:1 "$menu"
has 'the menus have a row that leads to the page' "$(answers q)" 'Web: leave the menus'
# The server is stood in for: what it would be started with is what matters.
mkdir -p "$root/webstub" "$root/webpage"
: >"$root/webpage/index.html"
export PFW_WEBCONFIG_PAGE="$root/webpage"
printf '#!/bin/sh\nprintf "node %%s fleet=%%s listen=%%s\\n" "$(basename "$1")" "$PFW_FLEET" "$PFW_WEBCONFIG_LISTEN"\n' >"$root/webstub/node"
chmod +x "$root/webstub/node"
has 'menuconfig --web starts the page on the fleet' "$(PATH="$root/webstub:$PATH" pfw menuconfig --web --listen 127.0.0.1:7999 "$menu" 2>&1)" "node server.mjs fleet=$menu listen=127.0.0.1:7999"
has 'and the row of the menus starts it where it is told' "$(printf 'w\n127.0.0.1:7998\n' | PATH="$root/webstub:$root/stub:$PATH" pfw menuconfig "$menu" 2>&1)" "node server.mjs fleet=$menu listen=127.0.0.1:7998"

# The shells' own halves. bash is driven as it drives a completion: the line
# and the cursor in, COMPREPLY out.
if command -v bash >/dev/null 2>&1; then
	completes() {
		PATH="$here/bin:$PATH" bash -c '
			source "$1"
			COMP_LINE=$2 COMP_POINT=${#2}
			_pfw
			printf "%s\n" "${COMPREPLY[@]}"
		' bash "$here/completions/pfw.bash" "$1" | flat
	}
	has 'bash: a command is completed' "$(completes 'pfw roll')" 'rollback'
	has 'bash: only what matches is offered' "$(completes 'pfw en')" 'enforce'
	has 'bash: after a space, the next word' "$(completes 'pfw knob ')" 'ls set unset'
	has 'bash: a policy is completed' "$(completes 'pfw apply lo')" 'local:baseline/pass.pfc local:http/web.pfc'
	has 'bash: past its colon, only what follows the colon' "$(completes 'pfw apply local:ht')" 'http/web.pfc'
	lacks 'bash: past its colon, the remote is not repeated' "$(completes 'pfw apply local:ht')" 'local:'
	has 'bash: -f completes a file' "$(completes "pfw apply -f $repo/http/we")" "$repo/http/web.pfc"
else
	printf 'skip  bash is not installed\n'
fi
if command -v zsh >/dev/null 2>&1; then
	if zsh -n "$here/completions/_pfw"; then pass 'zsh: the completion parses'; else fail 'zsh: the completion does not parse'; fi
else
	printf 'skip  zsh is not installed\n'
fi

printf '\n'
# ---- an import from AWS -----------------------------------------------------
# Three instances, two of one Name, and an ssh that answers as they would.

ec2=$root/ec2
mkdir -p "$ec2"
cp "$root/stub/ssh-keyscan" "$ec2/"
cat >"$ec2/aws" <<'STUB'
#!/bin/sh
printf 'i-0aaaaaaaaaaaaa111\tweb\t198.51.100.1\t10.0.0.1\n'
printf 'i-0bbbbbbbbbbbbb222\tweb\t198.51.100.2\t10.0.0.2\n'
printf 'i-0ccccccccccccc333\tDB 1\t198.51.100.3\t10.0.0.3\n'
STUB
cat >"$ec2/ssh" <<'STUB'
#!/bin/sh
case "$*" in *198.51.100.3*) exit 255 ;; *198.51.100.2*) echo 'eth0 virtio_net' ;; *) echo 'ens5 ena' ;; esac
STUB
chmod +x "$ec2/"*
cloud=$root/cloudfleet
pfw new "$cloud" >/dev/null 2>&1
ec2() { PATH="$ec2:$PATH" pfw -C "$cloud" "$@"; }
at() { cat "$cloud/inventory/$1.yml"; }

has 'instances that share a Name are told apart by their ids' "$(ec2 fleet found aws | cut -f 2 | flat)" 'web-aaaa111 web-bbbb222 db-1'
said=$(ec2 hosts import aws web-aaaa111 --user admin)
has 'one is added by the name it was listed with' "$said" 'web-aaaa111 = admin@198.51.100.1'
has 'its file has its instance' "$(at web-aaaa111)" 'pfw_aws_instance: i-0aaaaaaaaaaaaa111'
has 'the private address to listen at' "$(at web-aaaa111)" 'pfw_control_listen: 10.0.0.1'
has 'the interface it has and its group does not say' "$(at web-aaaa111)" 'pfw_interfaces: [ens5]'
has 'and that its MTU and queues may be changed' "$(at web-aaaa111)" 'pfw_fit_interfaces: true'
has 'and each is said' "$said" 'a deploy changes the MTU and queues of ens5'
has 'the page is told what is its own' "$(ec2 fleet show | tr '\t' ' ')" 'own web-aaaa111 interfaces ens5'
has 'the other keeps its name once one is in the fleet' "$(ec2 hosts inventory aws)" 'web-bbbb222  198.51.100.2'
ec2 hosts import aws web-bbbb222 --user admin >/dev/null
lacks 'one that is as its group says is told nothing more' "$(at web-bbbb222)" 'pfw_interfaces'
lacks 'nor that its queues may be changed, with another driver' "$(at web-bbbb222)" 'pfw_fit'
has 'one that SSH does not reach is added, and says what is not known' "$(ec2 hosts import aws db-1 --user admin 2>&1)" 'db-1 did not say which interface it has'
has 'importing again adds none' "$(ec2 hosts import aws)" '0 added, 3 already here'
sed -i.bak 's/198.51.100.1$/203.0.113.9/' "$cloud/inventory/web-aaaa111.yml" && rm -f "$cloud/inventory/"*.bak
has 'one whose address changed is still known, by its instance' "$(ec2 hosts import aws --dry-run)" '0 to add, 3 already here'
ec2 hosts tag prod web-aaaa111 >/dev/null
has 'a host with settings of its own can be tagged' "$(ec2 hosts ls)" '#prod'
has 'and keeps them' "$(at web-aaaa111 | flat)" 'pfw_interfaces: [ens5]       pfw_fit_interfaces: true prod:'

# The setting that lets a deploy change an interface, through both menus.
fleet_of=$root/fits
pfw new "$fleet_of" >/dev/null 2>&1
fits=$fleet_of/inventory/group_vars/servers.yml
printf 'set\tinterfaces\tens5\nset\tfit\ttrue\n' | (cd "$fleet_of" && pfw fleet group servers) >/dev/null
has 'the page turns fitting on' "$(cat "$fits")" 'pfw_fit_interfaces: true'
has 'and reads it back' "$(cd "$fleet_of" && pfw fleet show | tr '\t' ' ')" 'set servers fit true'
printf '2\n1\nf\nb\nb\nq\n' | pfw menuconfig -T "$fleet_of" >/dev/null 2>&1 || true
has 'the menus turn it off' "$(cat "$fits")" 'pfw_fit_interfaces: false'

# ---- fit --------------------------------------------------------------------
# An AWS machine's interface, made of files, and the commands that change it
# replaced by ones that write down what they were asked.

nic=$root/nic
mkdir -p "$nic/sys/ens5/device" "$nic/sys/eth0/device" "$nic/units/multi-user.target.wants" "$nic/drivers/ena" "$nic/drivers/virtio_net" "$nic/bin"
ln -s "$nic/drivers/ena" "$nic/sys/ens5/device/driver"
ln -s "$nic/drivers/virtio_net" "$nic/sys/eth0/device/driver"
aws_default() { echo 9001 >"$nic/sys/ens5/mtu" && echo 2 >"$nic/queues" && : >"$nic/asked"; }
echo 1500 >"$nic/sys/eth0/mtu"
echo 2 >"$nic/most"
cat >"$nic/bin/ethtool" <<FAKE
#!/bin/sh
if [ "\$1" = -l ]; then
	printf 'Pre-set maximums:\nRX:\t\tn/a\nCombined:\t%s\nCurrent hardware settings:\nCombined:\t%s\n' "\$(cat "$nic/most")" "\$(cat "$nic/queues")"
else echo "ethtool \$*" >>"$nic/asked"; echo "\$4" >"$nic/queues"; fi
FAKE
cat >"$nic/bin/ip" <<FAKE
#!/bin/sh
echo "ip \$*" >>"$nic/asked"
echo "\$5" >"$nic/sys/\$3/mtu"
FAKE
cat >"$nic/bin/systemctl" <<FAKE
#!/bin/sh
echo "systemctl \$*" >>"$nic/asked"
case \$1 in
enable) ln -sf "$nic/units/pfw-fit@.service" "$nic/units/multi-user.target.wants/\$3" ;;
disable) rm -f "$nic/units/multi-user.target.wants/\$3" ;;
esac
FAKE
printf '#!/bin/sh\nexec "$@"\n' >"$nic/bin/sudo"
chmod +x "$nic/bin/"*
on_aws() { PATH=$nic/bin:$PATH PFW_SYSFS=$nic/sys PFW_UNITS=$nic/units "$@"; }

aws_default
has 'fit --check says what would change' "$(on_aws pfw fit --check ens5 | flat)" 'ens5: MTU 9001 to 3498, queues 2 to 1 ens5: set again at every boot'
if [ -s "$nic/asked" ]; then fail 'and changes nothing' "$(cat "$nic/asked")"; else pass 'and changes nothing'; fi
has 'an interface with no limits needs nothing' "$(on_aws pfw fit eth0)" 'needs nothing set'
has 'fit says what it changed' "$(on_aws pfw fit ens5 | flat)" 'MTU 9001 to 3498, queues 2 to 1'
asked=$(flat <"$nic/asked")
has 'it sets the MTU' "$asked" 'ip link set ens5 mtu 3498'
has 'and the queues' "$asked" 'ethtool -L ens5 combined 1'
has 'and has systemd do it at every boot' "$asked" 'systemctl enable --quiet pfw-fit@ens5.service'
has 'before yeet, which starts pfw' "$(cat "$nic/units/pfw-fit@.service")" 'Before=yeetd.service'
has 'with this pfw' "$(cat "$nic/units/pfw-fit@.service")" "$here/bin/pfw fit --now %i"
: >"$nic/asked"
has 'fit again has nothing to say' "x$(on_aws env PFW_DEPLOY=1 "$here/bin/pfw" fit ens5)x" 'xx'
has 'nor has --check' "x$(on_aws pfw fit --check ens5)x" 'xx'
if [ -s "$nic/asked" ]; then fail 'and nothing is set twice' "$(cat "$nic/asked")"; else pass 'and nothing is set twice'; fi
aws_default
echo 8 >"$nic/most" && echo 8 >"$nic/queues"
on_aws pfw fit --now ens5 >/dev/null
has 'at a boot the queues are counted again' "$(flat <"$nic/asked")" 'combined 4'
on_aws pfw fit --undo ens5 >/dev/null
if [ -e "$nic/units/multi-user.target.wants/pfw-fit@ens5.service" ]; then fail 'undo leaves the next boot alone'; else pass 'undo leaves the next boot alone'; fi
refuses 'undo of what was not done' 'set nothing on ens5' on_aws pfw fit --undo ens5
aws_default
echo 1 >"$nic/most" && echo 1 >"$nic/queues"
refuses 'a card with one queue cannot be fit' 'has one queue' on_aws pfw fit ens5
if [ -s "$nic/asked" ]; then fail 'and is left as it was' "$(cat "$nic/asked")"; else pass 'and is left as it was'; fi
refuses 'fit of no such interface' 'no such interface: eth9' on_aws pfw fit eth9

[ "$failures" -eq 0 ] || {
	printf '%s failed\n' "$failures"
	exit 1
}
printf 'the pfw command works without a firewall\n'
