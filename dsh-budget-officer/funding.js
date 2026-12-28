// Funding amortization (资金核销) for prepaid quota plans.
// Recognition model (Owner 2026-12-22): each refresh window has a cash base
// allocation = priceCny * span / cycleDays. Self usage percentage p (0..1) is
// supplied by windowUsedPct[wStart] or quota calibration
// (quotaTotal/quotaValueCny). When p is known, matched panel costs are scaled by
// k = allocation * p / panelCost in real time; on the rotation day
// (wEnd <= today) the whole window is booked as a scheduled recognition block
// for the part not attributed to self (selfForBlock=0 when uncalibrated).
// When p is unknown (uncalibrated) matched panel costs are shown as an
// "assumed self-use" block at k=1 (完全自用假设) without counting toward
// amortized self totals or discount ratio. There is no cash-cap branch.

import { matchModel, priceFieldOrDefault } from './pricing.js';

function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z'));
}
function dayMs(date) { return Date.parse(date + 'T00:00:00Z'); }
function addDays(date, n) { return new Date(dayMs(date) + n * 86400000).toISOString().slice(0, 10); }
function diffDays(a, b) { return Math.round((dayMs(b) - dayMs(a)) / 86400000); }
function daysInMonth(year, month) { return new Date(Date.UTC(year, month, 0)).getUTCDate(); }
function anchorDateOf(year, month, anchorDay) {
    const day = Math.min(anchorDay, daysInMonth(year, month));
    return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}
