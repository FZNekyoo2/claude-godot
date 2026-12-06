---
name: export-android
description: Export a Godot 4 project to an Android APK or AAB and diagnose export failures. Use when the user asks to build, export or package the game for Android.
disable-model-invocation: true
---

Build an Android package from this Godot project.

1. Call `godot_project_info` and look at `exportPresets`. If there is no preset with platform `Android`, stop and tell the user to create one in the editor under Project > Export. Do not write `export_presets.cfg` from scratch.
2. Call `godot_check_scripts` first. Fix script errors before exporting, because an export with broken scripts produces a package that crashes on launch.
3. Pick the preset by the package the user wants. The format is set in the preset (Gradle Build on, Export Format set to AAB), not by the file name. For a Play Store bundle, use an Android preset whose export path ends in `.aab`; if there is none, stop and tell the user to create one in the editor. Never pass an `.aab` output to an APK preset or the reverse.
4. Call `godot_export` with the preset name. Use a debug export unless the user asked for release. Pass `output` only when the preset has no export path or it points outside the project, with the same extension the preset produces.
5. If `ok` is false, read `diagnostics` and `log` and match the cause:
   - Export templates missing: install them in the editor under Editor > Manage Export Templates, matching the Godot version exactly.
   - Android SDK or Java path invalid: set them in Editor Settings > Export > Android.
   - Debug keystore missing: set it in the same Editor Settings page, or create one with `keytool`.
   - Release keystore not configured: the user must supply it. Never create or commit a release keystore or its password.
   - Gradle build enabled but no build template: install it under Project > Install Android Build Template.
6. Report the output path and size. For mobile performance, mention it when the project uses the `forward_plus` renderer; `mobile` or `gl_compatibility` is the usual choice for phones.
