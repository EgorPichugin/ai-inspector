# Repository snapshot provenance

Prepared on 2026-12-03 from the local `Meta Hack` working tree.

- Upstream: https://github.com/TykhinBiriukov/ai-construction-inspector
- Base commit: `eb010321816f6b90203e7e1a4fdb78fa77edc59c`
- Local source branch: `mujoco-simulation`
- Includes existing modified and untracked application source, including Vue workspace, IFC editing, Go2 capture/review and B01 geometry comparison.
- Starts an independent Git history; upstream authorship and project documentation are retained here and in [UPSTREAM.md](../UPSTREAM.md).

The source checkout and its Git history were left unchanged. Only the prepared copy receives publication changes: root setup guide, ignore rules, line ending rules, manual gated deployment, CI frontend builds, Python packaging of the viewer runtime, and Windows SQLite connection cleanup / portable path assertions in Localization.

Excluded: source `output/`, installed environments/dependencies, caches, local credentials, runtime databases and generated build directories. The local `AI Inspector` research folders, private captures, promotional media and staging experiments were not copied. Bundled source-controlled demonstration resources remain included. A source snapshot is not a backup of local application data.
