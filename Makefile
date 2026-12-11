# Build the pfw service.
#
# Building
#   make             build everything into dist/
#   make test        the unit tests, the pfw command's own (test/cli.sh), and a
#                    syntax check of the shell scripts
#   make pkg         pkg/pfw.tar.gz: the command and the service, for install.sh
#   make update      move the pfw-core clone to the newest commit of its ref
#   make clean       remove what was built (keeps the pfw-core clone)
#   make distclean   and the clone too
#
# Running what was built, on this host (needs yeetd)
#   make up          `pfw up` on dist/: make the service match it, and start it
#   make down        stop it
#   make remove      stop it and remove the service from yeet
#   make e2e         test/e2e.sh against the firewall that is up, on `lo`
#   make scratch     the same test against a scratch firewall of its own, on a
#                    port and an interface of its own: safe beside a real one
#
# Installing
#   make install     pfw into $(PREFIX)/bin, the service into $(PREFIX)/share/pfw,
#                    and the shell completions beside them
#   make uninstall   remove both
#
#   make help        this list
#   make V=1 ...     show the commands behind the status lines
#
# To set a host up from nothing, yeet included, see install.sh.
#
# dist/ is the whole service: the keeper (index.js), the firewall worker
# (firewall.js), the scrape isolate (scrape.js), the metrics app (ui.js),
# the control page (web/), bin/vm.bpf.o and service.toml sit side by side, so `yeet service import
# dist` needs nothing else from this tree.
#
# pfw-core is the firewall VM this service embeds. It is cloned from GitHub
# at PFW_CORE_REF into .deps/ and its object built there; `make update`
# moves the clone to the ref's newest commit. PFW_CORE=<dir> uses a local
# checkout or an unpacked release package instead. Either way it is linked
# into node_modules, so esbuild and the yeet runtime both resolve `pfw-core`
# the way they would an installed package.

.DEFAULT_GOAL := all

include build/ui.mk

# The first `yeet` on PATH that runs here. A Lima shell can inherit the
# macOS PATH, where an earlier `yeet` is a Mach-O binary Linux cannot exec.
ifeq ($(shell uname -s),Linux)
YEET ?= $(shell for y in $$(which -a yeet 2>/dev/null); do "$$y" --version >/dev/null 2>&1 && { echo "$$y"; break; }; done)
endif

include build/toolchain.mk

BUILD_START := $(shell date +%s%N 2>/dev/null)

NAME    := $(or $(shell sed -n 's/^  "name": "\(.*\)",$$/\1/p' package.json),$(notdir $(CURDIR)))

PFW_CORE_REPO ?= https://github.com/yeet-src/pfw-core.git
# The host's git fetches it: the toolchain's static git has no https helper.
FETCH_GIT := $(or $(shell command -v git 2>/dev/null),$(GIT))
PFW_CORE_REF  ?= master
PFW_CORE_CLONE := .deps/pfw-core
PFW_CORE ?= $(PFW_CORE_CLONE)
PFW_CORE_ABS := $(abspath $(PFW_CORE))
VM_OBJECT := $(PFW_CORE_ABS)/bin/vm.bpf.o

SOURCES := $(shell find src -type f \( -name '*.js' -o -name '*.jsx' \))

all: dist/index.js dist/web/index.html dist/webconfig/page/index.html dist/bin/vm.bpf.o dist/service.toml
	$(call done,$(NAME))
	$(call artifact,dist/index.js)
	$(call artifact,dist/firewall.js)
	$(call artifact,dist/scrape.js)
	$(call artifact,dist/ui.js)
	$(call artifact,dist/web/index.html)
	$(call artifact,dist/bin/vm.bpf.o)
	$(call artifact,dist/service.toml)

$(abspath $(PFW_CORE_CLONE))/package.json:
	$(call step,clone,$(PFW_CORE_CLONE) ($(PFW_CORE_REF)),mkdir -p .deps && $(FETCH_GIT) clone --quiet --depth 1 --branch $(PFW_CORE_REF) $(PFW_CORE_REPO) $(PFW_CORE_CLONE))

update:
	@[ -d $(PFW_CORE_CLONE)/.git ] || { $(call fail,no clone at $(PFW_CORE_CLONE) to update — run make first); }
	$(call step,update,$(PFW_CORE_CLONE) ($(PFW_CORE_REF)),$(FETCH_GIT) -C $(PFW_CORE_CLONE) fetch --quiet --depth 1 origin $(PFW_CORE_REF) && $(FETCH_GIT) -C $(PFW_CORE_CLONE) checkout --quiet --detach FETCH_HEAD && rm -f $(PFW_CORE_CLONE)/bin/vm.bpf.o $(CORE_STAMP))

# Relinked on every build, so changing PFW_CORE takes effect.
node_modules/pfw-core: $(PFW_CORE_ABS)/package.json FORCE
	$(Q)mkdir -p node_modules && ln -sfn $(PFW_CORE_ABS) $@

