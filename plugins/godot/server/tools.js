'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { unquote, parseScene, renderTree, parseConfig, parseDiagnostics } = require('./parse.js');

const SKIP_DIRS = new Set(['.godot', '.git', 'node_modules', 'android', 'build']);

function projectRoot(args) {
  const root = path.resolve(args.project_path || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  if (!fs.existsSync(path.join(root, 'project.godot'))) {
    throw new Error(`No project.godot in ${root}. Pass project_path pointing at the Godot project folder.`);
  }
  return root;
}

function isInside(root, full) {
  const rel = path.relative(root, full);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Real path of the deepest existing ancestor, or null when a dangling symlink is on the way.
function realPath(full) {
  let existing = full;
  while (!fs.lstatSync(existing, { throwIfNoEntry: false }) && path.dirname(existing) !== existing) {
    existing = path.dirname(existing);
  }
  try {
    return path.join(fs.realpathSync(existing), path.relative(existing, full));
  } catch {
    return null;
  }
}

// Resolves a res:// or relative path and refuses anything outside the project.
function resolveInProject(root, file) {
  const relative = file.replace(/^res:\/\//, '');
  const full = path.resolve(root, relative);
  const real = realPath(full);
  if (!isInside(root, full) || real === null || !isInside(fs.realpathSync(root), real)) {
    throw new Error(`Path is outside the project: ${file}`);
  }
  return full;
}

function toRes(root, full) {
  return 'res://' + path.relative(root, full).split(path.sep).join('/');
}

function walk(root, extensions) {
  const found = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        // Godot ignores .gdignore folders, and a nested project.godot is a separate project.
        if (['.gdignore', 'project.godot'].some((marker) => fs.existsSync(path.join(full, marker)))) continue;
        visit(full);
      } else if (entry.isFile() && extensions.includes(path.extname(entry.name))) {
        found.push(full);
      }
    }
  };
  visit(root);
  return found.sort();
}

function findGodot() {
  if (/\.(cmd|bat)$/i.test(process.env.GODOT_BIN || '')) {
    throw new Error('GODOT_BIN must point at the Godot executable itself, not a .cmd or .bat launcher.');
  }
  if (process.env.GODOT_BIN) {
    if (!fs.existsSync(process.env.GODOT_BIN)) throw new Error(`GODOT_BIN does not exist: ${process.env.GODOT_BIN}`);
    return process.env.GODOT_BIN;
  }
  const exts = process.platform === 'win32' ? ['.exe'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of ['godot', 'godot4']) {
      for (const ext of exts) {
        const candidate = path.join(dir, name + ext);
        if (dir && fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('Godot executable not found. Put `godot` on PATH or set the GODOT_BIN environment variable to the Godot 4 binary.');
}

function runGodot(godotArgs, timeoutMs) {
  const bin = findGodot();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, godotArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, timedOut: signal !== null, output });
    });
  });
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function projectInfo(args) {
  const root = projectRoot(args);
  const config = parseConfig(fs.readFileSync(path.join(root, 'project.godot'), 'utf8'));
  const app = config.application || {};
  const autoloads = Object.entries(config.autoload || {}).map(([name, value]) => ({
    name,
    path: unquote(value).replace(/^\*/, ''),
  }));
  const scenes = walk(root, ['.tscn']);
  let mainScene = unquote(app['run/main_scene'] || '');
  if (mainScene.startsWith('uid://')) {
    const match = scenes.find((file) => parseScene(fs.readFileSync(file, 'utf8')).uid === mainScene);
    if (match) mainScene = toRes(root, match);
  }
  return {
    path: root,
    name: unquote(app['config/name'] || ''),
    mainScene,
    features: [...(app['config/features'] || '').matchAll(/"([^"]*)"/g)].map((m) => m[1]),
    renderer: unquote((config.rendering || {})['renderer/rendering_method'] || 'forward_plus'),
    autoloads,
    scenes: scenes.map((file) => toRes(root, file)),
    scripts: walk(root, ['.gd']).map((file) => toRes(root, file)),
    exportPresets: listPresets(root),
  };
}

function listPresets(root) {
  const file = path.join(root, 'export_presets.cfg');
  if (!fs.existsSync(file)) return [];
  const config = parseConfig(fs.readFileSync(file, 'utf8'));
  return Object.entries(config)
    .filter(([section]) => /^preset\.\d+$/.test(section))
    .map(([, preset]) => ({
      name: unquote(preset.name || ''),
      platform: unquote(preset.platform || ''),
      exportPath: unquote(preset.export_path || ''),
    }));
}

