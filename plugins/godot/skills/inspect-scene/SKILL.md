---
name: inspect-scene
description: Read and explain the structure of a Godot 4 scene (.tscn), its node tree, scripts and signal connections. Use before editing a scene, when debugging a node path or signal that does not work, or when the user asks how a scene is put together.
---

Understand a scene from its parsed structure instead of reading the raw `.tscn` text.

1. If you do not know which scene is relevant, call `godot_project_info` and start from `mainScene`.
2. Call `godot_read_scene` with the scene path, for example `res://main.tscn`.
3. Use the result to answer or to plan the edit:
   - `tree` shows the node hierarchy with types and attached scripts.
   - `nodes[].path` is the path to use in `get_node()` or `$` from the scene root.
   - `connections` lists signals wired in the editor. A handler named there must exist in the target node's script.
   - `missingResources` lists files the scene refers to that are not on disk.
4. Follow `instance` entries by reading that scene too when the question depends on its children.

When editing a `.tscn` by hand:

- Keep `load_steps` equal to the number of `ext_resource` and `sub_resource` entries plus one.
- Give every new `ext_resource` and `sub_resource` an `id` that is unique in the file.
- A node's `parent` is its parent's path relative to the root: `"."` for children of the root, `"UI/Panel"` for deeper nodes. Only the root node has no `parent`.
- Declare a parent before its children.

After editing, call `godot_read_scene` again and confirm the tree matches what you intended and `missingResources` is empty.