# Which pfw-core the last build used: rewritten only when that changes, so
# switching PFW_CORE (or `make update`) rebuilds what was made from it.
CORE_STAMP := .deps/.core
$(CORE_STAMP): FORCE
	$(Q)mkdir -p .deps && { echo '$(PFW_CORE_ABS)' | cmp -s - $@ || echo '$(PFW_CORE_ABS)' > $@; }

FORCE:

# A checkout builds its object on demand; a release package ships it.
$(VM_OBJECT): | $(PFW_CORE_ABS)/package.json
	@[ -f $(PFW_CORE_ABS)/Makefile ] || { $(call fail,$(VM_OBJECT) is missing and $(PFW_CORE_ABS) has no Makefile to build it); }
	$(call step,pfw-core,$@,$(MAKE) --no-print-directory -C $(PFW_CORE_ABS) bpf)

dist/bin/vm.bpf.o: $(VM_OBJECT) $(CORE_STAMP)
	$(call step,object,$@,mkdir -p dist/bin && cp $< $@)

dist/service.toml: service.toml
	$(call step,service,$@,mkdir -p dist && cp $< $@)

# One bundle per isolate, side by side: the keeper opens the worker as
# ./firewall.js, the scrape unit runs ./scrape.js and the ui unit ./ui.js.
ENTRIES := index=src/main.js firewall=src/firewall.js scrape=src/scrape.js ui=src/ui/main.jsx
BUNDLES := dist/index.js dist/firewall.js dist/scrape.js dist/ui.js

ESBUILD_FLAGS := --bundle --format=esm --platform=neutral --target=es2022 \
	--main-fields=module,main --conditions=import,module \
	--outdir=dist --log-level=warning \
	--jsx=automatic --jsx-import-source=yeet:tui \
	'--external:yeet:*'

bundle: dist/index.js

dist/index.js: $(SOURCES) package.json $(PFW_CORE_ABS)/package.json $(CORE_STAMP) | node_modules/pfw-core toolchain
	$(call step,bundle,$(BUNDLES),$(ESBUILD) $(ENTRIES) $(ESBUILD_FLAGS))

# The control page: a SvelteKit app in web/, built to files the gateway's
# static route serves at /. It is the one part of the build that needs Node
# (22.17 or newer) and npm, and the registry the first time.
NPM ?= npm
WEB_SOURCES := $(shell find web/src web/static -type f 2>/dev/null) web/package.json web/vite.config.ts web/tsconfig.json web/components.json

web/node_modules/.package-lock.json: web/package-lock.json
	$(call step,npm,web/node_modules,$(NPM) --prefix web ci --no-audit --no-fund --loglevel=error)

dist/web/index.html: $(WEB_SOURCES) web/node_modules/.package-lock.json
	$(call step,web,dist/web,$(NPM) --prefix web run --silent build >/dev/null && rm -rf dist/web && mkdir -p dist && cp -R web/build dist/web)

# The fleet's page: `pfw webconfig`'s server and the page it serves. The
# page is built from web/, with the control page's lib and components, from
# its own routes (web/src/webconfig). A yeet service serves the control page;
# this one writes the fleet's files, so Node serves it, where the fleet's
# repository is.
dist/webconfig/page/index.html: $(WEB_SOURCES) webconfig/server.mjs web/node_modules/.package-lock.json
	$(call step,webconfig,dist/webconfig,$(NPM) --prefix web run --silent build:webconfig >/dev/null && rm -rf dist/webconfig && mkdir -p dist/webconfig && cp webconfig/server.mjs dist/webconfig/ && cp -R web/build-webconfig dist/webconfig/page)

SCRIPTS := bin/pfw install.sh assets/embed.sh contrib/check.sh test/e2e.sh test/cli.sh test/scratch.sh

test: node_modules/pfw-core
	$(Q)for script in $(SCRIPTS); do sh -n $$script || exit 1; done
	$(Q)sh assets/embed.sh --check
	$(Q)sh contrib/check.sh
	$(Q)$(YEET) test test
	$(Q)sh test/cli.sh

# Through pfw, which knows a changed firewall must stop before its
# replacement can take the XDP hook.
up: all
	$(Q)PFW_SOURCE=dist bin/pfw up

down:
	$(Q)bin/pfw down

remove:
	$(Q)$(YEET) service stop $(NAME) 2>/dev/null || true
	$(Q)$(YEET) service remove $(NAME)

# Against the pfw on PATH, and the firewall it drives: the one up on this host.
e2e:
	$(Q)sh test/e2e.sh

# The same, against a second firewall made for it and removed after.
scratch: all
	$(Q)PFW_E2E=yes E2E_ON=veth sh test/scratch.sh sh test/e2e.sh

help:
	@sed -n '3,/^# To set a host up/p' Makefile | sed -e '$$d' -e 's/^# \{0,1\}//'

