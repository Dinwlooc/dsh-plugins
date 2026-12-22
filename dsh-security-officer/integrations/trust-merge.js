// Merge dsh-plugin-trust scan findings into the security-officer audit findings,
// deduplicating scopes shared by both static scanners.
const TRUST_TO_CATEGORY = Object.freeze({
    exec: 'shell',
    network: 'network',
    fsRead: 'fs',
    fsWrite: 'fs',
    env: 'env',
    credentials: 'credentials',
    sessionRead: 'session',
    process: 'process',
    uiDom: 'ui',
});

const OVERLAP_CATEGORIES = new Set(['network', 'shell', 'fs', 'env', 'eval']);

function categoryRisk(severity) {
    if (severity === 'high') return 'high';
    if (severity === 'medium') return 'medium';
    return 'low';
}

function trustFiles(finding) {
    return Array.isArray(finding && finding.files)
        ? finding.files.filter((file) => file && typeof file.file === 'string').map((file) => ({ file: file.file.replace(/\\/g, '/'), line: typeof file.line === 'number' ? file.line : null }))
        : [];
}

function mergeTrustCategories(extraMap, finding) {
    const id = TRUST_TO_CATEGORY[finding.id] || finding.id;
    const files = trustFiles(finding);
    const existing = extraMap.get(id);
    if (!existing) {
        extraMap.set(id, {
            id,
            label: String(finding.label || id),
            risk: categoryRisk(finding.severity),
            files: files.map((file) => file.file),
            matches: files.map((file) => ({ file: file.file, line: file.line, column: null, snippet: '' })),
            trust: {
                declared: finding.declared === true,
                severity: String(finding.severity || 'low'),
                count: typeof finding.count === 'number' ? finding.count : files.length,
            },
        });
        return;
    }
    for (const file of files) {
        if (!existing.files.includes(file.file)) existing.files.push(file.file);
        existing.matches.push({ file: file.file, line: file.line, column: null, snippet: '' });
    }
    existing.trust.declared = existing.trust.declared && finding.declared === true;
    existing.trust.count += typeof finding.count === 'number' ? finding.count : files.length;
    if (finding.severity === 'high') existing.trust.severity = 'high';
    else if (finding.severity === 'medium' && existing.trust.severity !== 'high') existing.trust.severity = 'medium';
    if (categoryRisk(finding.severity) === 'high') existing.risk = 'high';
}