function readScene(args) {
  const root = projectRoot(args);
  if (!args.scene) throw new Error('scene is required, for example res://main.tscn');
  const full = resolveInProject(root, args.scene);
  const scene = parseScene(fs.readFileSync(full, 'utf8'));
  const missing = scene.externalResources
    .filter((res) => res.path && res.path.startsWith('res://') && !fs.existsSync(resolveInProject(root, res.path)))
    .map((res) => res.path);
  return { scene: toRes(root, full), tree: renderTree(scene.nodes), ...scene, missingResources: missing };
}

async function checkScripts(args) {
  const root = projectRoot(args);
  const files = args.scripts && args.scripts.length
    ? args.scripts.map((script) => resolveInProject(root, script))
    : walk(root, ['.gd']);
  const results = await mapLimit(files, 4, async (file) => {
    const res = toRes(root, file);
    const run = await runGodot(['--headless', '--path', root, '--check-only', '--script', res], 60_000);
    const diagnostics = parseDiagnostics(run.output);
    if (run.timedOut) diagnostics.push({ severity: 'error', message: 'Godot timed out while checking this script' });
    return { script: res, ok: run.code === 0 && !diagnostics.some((d) => d.severity === 'error'), diagnostics };
  });
  const failed = results.filter((result) => !result.ok);
  return {
    checked: results.length,
    failed: failed.length,
    results: results.filter((result) => !result.ok || result.diagnostics.length),
  };
}

async function exportProject(args) {
  const root = projectRoot(args);
  const presets = listPresets(root);
  if (!presets.length) {
    throw new Error('No export_presets.cfg found. Create an export preset in the Godot editor (Project > Export) first.');
  }
  const preset = presets.find((p) => p.name === args.preset);
  if (!preset) {
    throw new Error(`Unknown preset "${args.preset}". Available: ${presets.map((p) => p.name).join(', ')}`);
  }
  const output = args.output || preset.exportPath;
  if (!output) throw new Error('The preset has no export path. Pass output, for example build/game.apk');
  let full;
  try {
    full = resolveInProject(root, output);
  } catch {
    throw new Error(`Export path is outside the project: ${output}. Pass output with a path inside the project, for example build/game.apk`);
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const flag = args.release ? '--export-release' : '--export-debug';
  const run = await runGodot(['--headless', '--path', root, flag, preset.name, full], 30 * 60_000);
  const diagnostics = parseDiagnostics(run.output);
  const exists = fs.existsSync(full);
  return {
    ok: run.code === 0 && exists && !run.timedOut,
    preset: preset.name,
    mode: args.release ? 'release' : 'debug',
    output: full,
    sizeBytes: exists ? fs.statSync(full).size : null,
    diagnostics,
    log: run.output.split(/\r?\n/).slice(-40).join('\n'),
  };
}

const projectPath = {
  type: 'string',
  description: 'Folder containing project.godot. Defaults to the current project directory.',
};

const tools = [
  {
    name: 'godot_project_info',
    description: 'Summarize a Godot 4 project: name, main scene, autoloads, renderer, scenes, scripts and export presets.',
    inputSchema: { type: 'object', properties: { project_path: projectPath } },
    handler: projectInfo,
  },
  {
    name: 'godot_read_scene',
    description: 'Parse a .tscn scene into its node tree, attached scripts, instanced scenes, signal connections and missing resources.',
    inputSchema: {
      type: 'object',
      properties: {
        scene: { type: 'string', description: 'Scene path, for example res://main.tscn' },
        project_path: projectPath,
      },
      required: ['scene'],
    },
    handler: readScene,
  },
  {
    name: 'godot_check_scripts',
    description: 'Run the Godot GDScript parser on scripts and return errors with file and line. Checks every .gd file when scripts is omitted. Requires Godot 4. Godot loads each script, which runs its static initializers, so use this only on projects the user trusts.',
    inputSchema: {
      type: 'object',
      properties: {
        scripts: { type: 'array', items: { type: 'string' }, description: 'Script paths such as res://player.gd' },
        project_path: projectPath,
      },
    },
    handler: checkScripts,
  },
  {
    name: 'godot_export',
    description: 'Export the project with a preset from export_presets.cfg, for example an Android APK or AAB. Requires Godot 4 with export templates installed.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', description: 'Preset name as shown in godot_project_info' },
        output: { type: 'string', description: 'Output file, relative to the project. Defaults to the preset export path.' },
        release: { type: 'boolean', description: 'Build a release export instead of debug. Default false.' },
        project_path: projectPath,
      },
      required: ['preset'],
    },
    handler: exportProject,
  },
];

module.exports = { tools };
