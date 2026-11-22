// dsh-prompt-shadow — 全局遮蔽系统提示段（不绑定任何 preset）。
//
// dsh-system-prompt.assemble() 合并完各层段后运行 waterfall：
//   ctx.waterfall(scope, 'system-prompt/assemble', assembly, context, ...)
// 返回的 sections 被直接采用（无 complete 段时）。因此全局监听该 waterfall、
// 在 next() 之后过滤掉指定名字的段，即可对所有 preset/agent 生效，
// 不需要复制任何预设清单。监听签名与 meta-tools 的既有实现一致。
export const name = 'dsh-prompt-shadow';

const DEFAULT_SECTIONS = [
    'harness:source',
    'app:web-surface',
    'ui:deliverable-file-references',
];

export function apply(ctx, config = {}) {
    const names = new Set(Array.isArray(config.sections) ? config.sections : DEFAULT_SECTIONS);
    if (names.size === 0) return;
    ctx.effect(() => ctx.on('system-prompt/assemble', async (assembly, _context, next) => {
        const settled = typeof next === 'function' ? await next() : assembly;
        if (settled === null || typeof settled !== 'object' || !Array.isArray(settled.sections)) return settled;
        const kept = settled.sections.filter((section) => !names.has(section?.name));
        return kept.length === settled.sections.length ? settled : { ...settled, sections: kept };
    }), 'dsh-prompt-shadow: shadow sections');
}
