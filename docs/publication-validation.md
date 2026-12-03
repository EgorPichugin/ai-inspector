# Publication validation

Checked on Windows on 2026-12-03 before the initial push.

| Check | Result |
| --- | --- |
| Inspector offline backend suite, Python 3.12 | 41 tests: 37 passed, 4 skipped |
| Browser viewer / gateway, Node 24 | 8 passed |
| Localization suite, isolated Python 3.12 environment with component requirements | 33 passed |
| Geometry projection / plane / visibility subset | 16 passed |
| Document viewer build from npm lockfile | Passed; npm reported 0 dependency vulnerabilities |
| Vue workspace build from npm lockfile | Passed; npm reported 0 dependency vulnerabilities |
| Backend wheel build | Passed; bundled viewer JS, WASM, PDF worker and workspace assets verified |
| Python source syntax inspection | No syntax errors |
| Publication file review | 2138 candidate files; none at or above 100 MiB |
| Credential checks | No matching non-placeholder local secret values or known token/private-key patterns in publication files |
| New setup documentation links | Local file targets checked |

Backend skips: three macOS-specific process tests and the optional PostgreSQL integration test. Backend tests used the existing local Python 3.12 runtime, not a freshly installed backend environment. Geometry checks used the installed NumPy/SciPy runtime on Python 3.14; CI defines its own pinned Python 3.12 setup.

The first Localization run exposed unclosed SQLite connections and a POSIX-specific path assertion on Windows. The prepared copy now closes the connections after transaction completion and compares Path objects. Its full 33-test suite passed after those fixes.

Vite reports a 700 kB workspace bundle warning. The existing single-bundle architecture is preserved. The wheel build and frontend builds completed successfully.

These are offline and packaging checks. No paid model calls, live PostgreSQL integration, physical iPhone/robot capture, full native reconstruction or production deployment were performed. Credential pattern scanning is not a guarantee that every possible secret format has been detected. Local logs and build/test environments are ignored under `.local/`.
