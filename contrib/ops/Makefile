# make mon        Prometheus and Grafana for the fleet, on this machine
# make mon-logs   what they are saying
# make mon-down   stop them, and forget every sample
#
# mon/README.md says how it reaches a machine, and what MON_GRAFANA_PORT,
# MON_SSH_KEY and the rest change.

MON := docker compose -f mon/docker-compose.yml

.PHONY: mon mon-logs mon-down

mon:
	$(MON) up --build --detach --wait
	@echo
	@echo "Grafana     http://127.0.0.1:$${MON_GRAFANA_PORT:-3000}"
	@echo "Prometheus  http://127.0.0.1:$${MON_PROMETHEUS_PORT:-9090}/targets"
	@echo "make mon-down stops them"

mon-logs:
	$(MON) logs --follow --tail 50

mon-down:
	$(MON) down
