'use strict';

const SECTION_TAGS = new Set(['gd_scene', 'gd_resource', 'ext_resource', 'sub_resource', 'node', 'connection', 'editable']);
const ATTR_RE = /(\w+)=("(?:[^"\\]|\\.)*"|\w+\((?:"(?:[^"\\]|\\.)*"|[^)])*\)|[^\s\]]+)/g;

function unquote(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return value;
}

function parseHeader(line) {
  const match = /^\[(\w+)(?:\s+(.*))?\]\s*$/.exec(line);
  if (!match || !SECTION_TAGS.has(match[1])) return null;
  const attrs = {};
  for (const [, key, value] of (match[2] || '').matchAll(ATTR_RE)) attrs[key] = unquote(value);
  return { tag: match[1], attrs };
}

// Splits a .tscn/.tres file into sections of { tag, attrs, props }.
function hasOpenString(value) {
  let open = false;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\') i++;
    else if (value[i] === '"') open = !open;
  }
  return open;
}

function parseSections(text) {
  const sections = [];
  let current = null;
  let lastKey = null;
  let inString = false;
  for (const line of text.split(/\r?\n/)) {
    if (inString) {
      current.props[lastKey] += '\n' + line;
      inString = hasOpenString(current.props[lastKey]);
      continue;
    }
    const header = parseHeader(line);
    if (header) {
      current = { ...header, props: {} };
      sections.push(current);
      lastKey = null;
      continue;
    }
    if (!current) continue;
    const prop = /^([\w/.:-]+) = (.*)$/.exec(line);
    if (prop) {
      lastKey = prop[1];
      current.props[lastKey] = prop[2];
      inString = hasOpenString(prop[2]);
    } else if (lastKey && line.trim() !== '') {
      current.props[lastKey] += '\n' + line;
    }
  }
  return sections;
}

function refId(value) {
  const match = /^(?:Ext|Sub)Resource\("([^"]*)"\)$/.exec(value || '');
  return match ? match[1] : null;
}

function parseScene(text) {
  const sections = parseSections(text);
  const ext = new Map();
  const sub = new Map();
  for (const s of sections) {
    if (s.tag === 'ext_resource') ext.set(s.attrs.id, { type: s.attrs.type, path: s.attrs.path });
    if (s.tag === 'sub_resource') sub.set(s.attrs.id, { type: s.attrs.type });
  }

  const nodes = [];
  for (const s of sections) {
    if (s.tag !== 'node') continue;
    const parent = s.attrs.parent;
    const path = parent === undefined ? '.' : parent === '.' ? s.attrs.name : `${parent}/${s.attrs.name}`;
    const node = { name: s.attrs.name, path, parent: parent ?? null };
    if (s.attrs.type) node.type = s.attrs.type;
    const instance = ext.get(refId(s.attrs.instance));
    if (instance) node.instance = instance.path;
    const script = ext.get(refId(s.props.script));
    if (script) node.script = script.path;
    if (s.attrs.groups) node.groups = [...s.attrs.groups.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    const properties = {};
    for (const [key, value] of Object.entries(s.props)) {
      if (key === 'script') continue;
      const id = refId(value);
      const target = value.startsWith('Ext') ? ext.get(id) : sub.get(id);
      properties[key] = id && target ? (target.path || `<${target.type}>`) : value;
    }
    if (Object.keys(properties).length) node.properties = properties;
    nodes.push(node);
  }

  const connections = sections
    .filter((s) => s.tag === 'connection')
    .map((s) => ({ signal: s.attrs.signal, from: s.attrs.from, to: s.attrs.to, method: s.attrs.method }));

  return {
    uid: sections.find((s) => s.tag === 'gd_scene')?.attrs.uid ?? null,
    nodes,
    connections,
    externalResources: [...ext.values()],
  };
}

function renderTree(nodes) {
  const lines = [];
  for (const node of nodes) {
    const depth = node.path === '.' ? 0 : node.path.split('/').length;
    let label = `${'  '.repeat(depth)}${node.name}`;
    if (node.type) label += ` (${node.type})`;
    if (node.instance) label += ` [instance: ${node.instance}]`;
    if (node.script) label += ` [script: ${node.script}]`;
    lines.push(label);
  }
  return lines.join('\n');
}

// Parses project.godot / export_presets.cfg style files into { section: { key: rawValue } }.
function parseConfig(text) {
  const result = Object.create(null);
  let section = '';
  let lastKey = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(';')) continue;
    const header = /^\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      section = header[1];
      result[section] ??= Object.create(null);
      lastKey = null;
      continue;
    }
    const prop = /^([\w/.:-]+)\s*=\s*(.*)$/.exec(line);
    if (prop) {
      result[section] ??= Object.create(null);
      lastKey = prop[1];
      result[section][lastKey] = prop[2];
    } else if (lastKey && line.trim() !== '') {
      result[section][lastKey] += '\n' + line;
    }
  }
  return result;
}

// Extracts errors and warnings from Godot's console output.
function parseDiagnostics(output) {
  const diagnostics = [];
  const lines = output.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = /^(SCRIPT ERROR|ERROR|WARNING|USER ERROR|USER WARNING): (.*)$/.exec(lines[i]);
    if (!match) continue;
    const entry = { severity: match[1].includes('WARNING') ? 'warning' : 'error', message: match[2] };
    const at = /^\s+at: .*\((.+):(\d+)\)\s*$/.exec(lines[i + 1] || '');
    if (at) {
      entry.file = at[1];
      entry.line = Number(at[2]);
    }
    diagnostics.push(entry);
  }
  return diagnostics;
}

module.exports = { unquote, parseSections, parseScene, renderTree, parseConfig, parseDiagnostics };
