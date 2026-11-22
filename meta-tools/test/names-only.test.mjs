// names-only.test.mjs - the catalog must collapse NAMES_ONLY_TOOLS to `- name`
// BEFORE the freeze, so the frozen runtime-context text is the slim one.
import assert from 'node:assert/strict';
import { NAMES_ONLY_TOOLS, collapseNamesOnly, applyNamesOnly, freezeManifest } from '../lib/tool-search.js';

const manifest = [
  'Deferred tool catalog — header',
  '## ungrouped',
  '- pwsh: Run a PowerShell command (long description).',
  '- plugin_manager: List plugins or bundles in the current profile.',
  '- replace_in_files: Replace every whole-word occurrence.',
  '## collab',
  '- list_agents: List your entire subagent tree.',
  '- send_message: Send a message to an agent.',
].join('\n');

// 1. name-only tools lose the description, others keep it
const out = collapseNamesOnly(manifest);
assert.ok(out.includes('- plugin_manager\n'), 'plugin_manager collapsed');
assert.ok(out.includes('- list_agents\n'), 'list_agents collapsed');
assert.ok(out.includes('- pwsh: '), 'pwsh keeps description');
assert.ok(out.includes('- send_message: '), 'send_message keeps description');
assert.ok(out.includes('- replace_in_files: '), 'text tool keeps description');
assert.ok(out.includes('Deferred tool catalog'), 'header untouched');

// 2. idempotent
assert.equal(collapseNamesOnly(out), out);

// 3. assembly-level: only the manifest context changes
const asm = { tools: [], sections: [{ name: 'x', text: 'y' }], contexts: [
  { name: 'other', text: '- plugin_manager: keep me' },
  { name: 'tool-search:catalog', text: manifest },
] };
const slim = applyNamesOnly(asm);
assert.equal(slim.contexts[0].text, '- plugin_manager: keep me', 'foreign context untouched');
assert.ok(slim.contexts[1].text.includes('- plugin_manager\n'), 'catalog collapsed');
assert.equal(asm.contexts[1].text, manifest, 'input not mutated');

// 4. the freeze must store the SLIM text (collapse before freeze)
const frozen = new Map();
const scope = { session: { id: 's1' } };
freezeManifest(applyNamesOnly(asm), scope, frozen);
const key = [...frozen.keys()][0];
assert.ok(frozen.get(key).text.includes('- plugin_manager\n'), 'frozen text is the slim one');

// 5. the block mover loses its schema, the other text tools keep theirs (Owner 2026-11-16)
// 锚定 Owner 原话：「move_block使用率较低，可以写入仅名字的显示层。」
assert.ok(NAMES_ONLY_TOOLS.has('move_block'), 'the block mover is names-only');
assert.ok(!NAMES_ONLY_TOOLS.has('swap_blocks'), 'a retired tool is not in the policy list');
const moverManifest = ['## file-ops', '- move_block: move a line range.',
  '- copy_block: copy a line range.', '- replace_in_files: replace every whole word.',
  '- replace_lines: rewrite a line range.', '- find_messages: read the transcript.'].join('\n');
const slimMovers = collapseNamesOnly(moverManifest);
assert.ok(slimMovers.includes('- move_block\n'), 'move_block collapsed');
assert.ok(slimMovers.includes('- copy_block: '), 'copy_block keeps its description');
assert.ok(slimMovers.includes('- replace_in_files: '), 'replace_in_files keeps its description');
assert.ok(slimMovers.includes('- replace_lines: '), 'replace_lines keeps its description');
assert.ok(slimMovers.includes('- find_messages: '), 'find_messages keeps its description');

console.log('RESULT names-only-fixtures: 5/5');