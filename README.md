# claude-godot

A [Claude Code](https://code.claude.com) plugin for Godot 4. It gives Claude tools to read your project the way the engine does, instead of guessing from raw files.

- **Inspect scenes**: parse a `.tscn` into its node tree, scripts, instanced scenes and signal connections.
- **Check GDScript**: run Godot's own parser and get errors with file and line.
- **Export Android**: build an APK or AAB from an export preset and explain what went wrong when it fails.

## Install

In Claude Code:

```
/plugin marketplace add FZNekyoo2/claude-godot
/plugin install godot@claude-godot
```

Requirements:

- Node.js 18 or later on your `PATH`
- Godot 4 for checking scripts and exporting. Put `godot` on your `PATH`, or set `GODOT_BIN` to the executable:

```bash
# macOS / Linux
export GODOT_BIN="/path/to/Godot_v4.3-stable_linux.x86_64"
```

```powershell
# Windows
setx GODOT_BIN "C:\Godot\Godot_v4.3-stable_win64.exe"
```

Reading project info and scenes works without Godot installed.

## Skills

| Skill | What it does | Runs |
| :- | :- | :- |
| `/godot:check-gdscript` | Checks scripts with Godot's parser and fixes the errors | On its own after `.gd` edits, or on request |
| `/godot:inspect-scene` | Explains a scene's nodes, scripts and signals before editing it | On its own, or on request |
| `/godot:export-android` | Checks scripts, exports the Android preset, diagnoses failures | Only when you run it |

## Tools

The plugin starts a local MCP server with four tools. Each accepts an optional `project_path`; the default is the folder Claude Code was started in.

| Tool | Arguments | Returns |
| :- | :- | :- |
| `godot_project_info` | | Name, main scene, autoloads, renderer, scenes, scripts, export presets |
| `godot_read_scene` | `scene` | Node tree, node paths, scripts, connections, missing resources |
| `godot_check_scripts` | `scripts` (optional) | Errors and warnings per script with file and line |
| `godot_export` | `preset`, `output`, `release` | Output path, size, diagnostics and the end of the export log |

Example output of `godot_read_scene`:

```
Main (Node2D)
  Player (CharacterBody2D) [script: res://player.gd]
    Shape (CollisionShape2D)
  UI (CanvasLayer)
    Button (Button)
```

## Notes

- Open the project in the Godot editor once before checking scripts. Autoloads and `class_name` types resolve only after the first import.
- Exporting needs export templates and, for Android, the SDK and keystore set in the editor. The plugin does not create keystores.
- Checking scripts and exporting run Godot on the project, and Godot executes static initializers in the scripts it loads. Use them only on projects you trust, as you would before opening a project in the editor.
- `GODOT_BIN` must be the Godot executable itself, not a `.cmd` or `.bat` wrapper. Export output must be inside the project folder.
- The server has no npm dependencies and makes no network requests. It reads files inside the project folder and runs the Godot executable you point it at.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
