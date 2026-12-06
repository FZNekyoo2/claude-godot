# Contributing

Pull requests are welcome, including small ones.

## Setup

You need Node.js 18 or later. There are no dependencies to install.

```bash
GODOT_BIN=/path/to/godot4 npm test
```

Without `GODOT_BIN`, the tests that run Godot are skipped.

To try your changes in Claude Code:

```bash
claude --plugin-dir ./plugins/godot
```

## Good first contributions

- A `.tscn` or `.tres` file that the parser reads wrongly. Add it under `plugins/godot/tests/fixtures/` with a failing test.
- A new export failure and its fix in `skills/export-android/SKILL.md`.
- A new skill for a Godot task you repeat often.

## Guidelines

- Keep the server free of npm dependencies so the plugin works right after install.
- Tools that take a path must reject paths outside the project.
- Add a test for each new tool or parser change.
