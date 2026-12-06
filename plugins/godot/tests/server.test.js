'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseScene, parseConfig, parseDiagnostics } = require('../server/parse.js');
const fs = require('node:fs');

const sample = path.join(__dirname, 'fixtures', 'sample');

function rpc(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: sample },
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const lines = out.trim().split('\n');
      if (lines.length === messages.length) child.stdin.end();
    });
    child.on('error', reject);
    child.on('close', () => resolve(out.trim().split('\n').map((line) => JSON.parse(line))));
    for (const message of messages) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  });
}

async function call(name, args = {}) {
  const [response] = await rpc([{ id: 1, method: 'tools/call', params: { name, arguments: args } }]);
  return { ...response.result, data: response.result.isError ? null : JSON.parse(response.result.content[0].text) };
}

test('parseScene builds node paths, scripts and connections', () => {
  const scene = parseScene(fs.readFileSync(path.join(sample, 'main.tscn'), 'utf8'));
  assert.deepEqual(scene.nodes.map((n) => n.path), ['.', 'Player', 'Player/Shape', 'UI', 'UI/Button']);
  assert.equal(scene.nodes[1].script, 'res://player.gd');
  assert.equal(scene.nodes[2].properties.shape, '<RectangleShape2D>');
  assert.deepEqual(scene.connections, [{ signal: 'pressed', from: 'UI/Button', to: 'Player', method: '_on_button_pressed' }]);
});

test('parseConfig reads sections', () => {
  const config = parseConfig('; c\n[application]\n\nconfig/name="X"\n[autoload]\nA="*res://a.gd"\n');
  assert.equal(config.application['config/name'], '"X"');
  assert.equal(config.autoload.A, '"*res://a.gd"');
});

test('parseDiagnostics extracts file and line', () => {
  const output = 'SCRIPT ERROR: Parse Error: bad\n          at: GDScript::reload (res://broken.gd:4)\nWARNING: careful\n';
  assert.deepEqual(parseDiagnostics(output), [
    { severity: 'error', message: 'Parse Error: bad', file: 'res://broken.gd', line: 4 },
    { severity: 'warning', message: 'careful' },
  ]);
});

test('server handshake and tool list', async () => {
  const [init, list, unknown] = await rpc([
    { id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {} } },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'nope' },
  ]);
  assert.equal(init.result.serverInfo.name, 'claude-godot');
  assert.deepEqual(list.result.tools.map((t) => t.name), [
    'godot_project_info', 'godot_read_scene', 'godot_check_scripts', 'godot_export',
  ]);
  assert.equal(unknown.error.code, -32601);
});

test('godot_project_info', async () => {
  const { data } = await call('godot_project_info');
  assert.equal(data.name, 'Sample');
  assert.equal(data.mainScene, 'res://main.tscn');
  assert.deepEqual(data.autoloads, [{ name: 'Game', path: 'res://game.gd' }]);
  assert.deepEqual(data.scenes, ['res://main.tscn']);
  assert.equal(data.renderer, 'mobile');
});

test('godot_read_scene renders a tree and rejects outside paths', async () => {
  const { data } = await call('godot_read_scene', { scene: 'res://main.tscn' });
  assert.match(data.tree, /^Main \(Node2D\)\n  Player \(CharacterBody2D\) \[script: res:\/\/player.gd\]/);
  assert.deepEqual(data.missingResources, []);
  const outside = await call('godot_read_scene', { scene: '../../../package.json' });
  assert.equal(outside.isError, true);
});

test('godot_export reports a missing preset file', async () => {
  const result = await call('godot_export', { preset: 'Android' });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /export_presets\.cfg/);
});

test('godot_check_scripts finds parse errors', { skip: !process.env.GODOT_BIN && 'GODOT_BIN not set' }, async () => {
  const { data } = await call('godot_check_scripts');
  assert.equal(data.checked, 3);
  assert.equal(data.failed, 1);
  assert.equal(data.results[0].script, 'res://broken.gd');
  assert.equal(data.results[0].diagnostics[0].line, 4);
});
