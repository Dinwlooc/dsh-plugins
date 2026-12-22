import * as budgetWatch from './budget-watch.js';
import * as dshCostMeter from './dsh-cost-meter.js';
import * as dshBudgetGuard from './dsh-budget-guard.js';
import { collectSuggestions } from '../suggestions.js';
import { normalizeAdapterDescriptor } from '../lib/officer-kit/index.js';

export const ADAPTERS = Object.freeze([dshCostMeter, budgetWatch, dshBudgetGuard]);

export async function collectAdapters(context = {}) {
    const adapters = [];
    const data = {};
    for (const adapter of ADAPTERS) {
        let result;
        try { result = await adapter.collect(context); }
        catch (error) { result = { descriptor: { ...adapter.descriptor, installed: false, error: String(error && error.message ? error.message : error) }, data: { available: false } }; }
        adapters.push(normalizeAdapterDescriptor(result.descriptor));
        data[adapter.id] = result.data;
    }
    const suggestions = collectSuggestions({ env: context.env || process.env, adapterIds: adapters.map((a) => a.id), watchedPlugins: context.config && Array.isArray(context.config.watchedPlugins) ? context.config.watchedPlugins : null });
    return { adapters, data, suggestions };
}
