// dsh-prompt-presets 客户端单位夹具：加载 client.js（stub window + react），直测 K/M/B 解析与格式化。
// 运行：node test/client-units.mjs
let loaded = null;
globalThis.window = { __ModuleLoader__: { load: (mod) => { loaded = mod; } } };
globalThis.document = { getElementById: () => null, createElement: () => ({ set textContent(_v) {}, set id(_v) {} }), head: { appendChild() {} } };

await import('../client.js');
if (loaded === null || typeof loaded.factory !== 'function') {
    console.log('FAIL  client factory not registered');
    process.exit(1);
}
const reactStub = {
    createElement: () => null,
    useState: (initial) => [initial, () => {}],
    useCallback: (fn) => fn,
    useEffect: () => {},
};
const plugin = loaded.factory(() => reactStub);
const { parseTokens, formatUnits } = plugin;

const results = [];
function check(name, ok, detail = '') {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  :: ' + detail : ''}`);
}

const parse = [
    ['100K', 100000], ['100k', 100000], ['1M', 1000000], ['2.5M', 2500000],
    ['1B', 1000000000], ['0.5B', 500000000], ['250K', 250000], ['750', 750],
    ['1_000K', 1000000], [' 2 M ', 2000000],
];
for (const [text, expected] of parse) {
    check('parse ' + JSON.stringify(text), parseTokens(text) === expected, String(parseTokens(text)));
}
for (const bad of ['', 'K', 'abc', '1.2.3M', '-1K', '0', '1T']) {
    check('parse rejects ' + JSON.stringify(bad), parseTokens(bad) === null, String(parseTokens(bad)));
}

const format = [
    [100000, '100K'], [1000000, '1M'], [1500000, '1.5M'], [2000000000, '2B'],
    [100, '100'], [250500, '250.5K'],
];
for (const [value, expected] of format) {
    check('format ' + value, formatUnits(value) === expected, formatUnits(value));
}
check('round trip 1M', parseTokens(formatUnits(1000000)) === 1000000);


// composeDraft：有原文时不覆盖（Owner 2026-12-03）
const { composeDraft } = plugin;
check('append into empty draft', composeDraft('', '按规程继续', 'append') === '按规程继续', composeDraft('', '按规程继续', 'append'));
check('append keeps the handwritten text', composeDraft('手写原文', '按规程继续', 'append') === '手写原文\n按规程继续', JSON.stringify(composeDraft('手写原文', '按规程继续', 'append')));
check('append trims trailing blank lines', composeDraft('手写原文\n\n', '按规程继续', 'append') === '手写原文\n按规程继续', JSON.stringify(composeDraft('手写原文\n\n', '按规程继续', 'append')));
check('lead inserts on the first line', composeDraft('手写原文', '插件任务：', 'lead') === '插件任务：\n手写原文', JSON.stringify(composeDraft('手写原文', '插件任务：', 'lead')));
check('lead into empty draft stays single line', composeDraft('', '任务：', 'lead') === '任务：', composeDraft('', '任务：', 'lead'));
check('whitespace-only draft counts as empty', composeDraft('   \n ', 'x', 'append') === 'x', JSON.stringify(composeDraft('   \n ', 'x', 'append')));


// ensureStop：快速追加整句以句号收尾（Owner 2026-12-03）
const { ensureStop } = plugin;
check('adds a period to a bare command', ensureStop('按规程继续') === '按规程继续。', ensureStop('按规程继续'));
check('keeps an existing period', ensureStop('按规程收尾。') === '按规程收尾。', ensureStop('按规程收尾。'));
check('keeps other end marks', ensureStop('这样？') === '这样？' && ensureStop('Done!') === 'Done!', ensureStop('Done!'));
check('trims surrounding blanks', ensureStop('  按规程继续  ') === '按规程继续。', JSON.stringify(ensureStop('  按规程继续  ')));
check('empty stays empty', ensureStop('') === '', JSON.stringify(ensureStop('')));
check('append result carries the period', composeDraft('原文', ensureStop('按规程继续'), 'append') === '原文\n按规程继续。', JSON.stringify(composeDraft('原文', ensureStop('按规程继续'), 'append')));
check('lead command is not punctuated by composeDraft', composeDraft('原文', 'plugin任务：', 'lead') === 'plugin任务：\n原文', JSON.stringify(composeDraft('原文', 'plugin任务：', 'lead')));

const failed = results.filter((r) => !r.ok);
console.log(`\nRESULT prompt-presets units: pass=${results.length - failed.length} fail=${failed.length}`);
process.exit(failed.length ? 1 : 0);
