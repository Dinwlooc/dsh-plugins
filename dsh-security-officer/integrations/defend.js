// dsh-defend service data collector with schema compatibility checks.
export function collectDefend(probe) {
    if (!probe || probe.kind !== 'service' || probe.available !== true) return { available: false };
    if (typeof probe.rulePackVersion !== 'string' || !Array.isArray(probe.scannerIds)) {
        return { available: false, incompatible: true, reason: 'defend service data fields changed' };
    }
    return {
        available: true,
        rulePackVersion: probe.rulePackVersion,
        scannerIds: probe.scannerIds,
    };
}