export function mergeTrustAudit(auditFindings = [], trustData = null) {
    const baseFindings = Array.isArray(auditFindings) ? auditFindings : [];
    if (!trustData || trustData.available !== true || !Array.isArray(trustData.plugins)) {
        return { available: false, findings: baseFindings, summary: null, metrics: null, dedupe: { suppressedTrustFindings: 0, mergedCategories: 0, addedCategories: 0, introducedPlugins: 0 } };
    }
    const trustPlugins = trustData.plugins;
    const trustByName = new Map();
    for (const plugin of trustPlugins) {
        if (plugin && typeof plugin.name === 'string' && !trustByName.has(plugin.name)) trustByName.set(plugin.name, plugin);
    }
    const seen = new Set();
    const merged = [];
    let suppressedTrustFindings = 0;
    let mergedCategories = 0;
    let addedCategories = 0;
    for (const base of baseFindings) {
        if (!base || typeof base.name !== 'string') continue;
        seen.add(base.name);
        const trustPlugin = trustByName.get(base.name) || null;
        const categories = (Array.isArray(base.categories) ? base.categories : []).map((category) => ({
            ...category,
            files: Array.isArray(category.files) ? [...category.files] : [],
            matches: Array.isArray(category.matches) ? category.matches.map((match) => ({ ...match })) : [],
        }));
        const byId = new Map(categories.map((category) => [category.id, category]));
        const extraMap = new Map();
        if (trustPlugin) {
            const mergedIds = new Set();
            for (const finding of Array.isArray(trustPlugin.findings) ? trustPlugin.findings : []) {
                if (!finding || typeof finding !== 'object') continue;
                const canonical = TRUST_TO_CATEGORY[finding.id] || finding.id;
                const existing = OVERLAP_CATEGORIES.has(canonical) ? byId.get(canonical) : null;
                if (existing) {
                    if (!existing.trust) existing.trust = { declared: true, severity: 'low', count: 0 };
                    existing.trust.declared = existing.trust.declared && finding.declared === true;
                    existing.trust.count += typeof finding.count === 'number' ? finding.count : trustFiles(finding).length;
                    if (finding.severity === 'high') existing.trust.severity = 'high';
                    else if (finding.severity === 'medium' && existing.trust.severity !== 'high') existing.trust.severity = 'medium';
                    mergedIds.add(canonical);
                    suppressedTrustFindings += 1;
                } else {
                    mergeTrustCategories(extraMap, finding);
                }
            }
            mergedCategories += mergedIds.size;
            for (const category of extraMap.values()) {
                categories.push(category);
                addedCategories += 1;
            }
        }
        merged.push({
            ...base,
            categories,
            trust: trustPlugin ? {
                provider: 'trust',
                risk: String(trustPlugin.risk || 'unknown'),
                reviewed: trustPlugin.reviewed === true,
                reviewStale: trustPlugin.reviewStale === true,
                contract: trustPlugin.contract && typeof trustPlugin.contract === 'object'
                    ? { ok: trustPlugin.contract.ok === true, issues: Array.isArray(trustPlugin.contract.issues) ? trustPlugin.contract.issues.slice(0, 12) : [] }
                    : null,
                declaredOnly: Array.isArray(trustPlugin.declaredOnly) ? trustPlugin.declaredOnly.slice(0, 12) : [],
                scan: trustPlugin.scan || null,
            } : null,
        });
    }
    let introducedPlugins = 0;
    for (const plugin of trustPlugins) {
        if (!plugin || typeof plugin.name !== 'string' || seen.has(plugin.name)) continue;
        const extraMap = new Map();
        for (const finding of Array.isArray(plugin.findings) ? plugin.findings : []) {
            if (!finding || typeof finding !== 'object') continue;
            mergeTrustCategories(extraMap, finding);
        }
        const categories = [...extraMap.values()];
        const contractIssues = plugin.contract && !plugin.contract.ok && Array.isArray(plugin.contract.issues) ? plugin.contract.issues : [];
        if (categories.length === 0 && contractIssues.length === 0 && plugin.reviewed === true && !plugin.reviewStale) continue;
        introducedPlugins += 1;
        addedCategories += categories.length;
        merged.push({
            name: plugin.name,
            version: plugin.version || '',
            dir: plugin.directory || '',
            categories,
            trust: {
                provider: 'trust',
                risk: String(plugin.risk || 'unknown'),
                reviewed: plugin.reviewed === true,
                reviewStale: plugin.reviewStale === true,
                contract: plugin.contract && typeof plugin.contract === 'object'
                    ? { ok: plugin.contract.ok === true, issues: Array.isArray(plugin.contract.issues) ? plugin.contract.issues.slice(0, 12) : [] }
                    : null,
                declaredOnly: Array.isArray(plugin.declaredOnly) ? plugin.declaredOnly.slice(0, 12) : [],
                scan: plugin.scan || null,
            },
        });
    }
    const summary = trustData.summary || {};
    return {
        available: true,
        findings: merged,
        summary,
        metrics: {
            total: Number(summary.total) || 0,
            high: Number(summary.high) || 0,
            medium: Number(summary.medium) || 0,
            undeclared: Number(summary.undeclared) || 0,
            pendingReview: Number(summary.pendingReview) || 0,
            reviewed: Number(summary.reviewed) || 0,
            reviewStale: Number(summary.reviewStale) || 0,
            contract: Number(summary.contract) || 0,
            auditEnabled: Boolean(trustData.audit && trustData.audit.enabled === true),
        },
        dedupe: { suppressedTrustFindings, mergedCategories, addedCategories, introducedPlugins },
    };
}