function nextMonthOf(year, month) { return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }; }
function fixedFundingWindows(startAt, dayCount, refreshDays) {
    const windows = [];
    for (let offset = 0; offset < dayCount; offset += refreshDays) {
        const wStart = addDays(startAt, offset);
        const span = Math.min(refreshDays, dayCount - offset);
        const wEnd = addDays(wStart, span - 1);
        windows.push({ wStart, wEnd, span, naturalEnd: wEnd, naturalSpan: span });
    }
    return windows;
}
function anchoredFundingWindows(startAt, limitEnd, anchorDay) {
    const windows = [];
    const parts = startAt.split('-').map(Number);
    let cursor = startAt;
    let boundaryMonth = nextMonthOf(parts[0], parts[1]);
    let boundary = anchorDateOf(boundaryMonth.year, boundaryMonth.month, anchorDay);
    while (cursor <= limitEnd) {
        const naturalEnd = addDays(boundary, -1);
        const wEnd = naturalEnd < limitEnd ? naturalEnd : limitEnd;
        const span = diffDays(cursor, wEnd) + 1;
        const naturalSpan = diffDays(cursor, naturalEnd) + 1;
        if (span > 0) windows.push({ wStart: cursor, wEnd, span, naturalEnd, naturalSpan });
        if (wEnd >= limitEnd) break;
        cursor = boundary;
        boundaryMonth = nextMonthOf(boundaryMonth.year, boundaryMonth.month);
        boundary = anchorDateOf(boundaryMonth.year, boundaryMonth.month, anchorDay);
    }
    return windows;
}
function offsetMinutesFromIso(iso) {
    const match = /(Z|[+-]\d{2}:\d{2})$/.exec(String(iso || ''));
    if (!match) return 480;
    if (match[1] === 'Z') return 0;
    const sign = match[1][0] === '-' ? -1 : 1;
    return sign * (Number(match[1].slice(1, 3)) * 60 + Number(match[1].slice(4, 6)));
}
function offsetSuffix(minutes) {
    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    return sign + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
}
function dateStartMs(date, offsetMinutes) { return Date.parse(date + 'T00:00:00' + offsetSuffix(offsetMinutes)); }
function calendarDate(timestampMs, fallbackDay, defaultOffsetMinutes) {
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) return fallbackDay;
    const local = new Date(timestampMs + defaultOffsetMinutes * 60000);
    return local.toISOString().slice(0, 10);
}
function accountingDate(plan, timestampMs, fallbackDay, defaultOffsetMinutes) {
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) return fallbackDay;
    const local = new Date(timestampMs + defaultOffsetMinutes * 60000);
    const day = local.toISOString().slice(0, 10);
    const hour = local.getUTCHours() + local.getUTCMinutes() / 60 + local.getUTCSeconds() / 3600;
    return plan.refreshHour > 0 && hour >= plan.refreshHour ? addDays(day, 1) : day;
}
function strings(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean))];
}
function pctValue(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}
function pctMap(value) {
    const out = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
    for (const [key, raw] of Object.entries(value)) {
        if (!validDate(key)) continue;
        const pct = pctValue(raw);
        if (pct !== null) out[key] = pct;
    }
    return out;
}
export function resolveProviderAlias(provider, providerAliases) {
    const normalized = String(provider === undefined || provider === null ? '' : provider).trim().toLowerCase();
    if (!providerAliases || typeof providerAliases !== 'object' || Array.isArray(providerAliases)) return normalized;
    if (!Object.prototype.hasOwnProperty.call(providerAliases, normalized)) return normalized;
    const raw = providerAliases[normalized];
    const mapped = String(raw === undefined || raw === null ? '' : raw).trim().toLowerCase();
    return mapped || normalized;
}
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
function parseIsoTimestampMs(value) {
    if (typeof value !== 'string' || !ISO_TIMESTAMP_PATTERN.test(value)) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
}
function discountFactorValue(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1 ? value : null;
}
function parseProbeModels(value) {
    if (value === undefined || value === null || value === '') return { error: '', map: null };
    if (typeof value !== 'object' || Array.isArray(value)) return { error: 'probeModels must be an object mapping model prefixes (or *) to CLI model ids', map: null };
    const out = {};
    for (const [rawKey, rawValue] of Object.entries(value)) {
        const key = String(rawKey || '').trim().toLowerCase();
        if (!key) return { error: 'probeModels prefix must be a non-empty string or *', map: null };
        if (typeof rawValue !== 'string' || !rawValue.trim()) return { error: 'probeModels.' + key + ' must be a non-empty CLI model id string', map: null };
        if (Object.prototype.hasOwnProperty.call(out, key)) return { error: 'duplicate probeModels prefix: ' + key, map: null };
        out[key] = rawValue.trim();
    }
    return { error: '', map: Object.keys(out).length > 0 ? out : null };
}
export function fundingPlanProbeModelsError(raw) {
    if (!raw || typeof raw !== 'object') return '';
    return parseProbeModels(raw.probeModels).error;
}
function parseModelMultipliers(value) {
    if (value === undefined || value === null || value === '') return { error: '', entries: [] };
    if (typeof value !== 'object' || Array.isArray(value)) return { error: 'modelMultipliers must be an object mapping model prefixes to positive multipliers', entries: [] };
    const out = [];
    const seen = new Set();
    for (const [rawKey, rawValue] of Object.entries(value)) {
        const key = String(rawKey || '').trim().toLowerCase();
        if (!key) return { error: 'modelMultipliers prefix must be a non-empty string', entries: [] };
        if (seen.has(key)) return { error: 'duplicate modelMultipliers prefix: ' + key, entries: [] };
        seen.add(key);
        if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || !(rawValue > 0)) return { error: 'modelMultipliers.' + key + ' must be a finite number greater than 0', entries: [] };
        out.push([key, rawValue]);
    }
    return { error: '', entries: out };
}
function parseModelDiscountFactors(value) {
    if (value === undefined || value === null || value === '') return { error: '', entries: [] };
    if (typeof value !== 'object' || Array.isArray(value)) return { error: 'modelDiscountFactors must be an object mapping model prefixes to discount factors', entries: [] };
    const out = [];
    const seen = new Set();
    for (const [rawKey, rawValue] of Object.entries(value)) {
        const key = String(rawKey || '').trim().toLowerCase();
        if (!key) return { error: 'modelDiscountFactors prefix must be a non-empty string', entries: [] };
        if (seen.has(key)) return { error: 'duplicate modelDiscountFactors prefix: ' + key, entries: [] };
        seen.add(key);
        if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || !(rawValue > 0 && rawValue <= 1)) return { error: 'modelDiscountFactors.' + key + ' must be a finite number greater than 0 and at most 1', entries: [] };
        out.push([key, rawValue]);
    }
    return { error: '', entries: out };
}
export function fundingPlanScheduleError(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
    const hasDiscount = raw.discountFactor !== undefined && raw.discountFactor !== null && raw.discountFactor !== '';
    const hasSegments = raw.segments !== undefined && raw.segments !== null;
    if (hasDiscount && discountFactorValue(raw.discountFactor) === null) return 'discountFactor must be a finite number greater than 0 and at most 1';
    let segmentCount = 0;
    if (hasSegments) {
        if (!Array.isArray(raw.segments)) return 'segments must be an array';
        segmentCount = raw.segments.length;
        let prevEndMs = null;
        for (let index = 0; index < raw.segments.length; index += 1) {
            const segment = raw.segments[index];
            if (!segment || typeof segment !== 'object' || Array.isArray(segment)) return 'segments[' + index + '] must be an object with startAt, endAt and discountFactor';
            const startMs = parseIsoTimestampMs(segment.startAt);
            const endMs = parseIsoTimestampMs(segment.endAt);
            if (startMs === null) return 'segments[' + index + '].startAt must be an ISO timestamp with explicit timezone';
            if (endMs === null) return 'segments[' + index + '].endAt must be an ISO timestamp with explicit timezone';
            if (!(startMs < endMs)) return 'segments[' + index + '] must have startAt earlier than endAt';
            if (discountFactorValue(segment.discountFactor) === null) return 'segments[' + index + '].discountFactor must be a finite number greater than 0 and at most 1';
            if (segment.windowQuotaCny !== undefined && (typeof segment.windowQuotaCny !== 'number' || !Number.isFinite(segment.windowQuotaCny) || segment.windowQuotaCny <= 0)) return 'segments[' + index + '].windowQuotaCny must be a finite number greater than 0';
            if (prevEndMs !== null && startMs !== prevEndMs) return 'segments must be strictly ordered and contiguous without overlap or gaps';
            prevEndMs = endMs;
        }
    }
    if (hasDiscount && segmentCount > 0) return 'discountFactor and non-empty segments are mutually exclusive';
    const model = parseModelDiscountFactors(raw.modelDiscountFactors);
    if (model.error) return model.error;
    if (model.entries.length > 0 && !hasDiscount && segmentCount === 0) return 'modelDiscountFactors requires discountFactor or non-empty segments as the default factor';
    const multipliers = parseModelMultipliers(raw.modelMultipliers);
    if (multipliers.error) return multipliers.error;
    if (multipliers.entries.length > 0 && !hasDiscount && segmentCount === 0) return 'modelMultipliers requires discountFactor or non-empty segments as the default factor';
    return '';
}
function parsePlanDiscount(raw) {
    if (fundingPlanScheduleError(raw)) return { error: true, discountFactor: null, segments: [], modelDiscountFactors: {}, modelMultipliers: {} };
    const hasDiscount = raw.discountFactor !== undefined && raw.discountFactor !== null && raw.discountFactor !== '';
    const discountFactor = hasDiscount ? discountFactorValue(raw.discountFactor) : null;
    const segments = Array.isArray(raw.segments) ? raw.segments.map((segment) => {
        const parsed = {
            startAt: segment.startAt, endAt: segment.endAt,
            discountFactor: discountFactorValue(segment.discountFactor),
            startMs: parseIsoTimestampMs(segment.startAt), endMs: parseIsoTimestampMs(segment.endAt),
        };
        if (segment.windowQuotaCny !== undefined) parsed.windowQuotaCny = segment.windowQuotaCny;
        return parsed;
    }) : [];
    const model = parseModelDiscountFactors(raw.modelDiscountFactors);
    const modelDiscountFactors = {};
    for (const [prefix, factor] of model.entries) modelDiscountFactors[prefix] = factor;
    const multipliers = parseModelMultipliers(raw.modelMultipliers);
    const modelMultipliers = {};
    for (const [prefix, multiplier] of multipliers.entries) modelMultipliers[prefix] = multiplier;
    return { error: false, discountFactor, segments, modelDiscountFactors, modelMultipliers };
}
function modelMatches(plan, model, providerAliases = {}) {
    const provider = resolveProviderAlias(model && model.provider, providerAliases);
    const modelName = String(model && model.model || '').toLowerCase();
    if (plan.providerPrefixes.length > 0 && !plan.providerPrefixes.some((p) => provider.startsWith(resolveProviderAlias(p, providerAliases)))) return false;
    if (plan.modelPrefixes.length > 0 && !plan.modelPrefixes.some((p) => modelName.startsWith(p))) return false;
    return true;
}
function listedPriceFor(priceCatalog, provider, model) {
    const entries = Array.isArray(priceCatalog) ? priceCatalog : (priceCatalog && Array.isArray(priceCatalog.entries) ? priceCatalog.entries : []);
    if (entries.length === 0) return null;
    const hint = String(provider || '');
    let match = hint ? matchModel(hint, model, entries) : null;
    if (!match && /antigravity|agy/i.test(hint)) match = matchModel('google', model, entries);
    return match;
}