# sudo only where the destination is not ours to write.
PREFIX ?= /usr/local
BINDIR := $(DESTDIR)$(PREFIX)/bin
AS_OWNER = $(shell d=$(BINDIR); while [ ! -e "$$d" ]; do d=$$(dirname "$$d"); done; [ -w "$$d" ] || echo sudo)

SHAREDIR := $(DESTDIR)$(PREFIX)/share/$(NAME)
# Where bash-completion and zsh each look under a prefix.
BASH_COMPLETION := share/bash-completion/completions/pfw
ZSH_COMPLETION  := share/zsh/site-functions/_pfw

install: all
	$(call step,install,$(BINDIR)/pfw,$(AS_OWNER) install -D -m 0755 bin/pfw $(BINDIR)/pfw)
	$(call step,install,$(SHAREDIR),$(AS_OWNER) install -D -m 0644 -t $(SHAREDIR) $(BUNDLES) && $(AS_OWNER) install -D -m 0644 dist/bin/vm.bpf.o $(SHAREDIR)/bin/vm.bpf.o && $(AS_OWNER) install -D -m 0644 dist/service.toml $(SHAREDIR)/service.toml && $(AS_OWNER) rm -rf $(SHAREDIR)/web && $(AS_OWNER) cp -R dist/web $(SHAREDIR)/web)
	$(call step,install,$(SHAREDIR)/ops,$(AS_OWNER) rm -rf $(SHAREDIR)/ops && $(AS_OWNER) cp -R contrib/ops $(SHAREDIR)/ops)
	$(call step,install,$(SHAREDIR)/webconfig,$(AS_OWNER) rm -rf $(SHAREDIR)/webconfig && $(AS_OWNER) cp -R dist/webconfig $(SHAREDIR)/webconfig)
	$(call step,install,completions,$(AS_OWNER) install -D -m 0644 completions/pfw.bash $(DESTDIR)$(PREFIX)/$(BASH_COMPLETION) && $(AS_OWNER) install -D -m 0644 completions/_pfw $(DESTDIR)$(PREFIX)/$(ZSH_COMPLETION))

uninstall:
	$(call step,remove,$(BINDIR)/pfw,$(AS_OWNER) rm -f $(BINDIR)/pfw)
	$(call step,remove,$(SHAREDIR),$(AS_OWNER) rm -rf $(SHAREDIR))
	$(call step,remove,completions,$(AS_OWNER) rm -f $(DESTDIR)$(PREFIX)/$(BASH_COMPLETION) $(DESTDIR)$(PREFIX)/$(ZSH_COMPLETION))

# The package install.sh installs: the command and the service's files, laid
# out as a prefix holds them (bin/pfw, share/pfw/), so installing is
# unpacking. The bundles are built again, minified, straight into it. One
# package serves every architecture: the engine is BPF bytecode, which the
# kernel loads the same on any of them.
PACKAGE := pkg/$(NAME).tar.gz
STAGE   := pkg/stage
# The version a package says it is: CI passes the release it is building.
PKG_VERSION ?= dev

pkg: all
	$(call step,pkg,$(PACKAGE),rm -rf $(STAGE) && mkdir -p $(STAGE)/bin $(STAGE)/share/$(NAME)/bin \
		&& $(ESBUILD) $(ENTRIES) $(ESBUILD_FLAGS) --minify --outdir=$(STAGE)/share/$(NAME) \
		&& cp dist/bin/vm.bpf.o $(STAGE)/share/$(NAME)/bin/ && cp dist/service.toml $(STAGE)/share/$(NAME)/ \
		&& cp -R dist/web $(STAGE)/share/$(NAME)/web \
		&& cp -R contrib/ops $(STAGE)/share/$(NAME)/ops \
		&& cp -R dist/webconfig $(STAGE)/share/$(NAME)/webconfig \
		&& install -m 0755 bin/pfw $(STAGE)/bin/pfw \
		&& install -D -m 0644 completions/pfw.bash $(STAGE)/$(BASH_COMPLETION) \
		&& install -D -m 0644 completions/_pfw $(STAGE)/$(ZSH_COMPLETION) \
		&& printf '%s\n' '$(PKG_VERSION)' > $(STAGE)/share/$(NAME)/VERSION \
		&& tar -czf $(PACKAGE) -C $(STAGE) bin share && rm -rf $(STAGE))
	$(call artifact,$(PACKAGE))

clean:
	$(call status,clean,node_modules)
	$(call status,clean,dist)
	$(call status,clean,pkg)
	$(Q)rm -rf node_modules dist pkg web/build web/.svelte-kit web/build-webconfig web/.svelte-kit-webconfig

distclean: clean
	$(call status,clean,.deps)
	$(Q)rm -rf .deps web/node_modules

.PHONY: all bundle test update distclean FORCE up down remove e2e scratch help install uninstall pkg clean
