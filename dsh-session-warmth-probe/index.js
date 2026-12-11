// dsh-session-warmth-probe — 契约探针，不产生任何用户可见能力。
//
// 目的（两条未知）：
//   1) `agent.followup()` 的实参与返回形状；它是否真的开新轮。
//   2) 计时器在会话归档后是否仍会执行。
// 判据：日志里出现 agent 的键面、followup 的返回或异常，以及随后是否出现新轮次。
// 纪律：只读宿主对象，不写会话事件；异常一律吞掉，不影响 agent 流程。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const name = 'session-warmth-probe';
export const inject = [];

const DEFAULTS = Object.freeze({
    enabled: true,
    probeDelayMs: 120000,
    maxFires: 1,
    homeDir: ''
});

function logDir(cfg) {
    const home = cfg.homeDir || process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
    return path.join(home, 'session-warmth-probe');
}

export function apply(ctx, config) {
    const cfg = { ...DEFAULTS, ...(config || {}) };
    const dir = logDir(cfg);
    let timer = null;
    let fires = 0;

    function log(line) {
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.appendFileSync(path.join(dir, 'probe.log'), `[${new Date().toISOString()}] ${line}\n`, 'utf8');
        } catch { /* 日志失败不影响会话 */ }
    }

    if (!cfg.enabled) { log('probe disabled by config'); return; }
    log('probe loaded');

    function arm(agent) {
        if (timer || typeof agent?.followup !== 'function') return;
        timer = setInterval(() => {
            if (fires >= cfg.maxFires) { clearInterval(timer); timer = null; return; }
            fires += 1;
            log(`firing #${fires}: followup arity=${agent.followup.length}`);
            try {
                const r = agent.followup({ id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'PROBE: reply exactly OK and do nothing else.' }], source: { kind: 'user' } });
                log(`followup returned: type=${typeof r} value=${String(r).slice(0, 200)}`);
                if (r && typeof r.then === 'function') {
                    r.then(v => log(`followup resolved: ${String(v).slice(0, 200)}`),
                           e => log(`followup rejected: ${e && e.message}`));
                }
            } catch (e) {
                log(`followup threw: ${e && e.message}`);
            }
        }, cfg.probeDelayMs);
        if (typeof timer.unref === 'function') timer.unref();
        log(`timer armed after ${cfg.probeDelayMs}ms`);
    }

    ctx.on('agent/request', (payload, next) => {
        try {
            const agent = payload?.agent;
            if (agent && !arm.logged) {
                arm.logged = true;
                log(`agent keys: ${Object.keys(agent).join(',')} | followup=${typeof agent.followup} | inject=${typeof agent.inject}`);
            }
            arm(agent);
        } catch (e) { log(`hook error: ${e && e.message}`); }
        return next();
    });

    if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => { if (timer) clearInterval(timer); timer = null; });
    }
}
