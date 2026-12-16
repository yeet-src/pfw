# The machines

One file a machine, `NAME.yml`, written by `pfw hosts add` and removed by
`pfw hosts rm`: the group it is in, where SSH finds it, and whether it is a
canary, and any tags it has. `group_vars/GROUP.yml` says what a group runs,
a tag can have a file there too, and
`group_vars/all.yml` what every machine does unless its group says
otherwise.

```sh
pfw hosts add edge-1 deploy@203.0.113.10 --group servers --canary
pfw hosts ls
pfw hosts rm edge-1
pfw hosts tag prod edge-1
pfw hosts import tailscale --tag edge --dry-run
```
