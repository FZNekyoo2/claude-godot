---
name: check-gdscript
description: Check GDScript files in a Godot 4 project for parse and type errors and fix them. Use after editing .gd files, or when the user reports a script error, a red line in the Godot editor, or a game that fails to start.
---

Check the GDScript in this Godot project and fix what fails.

1. Call the `godot_check_scripts` tool. Pass `scripts` when only some files changed; omit it to check every `.gd` file.
2. If the tool says Godot was not found, ask the user for the path to their Godot 4 executable and tell them to set it as `GODOT_BIN`. Do not guess at errors without running the check.
3. For each failing script, open the file at the reported line and fix the root cause. One mistake often produces several messages on the same line, so fix and re-run before chasing the rest.
4. Errors such as `Identifier "X" not declared` for an autoload or a `class_name` usually mean the project has not been imported yet. Call `godot_project_info` to confirm the autoload or script exists before changing code.
5. Do not run the check on a project the user downloaded and has not reviewed. Godot loads each script it checks, which runs static initializers in it.
6. Re-run `godot_check_scripts` on the files you edited until they pass, then report which files changed and why.

Use Godot 4 syntax: `@export`, `@onready`, `await`, `signal.connect(callable)`, `super()`. Do not write Godot 3 forms such as `export var`, `onready var`, `yield`, or `connect("signal", self, "method")`.