export function hasHalfCalibration(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const hasTotal = raw.quotaTotal !== null && raw.quotaTotal !== undefined && raw.quotaTotal !== '';
    const hasValue = raw.quotaValueCny !== null && raw.quotaValueCny !== undefined && raw.quotaValueCny !== '';
    return hasTotal !== hasValue;
}

export function normalizeFundingPlans(plans) {
    const list = Array.isArray(plans) ? plans : [];
    const out = [];
    for (const raw of list) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const name = typeof raw.name === 'string' ? raw.name.trim() : '';
        const price = Number(raw.price);
        const currency = raw.currency === 'USD' ? 'USD' : 'CNY';
        const startAt = raw.startAt;
        const endAt = raw.endAt || '';
        const cycleDays = Number.isInteger(Number(raw.cycleDays)) && Number(raw.cycleDays) > 0 ? Number(raw.cycleDays) : 30;
        const refreshDays = Number.isInteger(Number(raw.refreshDays)) && Number(raw.refreshDays) > 0 ? Number(raw.refreshDays) : 7;
        if (!name || !(price > 0) || !validDate(startAt)) continue;
        if (endAt && (!validDate(endAt) || endAt < startAt)) continue;
        const resolvedEnd = endAt || addDays(startAt, cycleDays - 1);
        const dayCount = diffDays(startAt, resolvedEnd) + 1;
        if (dayCount <= 0) continue;
        const shared = raw.shared === true;
        const windowUsedPct = pctMap(raw.windowUsedPct);
        const quotaTotal = Number.isFinite(Number(raw.quotaTotal)) && Number(raw.quotaTotal) > 0 ? Number(raw.quotaTotal) : null;
        const quotaValueCny = Number.isFinite(Number(raw.quotaValueCny)) && Number(raw.quotaValueCny) > 0 ? Number(raw.quotaValueCny) : null;
        const calibratedQuota = hasHalfCalibration(raw) ? null : quotaTotal;
        const calibratedValue = hasHalfCalibration(raw) ? null : quotaValueCny;
        const rawHour = Number(raw.refreshHour);
        const refreshHour = raw.refreshHour !== undefined && raw.refreshHour !== null && raw.refreshHour !== '' && Number.isFinite(rawHour) && rawHour >= 0 && rawHour < 24 ? rawHour : 0;
        const hasRefreshAnchor = raw.refreshAnchorDay !== undefined && raw.refreshAnchorDay !== null && raw.refreshAnchorDay !== '';
        const refreshAnchorNumber = hasRefreshAnchor ? Number(raw.refreshAnchorDay) : null;
        if (hasRefreshAnchor && ((typeof raw.refreshAnchorDay !== 'number' && typeof raw.refreshAnchorDay !== 'string') || !Number.isFinite(refreshAnchorNumber) || !Number.isInteger(refreshAnchorNumber) || refreshAnchorNumber < 1 || refreshAnchorNumber > 31)) continue;
        const discount = parsePlanDiscount(raw);
        if (discount.error) continue;
        const probeModels = parseProbeModels(raw.probeModels);
        if (probeModels.error) continue;
        const plan = {
            name, price, currency, startAt, endAt: resolvedEnd, cycleDays: dayCount, refreshDays,
            shared, windowUsedPct, quotaTotal: calibratedQuota, quotaValueCny: calibratedValue,
            refreshHour,
            providerPrefixes: strings(raw.providerPrefixes), modelPrefixes: strings(raw.modelPrefixes),
            note: typeof raw.note === 'string' ? raw.note : '',
        };
        if (hasRefreshAnchor) plan.refreshAnchorDay = refreshAnchorNumber;
        if (discount.discountFactor !== null) plan.discountFactor = discount.discountFactor;
        if (discount.segments.length > 0) plan.segments = discount.segments;
        if (Object.keys(discount.modelDiscountFactors).length > 0) plan.modelDiscountFactors = discount.modelDiscountFactors;
        if (Object.keys(discount.modelMultipliers).length > 0) plan.modelMultipliers = discount.modelMultipliers;
        if (probeModels.map) plan.probeModels = probeModels.map;
        out.push(plan);
    }
    return out;
}

