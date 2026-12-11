// fields.js — 设置面的唯一字段表。客户端只渲染，服务端按本表校验。
// 时长字段一律以文本存储（s/m/h/d 可混用、ms 独立），运行时用 parseDuration 折算成毫秒。
export const FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', default: false, label: '保温总开关', hint: '关闭后不发任何保温或收尾轮次。' },
    { key: 'idleBeforeSmoke', type: 'duration', default: '90m', min: 5000, max: 7200000, label: '沉默多久发保温', hint: '5s~2h；测试用短阈值，生产须短于前缀存续下限（2h）。模型分档表未命中时用本值。' },
    { key: 'cooldownModels', type: 'durationMap', default: 'deepseek=105m', label: '不可保温模型的冷却保险', hint: '形如 deepseek=105m；模型名含该子串即判为不可保温。起算点见 cooldownShared：默认按同一供应商与模型的首块窗口，关闭时按会话创建时间；不因请求刷新。到期发冷却警告并要求立即收尾。留空表示不启用。' },
    { key: 'cooldownShared', type: 'boolean', default: true, label: '跨会话共用冷却窗口', hint: '同一供应商与模型的首块缓存跨会话复用：冷却按该键最早一次首块写入起算，后加入的会话不重置。关掉则回到按会话创建时间起算。块粒度见 blockTokens。' },
    { key: 'modelIdle', type: 'durationMap', default: '', maxLength: 400, label: '按模型分档的保温阈值', hint: '形如 gemini=3m, claude=5m；模型名含该子串即用该阈值，未命中回落上面的沉默阈值。留空表示只用默认表与全局阈值。' },
    { key: 'closeoutRatio', type: 'number', integer: false, default: 0.3, min: 0.05, max: 0.9, label: '收尾控制线（上下文占比）', hint: '保温轮次到来时占比已越过该值，该轮次改作收尾。' },
    { key: 'maxSmokes', type: 'number', default: 2, min: 1, max: 400, label: '连续保温上限', hint: '连续该次数仍无 Owner 回应即转收尾。模型分档命中时，本值只决定「保温要覆盖多久」：覆盖时长 = 本值 × 沉默阈值，次数按分档阈值自动折算。' },
    { key: 'maxSmokesCap', type: 'number', default: 240, min: 1, max: 2000, label: '折算次数上限', hint: '分档模型的次数按覆盖时长自动放大，超过本数即截断，避免极短阈值把会话按在高频轮次里。' },
    { key: 'contextWindowTokens', type: 'number', default: 200000, min: 8000, max: 2000000, label: '上下文窗口（token，兜底）', hint: '宿主逐请求会报告窗口容量，优先采用；仅当宿主未报告时用本值兜底。' },
    { key: 'closeoutDir', type: 'string', default: '', maxLength: 400, label: '收尾短文目录', hint: '留空表示 $DSH_HOME/session-warmth/closeout。' },
    { key: 'dryRun', type: 'boolean', default: true, label: '演练模式', hint: '开：只把「本该发」记进日志，不真发；关：真发保温与收尾轮次。' },
    { key: 'readings', type: 'boolean', default: true, label: '缓存读数落盘', hint: '按请求把供应商、模型与缓存命中量写入 readings.jsonl；只写盘与离线复算，不改判定。' },
    { key: 'blockTokens', type: 'number', default: 1024, min: 128, max: 65536, label: '缓存块（token）', hint: '前缀缓存的分块粒度：取供应商文档载明的最小块 1024 Token；判「首块是否还在」用 cacheRead 与本值比较，本工作区未单独复测。' },
]);

export function fieldByKey(key) {
    return FIELDS.find((field) => field.key === key);
}

export function defaults() {
    const out = {};
    for (const field of FIELDS) out[field.key] = field.default;
    return out;
}
