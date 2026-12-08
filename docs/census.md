# The census

Which attacks are arriving that no policy in place stops. It is turned on
from the control page's **Census** tab, or for a whole group of a fleet
with `pfw menuconfig`; the `pfw` command has no verb for it.

The kernel runs one stream-reading policy on a packet, so the catalog
cannot all run there to see what each would catch. Instead:

1. a tap policy, [`contrib/ops/policies/census/tap.pfc`](../contrib/ops/policies/census/tap.pfc), is
   run first and copies the first payload packets of each TCP connection to
   the service. It stops nothing;
2. the service runs each copy through every policy the census was given,
   in pfw-core's reference interpreter: the same programs, off the packet
   path, deciding nothing. What a policy would have stopped is tallied
   under its name.

**Turn the census on** in the tab does both: it applies the tap to run
first and gives the census every policy in git that the page lists.

A policy is run as it would be if applied as it stands, its knobs at their
defaults: one that guards port 80 counts requests to port 80 and nothing
else. Packets the machine sent itself over loopback are not counted.

It is an estimate from below. A copy is one packet, so a signature split
across two is missed where the kernel's reassembly would find it; state a
policy keeps between packets is not carried; and copies past forty a second
are skipped and counted as such.

**Nothing of it leaves the machine.** The copies are run and counted in
the service and are not kept; the tab shows, for each policy, how many it
would have stopped, from how many addresses, and whether it is in place.
No model reads it and nothing is posted anywhere: a person reads the tab
and decides what to apply.

## For a fleet

`pfw menuconfig` sets it for a group, in the group's file in the fleet's
repository:

```yaml
pfw_census: true               # run the tap first, count with every pulled policy
```

The deploy makes each machine match and saves it. With `pfw_census` on it
runs `policies/census/tap.pfc` of the fleet's repository first (the menu
puts the file there) and gives the census every policy of every remote the
machine has pulled, again whenever a pin moves. What the control page
switched that the group's file does not say is put back.

## What a restart keeps

The service cannot write to the host: its state is saved by the `pfw`
command, after a change made with it. A switch thrown on the page is in the
state the service hands over, so it is kept the next time anything is saved
(`pfw save`, or any change made with `pfw`), and lost if the firewall
restarts before that.
