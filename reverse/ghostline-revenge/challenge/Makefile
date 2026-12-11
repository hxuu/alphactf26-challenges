PYTHON ?= python3
WARN := -Wall -Wextra -Wpedantic
CFLAGS ?= -O2
.PHONY: all release server practice test
all: release
build:
	mkdir -p $@

practice: build/libterminal.so
	$(PYTHON) server/dispatch.py --terminal --practice

GODOT ?= $(if $(wildcard build/godot-tools/godot),$(abspath build/godot-tools/godot),godot)
GODOT_TEMPLATE ?= $(HOME)/.local/share/godot/export_templates/4.5.1.stable/linux_release.x86_64
TERMINAL := dist/ghostline-revenge-linux
PLAYER := ghostline-revenge
release: terminal-release
server: terminal-server
test: terminal-test
build/godot-tools/linux_release.x86_64:
	mkdir -p $(@D)
	cp "$(GODOT_TEMPLATE)" $@

TERMINAL_FILES = $(shell find terminal/game -path 'terminal/game/.godot' -prune -o -type f -print)
.PHONY: terminal-release terminal-server terminal-native terminal-test

build/junctions.inc: private/junctions.py | build
	$(PYTHON) $< > $@

build/libterminal.so: src/terminal.c src/terminal.h src/terminal_exits.inc src/routes.c src/routes.h src/manifest.inc build/junctions.inc | build
	$(CC) $(CFLAGS) -Ibuild -std=c11 $(WARN) -fPIC -shared src/routes.c src/terminal.c -lm -o $@.tmp
	mv -f $@.tmp $@

terminal-native: terminal/game/bin/libmeridian.so
terminal/game/bin/libmeridian.so: terminal/native/binding.cpp terminal/native/dispatch.cpp terminal/native/dispatch.hpp src/dispatch_prefix.inc terminal/native/event_ca.hpp.in terminal/game/dispatch-ca.crt terminal/native/CMakeLists.txt terminal/native/profile.json src/terminal.c src/terminal.h src/terminal_exits.inc src/routes.c src/routes.h src/manifest.inc build/junctions.inc | build
	cmake -S terminal/native -B build/terminal-native -DCMAKE_BUILD_TYPE=Release
	cmake --build build/terminal-native -j4

terminal-server: build/libterminal.so
	$(PYTHON) server/dispatch.py --terminal

terminal-release: $(TERMINAL).zip
$(TERMINAL).zip: build/godot-tools/linux_release.x86_64 terminal/game/bin/libmeridian.so $(TERMINAL_FILES) $(wildcard terminal/licenses/*) private/package_terminal.py | build
	mkdir -p $(TERMINAL) build/terminal-export
	$(GODOT) --headless --path terminal/game --editor --import
	$(GODOT) --headless --path terminal/game --export-release Linux "$(abspath build/terminal-export/$(PLAYER))"
	mv -f $(addprefix build/terminal-export/,$(PLAYER) $(PLAYER).pck libmeridian.so) $(TERMINAL)/
	$(PYTHON) private/package_terminal.py

terminal-test: terminal-release build/libterminal.so
	$(PYTHON) -m unittest discover -s tests -p 'test_*.py'
	$(PYTHON) tests/check_terminal.py