export function computeFundingAmortization({ plans = [], days = [], cnyPerUsd = 7.2, today = new Date().toISOString().slice(0, 10), horizonDays = 366, currentUsedPctByPlan = {}, events = null, priceCatalog = null, providerAliases = {} } = {}) {
    const normalized = normalizeFundingPlans(plans);
    const aliases = providerAliases && typeof providerAliases === 'object' && !Array.isArray(providerAliases) ? providerAliases : {};
    const byDay = new Map();
    const getDay = (date) => {
        if (!byDay.has(date)) byDay.set(date, { day: date, modelsMap: new Map(), assumedMap: new Map(), scheduledBlocks: [], amortizedSelfCny: 0, amortizedScheduledCny: 0, amortizedTotalCny: 0, assumedSelfCny: 0 });
        return byDay.get(date);
    };
    const usageByDay = new Map();
    for (const row of Array.isArray(days) ? days : []) {
        if (row && validDate(row.day)) usageByDay.set(row.day, row);
    }
    const hasEvents = Array.isArray(events) && events.some((ev) => ev && validDate(ev.day) && Number.isFinite(Number(ev.costCny)) && Number(ev.costCny) > 0);
    const usageEvents = hasEvents ? events.map((ev, index) => ({
        id: ev.id !== undefined ? String(ev.id) : 'ev' + index,
        day: ev.day, timestamp: Number(ev.timestamp), provider: String(ev.provider || ''), model: String(ev.model || '?'),
        cost: Math.max(0, Number(ev.costCny) || 0),
        tokens: ev.tokens && typeof ev.tokens === 'object' ? { input: Number(ev.tokens.input) || 0, output: Number(ev.tokens.output) || 0, cacheRead: Number(ev.tokens.cacheRead) || 0, cacheWrite: Number(ev.tokens.cacheWrite) || 0 } : null,
    })).filter((ev) => validDate(ev.day) && ev.cost > 0) : [];
    const defaultOffsetMinutes = -new Date().getTimezoneOffset();
    const claimed = new Set();
    const summaries = [];
    for (const plan of normalized) {
        const priceCny = plan.currency === 'USD' ? plan.price * cnyPerUsd : plan.price;
        const dayCount = Math.min(plan.cycleDays, horizonDays);
        const dailyRate = priceCny / dayCount;
        let totalSelf = 0;
        let totalScheduled = 0;
        let totalAssumed = 0;
        let attributedPanel = 0;
        let windows = 0;
        const sources = new Set();
        const rawCurrentUsed = currentUsedPctByPlan && typeof currentUsedPctByPlan === 'object' ? Number(currentUsedPctByPlan[plan.name]) : NaN;
        const currentUsedPct = Number.isFinite(rawCurrentUsed) ? Math.max(0, Math.min(100, rawCurrentUsed)) : null;
        const eventsByDate = new Map();
        const matchedEventIds = new Set();
        if (hasEvents) {
            for (const ev of usageEvents) {
                if (!modelMatches(plan, ev, aliases)) continue;
                const date = accountingDate(plan, ev.timestamp, ev.day, defaultOffsetMinutes);
                const displayDate = calendarDate(ev.timestamp, ev.day, defaultOffsetMinutes);
                if (date > today && displayDate > today) continue;
                if (!eventsByDate.has(date)) eventsByDate.set(date, []);
                eventsByDate.get(date).push({ ...ev, displayDate });
            }
        }
        const windowList = plan.refreshAnchorDay !== undefined
            ? anchoredFundingWindows(plan.startAt, addDays(plan.startAt, dayCount - 1), plan.refreshAnchorDay)
            : fixedFundingWindows(plan.startAt, dayCount, plan.refreshDays);
        const modelFactorEntries = plan.modelDiscountFactors ? Object.entries(plan.modelDiscountFactors).sort((a, b) => b[0].length - a[0].length) : [];
        const modelMultiplierEntries = plan.modelMultipliers ? Object.entries(plan.modelMultipliers).sort((a, b) => b[0].length - a[0].length) : [];
        const planHasDiscountRate = plan.discountFactor !== undefined || (Array.isArray(plan.segments) && plan.segments.length > 0) || modelFactorEntries.length > 0 || modelMultiplierEntries.length > 0;
        let cashBaseTotal = 0;
        for (const { wStart, wEnd, span, naturalEnd, naturalSpan } of windowList) {
            const quotaWindowCny = plan.quotaTotal !== null && plan.quotaValueCny !== null ? plan.quotaTotal * plan.quotaValueCny : null;
            const discountSegments = Array.isArray(plan.segments) && plan.segments.length > 0 ? plan.segments : null;
            const hasDiscountRate = plan.discountFactor !== undefined || discountSegments !== null || modelFactorEntries.length > 0 || modelMultiplierEntries.length > 0;
            let allocation = dailyRate * span;
            if (hasDiscountRate) {
                let resolved = null;
                if (discountSegments) {
                    const anchorOffset = offsetMinutesFromIso(discountSegments[0].startAt);
                    const wStartMs = dateStartMs(wStart, anchorOffset);
                    const wEndExclMs = dateStartMs(addDays(wEnd, 1), anchorOffset);
                    const segmentHits = discountSegments.filter((segment) => segment.startMs < wEndExclMs && segment.endMs > wStartMs).sort((a, b) => a.startMs - b.startMs);
                    if (segmentHits.length > 0 && segmentHits.every((segment) => segment.windowQuotaCny !== undefined)) {
                        const truncated = wEnd < naturalEnd;
                        if (truncated && span === 1) {
                            resolved = 0;
                        } else if (segmentHits.length === 1) {
                            const segment = segmentHits[0];
                            resolved = segment.windowQuotaCny * segment.discountFactor;
                            if (truncated && naturalSpan > 0) resolved = resolved * (span / naturalSpan);
                        } else {
                            let mixed = segmentHits[0].windowQuotaCny * segmentHits[0].discountFactor;
                            const windowMs = wEndExclMs - wStartMs;
                            for (let index = 1; index < segmentHits.length; index += 1) {
                                const previous = segmentHits[index - 1];
                                const current = segmentHits[index];
                                const fraction = windowMs > 0 ? Math.min(1, Math.max(0, (wEndExclMs - current.startMs) / windowMs)) : 0;
                                mixed += Math.max(0, current.windowQuotaCny - previous.windowQuotaCny) * fraction * current.discountFactor;
                            }
                            resolved = mixed;
                            if (truncated && naturalSpan > 0) resolved = resolved * (span / naturalSpan);
                        }
                    }
                } else if (plan.discountFactor !== undefined && quotaWindowCny !== null && quotaWindowCny > 0) {
                    resolved = plan.refreshAnchorDay !== undefined && span === 1 && wEnd < naturalEnd ? 0 : quotaWindowCny * plan.discountFactor;
                }
                if (resolved !== null) allocation = resolved;
                cashBaseTotal += allocation;
            }
            windows += 1;
            const entries = [];
            let panelCost = 0;
            for (let d = 0; d < span; d += 1) {
                const date = addDays(wStart, d);
                const dateEvents = hasEvents ? (eventsByDate.get(date) || []).filter((ev) => ev.displayDate <= today) : [];
                if (date > today && dateEvents.length === 0) break;
                if (hasEvents) {
                    for (const ev of dateEvents) {
                        if (claimed.has(ev.id)) continue;
                        matchedEventIds.add(ev.id);
                        entries.push({ date, displayDate: ev.displayDate, provider: ev.provider, model: ev.model, claimKey: ev.id, cost: ev.cost, tokens: ev.tokens, timestamp: ev.timestamp });
                        panelCost += ev.cost;
                    }
                    continue;
                }
                if (date > today) break;
                const usageRow = usageByDay.get(date);
                if (!usageRow) continue;
                const models = Array.isArray(usageRow.models) ? usageRow.models : [];
                for (const model of models) {
                    if (!modelMatches(plan, model, aliases)) continue;
                    const modelName = String(model.model || model.key || '?');
                    const provider = String(model.provider || '');
                    const claimKey = date + '|' + provider + '|' + modelName;
                    if (claimed.has(claimKey)) continue;
                    const cost = Math.max(0, Number(model.costCny) || 0);
                    if (cost <= 0) continue;
                    entries.push({ date, displayDate: date, provider, model: modelName, claimKey, cost, tokens: null });
                    panelCost += cost;
                }
            }
            let usedPct = null;
            let usedPctSource = 'unknown';
            let quotaTokenFraction = null;
            const listedWindowUsd = quotaWindowCny !== null && quotaWindowCny >= allocation ? quotaWindowCny / cnyPerUsd : null;
            if (priceCatalog && listedWindowUsd !== null && listedWindowUsd > 0 && entries.length > 0) {
                let sumUsd = 0; let priced = 0; let withTokens = 0;
                for (const entry of entries) {
                    if (!entry.tokens) continue;
                    withTokens += 1;
                    const match = listedPriceFor(priceCatalog, entry.provider, entry.model);
                    if (!match || !match.cost) continue;
                    priced += 1;
                    const t = entry.tokens;
                    const cost = match.cost;
                    const inputPrice = Number(cost.input) || 0;
                    const cacheReadPrice = priceFieldOrDefault(cost, 'cacheRead', inputPrice);
                    const cacheWritePrice = priceFieldOrDefault(cost, 'cacheWrite', inputPrice);
                    sumUsd += ((Number(t.input) || 0) * inputPrice + (Number(t.output) || 0) * (Number(cost.output) || 0) + (Number(t.cacheRead) || 0) * cacheReadPrice + (Number(t.cacheWrite) || 0) * cacheWritePrice) / 1e6;
                }
                if (entries.length > 0 && withTokens === entries.length && priced === entries.length) quotaTokenFraction = sumUsd / listedWindowUsd;
            }
            if (hasDiscountRate) {
                usedPctSource = 'discount-rate';
                if (Object.prototype.hasOwnProperty.call(plan.windowUsedPct, wStart)) sources.add('window');
            } else if (Object.prototype.hasOwnProperty.call(plan.windowUsedPct, wStart)) { usedPct = plan.windowUsedPct[wStart]; usedPctSource = 'window'; }
            else if (quotaTokenFraction !== null) { usedPct = Math.min(100, quotaTokenFraction * 100); usedPctSource = 'quota-pricing'; }
            else if (quotaWindowCny !== null && quotaWindowCny >= allocation) { usedPct = Math.min(100, (panelCost / quotaWindowCny) * 100); usedPctSource = 'quota-calibration'; }
            else usedPctSource = 'uncalibrated';
            const uncalibrated = !hasDiscountRate && usedPct === null;
            const p = uncalibrated ? null : usedPct / 100;
            const openCurrentWindow = (today >= wStart || entries.length > 0) && today < wEnd;
            sources.add(usedPctSource);
            let selfUsed = 0;
            let scheduled = 0;
            if (hasDiscountRate) {
                const hits = [];
                for (const entry of entries) {
                    let factor = null;
                    if (discountSegments) {
                        const rawTs = Number(entry.timestamp);
                        const ts = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.parse(entry.date + 'T00:00:00Z') - defaultOffsetMinutes * 60000;
                        const segment = discountSegments.find((s) => s.startMs <= ts && ts < s.endMs);
                        if (!segment) {
                            if (matchedEventIds.has(entry.claimKey)) matchedEventIds.delete(entry.claimKey);
                            continue;
                        }
                        factor = segment.discountFactor;
                    } else {
                        factor = plan.discountFactor;
                    }
                    const modelKey = String(entry.model || '').toLowerCase();
                    const baseFactor = factor;
                    const override = modelFactorEntries.find(([prefix]) => modelKey.startsWith(prefix));
                    const multiplier = override ? null : modelMultiplierEntries.find(([prefix]) => modelKey.startsWith(prefix));
                    if (override) factor = override[1];
                    else if (multiplier && Number.isFinite(baseFactor)) factor = baseFactor * multiplier[1];
                    hits.push({ entry, factor, rawSelf: entry.cost * factor });
                }
                let hitPanelCost = 0;
                let rawSelfW = 0;
                for (const hit of hits) {
                    hitPanelCost += hit.entry.cost;
                    rawSelfW += hit.rawSelf;
                }
                const hasWindowPct = Object.prototype.hasOwnProperty.call(plan.windowUsedPct, wStart);
                let selfW = rawSelfW;
                if (hasWindowPct) selfW = rawSelfW > 0 ? allocation * (plan.windowUsedPct[wStart] / 100) : 0;
                const scale = hasWindowPct && rawSelfW > 0 ? (allocation * (plan.windowUsedPct[wStart] / 100)) / rawSelfW : 1;
                for (const hit of hits) {
                    const entry = hit.entry;
                    claimed.add(entry.claimKey);
                    const amortized = hasWindowPct ? (rawSelfW > 0 ? hit.rawSelf * scale : 0) : hit.rawSelf;
                    const bucket = getDay(entry.displayDate || entry.date);
                    const key = entry.provider + '|' + entry.model;
                    const prev = bucket.modelsMap.get(key) || { provider: entry.provider, model: entry.model, costCny: 0, panelCostCny: 0 };
                    prev.costCny += amortized;
                    prev.panelCostCny += entry.cost;
                    bucket.modelsMap.set(key, prev);
                    bucket.amortizedSelfCny += amortized;
                    bucket.amortizedTotalCny += amortized;
                }
                if (hitPanelCost > 0) attributedPanel += hitPanelCost;
                selfUsed = selfW;
                totalSelf += selfW;
            } else if (uncalibrated) {
                for (const entry of entries) claimed.add(entry.claimKey);
                if (openCurrentWindow && currentUsedPct !== null && panelCost > 0) {
                    selfUsed = allocation * (currentUsedPct / 100);
                    const k = selfUsed / panelCost;
                    for (const entry of entries) {
                        const bucket = getDay(entry.displayDate || entry.date);
                        const key = entry.provider + '|' + entry.model;
                        const prev = bucket.assumedMap.get(key) || { provider: entry.provider, model: entry.model, costCny: 0, assumed: true };
                        const assumed = entry.cost * k;
                        prev.costCny += assumed;
                        bucket.assumedMap.set(key, prev);
                        bucket.assumedSelfCny += assumed;
                        totalAssumed += assumed;
                    }
                }
            } else {
                selfUsed = allocation * p;
                if (panelCost > 0) {
                    const k = selfUsed / panelCost;
                    for (const entry of entries) {
                        claimed.add(entry.claimKey);
                        const amortized = entry.cost * k;
                        const bucket = getDay(entry.displayDate || entry.date);
                        const key = entry.provider + '|' + entry.model;
                        const prev = bucket.modelsMap.get(key) || { provider: entry.provider, model: entry.model, costCny: 0, panelCostCny: 0 };
                        prev.costCny += amortized;
                        prev.panelCostCny += entry.cost;
                        bucket.modelsMap.set(key, prev);
                        bucket.amortizedSelfCny += amortized;
                        bucket.amortizedTotalCny += amortized;
                    }
                    attributedPanel += panelCost;
                    totalSelf += selfUsed;
                } else {
                    for (const entry of entries) claimed.add(entry.claimKey);
                }
            }
            if (wEnd <= today) {
                if (hasDiscountRate) scheduled = Math.max(0, allocation - selfUsed);
                else {
                    const selfForBlock = !uncalibrated && panelCost > 0 ? selfUsed : 0;
                    scheduled = Math.max(0, allocation - selfForBlock);
                }
                if (scheduled > 0) {
                    const base = scheduled / span;
                    for (let d = 0; d < span; d += 1) {
                        const date = addDays(wStart, d);
                        const share = d === span - 1 ? Math.max(0, scheduled - base * (span - 1)) : base;
                        const bucket = getDay(date);
                        bucket.scheduledBlocks.push({ planName: plan.name, costCny: share, kind: 'scheduled', windowStart: wStart, windowEnd: wEnd, windowSpan: span, windowScheduledCny: scheduled });
                        bucket.amortizedScheduledCny += share;
                        bucket.amortizedTotalCny += share;
                    }
                    totalScheduled += scheduled;
                }
            }
        }
        if (hasEvents) for (const id of matchedEventIds) claimed.add(id);
        const summary = {
            name: plan.name, price: plan.price, currency: plan.currency, priceCny, shared: plan.shared,
            windowUsedPct: { ...plan.windowUsedPct }, quotaTotal: plan.quotaTotal, quotaValueCny: plan.quotaValueCny,
            startAt: plan.startAt, endAt: plan.endAt, cycleDays: plan.cycleDays, refreshDays: plan.refreshDays,
            refreshHour: plan.refreshHour,
            providerPrefixes: plan.providerPrefixes, modelPrefixes: plan.modelPrefixes, note: plan.note,
            allocationCny: planHasDiscountRate ? cashBaseTotal : dailyRate * dayCount, cashVarianceCny: planHasDiscountRate ? priceCny - cashBaseTotal : 0, selfAmortizedCny: totalSelf, scheduledCny: totalScheduled, assumedSelfCny: totalAssumed,
            assumedUsedPct: currentUsedPct,
            windows, usedPctSources: [...sources], effectiveDiscount: attributedPanel > 0 ? (attributedPanel - totalSelf) / attributedPanel : null,
        };
        if (plan.refreshAnchorDay !== undefined) summary.refreshAnchorDay = plan.refreshAnchorDay;
        if (plan.discountFactor !== undefined) summary.discountFactor = plan.discountFactor;
        if (plan.modelDiscountFactors && Object.keys(plan.modelDiscountFactors).length > 0) summary.modelDiscountFactors = { ...plan.modelDiscountFactors };
        if (plan.modelMultipliers && Object.keys(plan.modelMultipliers).length > 0) summary.modelMultipliers = { ...plan.modelMultipliers };
        if (Array.isArray(plan.segments) && plan.segments.length > 0) summary.segments = plan.segments.map((segment) => ({ ...segment }));
        summaries.push(summary);
    }
    if (normalized.length > 0 && hasEvents) {
        for (const ev of usageEvents) {
            if (claimed.has(ev.id) || ev.day > today) continue;
            claimed.add(ev.id);
            const bucket = getDay(ev.day);
            const key = ev.provider + '|' + ev.model;
            const prev = bucket.modelsMap.get(key) || { provider: ev.provider, model: ev.model, costCny: 0, panelCostCny: 0 };
            prev.costCny += ev.cost; prev.panelCostCny += ev.cost;
            bucket.modelsMap.set(key, prev);
            bucket.amortizedSelfCny += ev.cost;
            bucket.amortizedTotalCny += ev.cost;
        }
    } else if (normalized.length > 0) for (const [date, usageRow] of usageByDay.entries()) {
        if (date > today) continue;
        const models = Array.isArray(usageRow.models) ? usageRow.models : [];
        for (const model of models) {
            const modelName = String(model.model || model.key || '?');
            const provider = String(model.provider || '');
            const claimKey = date + '|' + provider + '|' + modelName;
            if (claimed.has(claimKey)) continue;
            const cost = Math.max(0, Number(model.costCny) || 0);
            if (cost <= 0) continue;
            claimed.add(claimKey);
            const bucket = getDay(date);
            const key = provider + '|' + modelName;
            const prev = bucket.modelsMap.get(key) || { provider, model: modelName, costCny: 0, panelCostCny: 0 };
            prev.costCny += cost;
            prev.panelCostCny += cost;
            bucket.modelsMap.set(key, prev);
            bucket.amortizedSelfCny += cost;
            bucket.amortizedTotalCny += cost;
        }
    }
    const dayEntries = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((bucket) => ({
        day: bucket.day,
        amortizedModels: [...bucket.modelsMap.values()].sort((a, b) => (b.costCny - a.costCny)),
        assumedModels: [...bucket.assumedMap.values()].sort((a, b) => (b.costCny - a.costCny)),
        scheduledBlocks: bucket.scheduledBlocks,
        amortizedSelfCny: bucket.amortizedSelfCny,
        amortizedScheduledCny: bucket.amortizedScheduledCny,
        amortizedTotalCny: bucket.amortizedTotalCny,
        assumedSelfCny: bucket.assumedSelfCny,
        fundingCny: bucket.amortizedTotalCny,
        fundingUsedCny: bucket.amortizedSelfCny,
    }));
    return {
        configured: normalized.length > 0,
        plans: summaries,
        totalAllocationCny: summaries.reduce((n, p) => n + p.allocationCny, 0),
        totalSelfAmortizedCny: summaries.reduce((n, p) => n + p.selfAmortizedCny, 0),
        totalScheduledCny: summaries.reduce((n, p) => n + p.scheduledCny, 0),
        totalAssumedCny: summaries.reduce((n, p) => n + p.assumedSelfCny, 0),
        totalCashVarianceCny: summaries.reduce((n, p) => n + p.cashVarianceCny, 0),
        days: Object.fromEntries(dayEntries.map((entry) => [entry.day, entry])),
    };
}
