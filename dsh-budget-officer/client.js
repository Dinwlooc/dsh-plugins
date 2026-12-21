// Budget Officer browser half: conversation-view tab and global Harness panel.
window.__ModuleLoader__.load({
  id: '@dinwlooc/dsh-budget-officer',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const react = require('react');
    const h = react.createElement;
    const NS = '@dinwlooc/dsh-budget-officer';
    const CACHE_KEY = 'dinwlooc.budget-officer.overview.v2';

    const css = [
'.bo-panel{container-type:inline-size;flex:1 1 auto;align-self:stretch;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;max-width:none;height:100%;min-height:0;margin:0;overflow-y:auto;padding:18px 24px 32px;color:var(--dsw-alias-label-primary);background:radial-gradient(1100px 380px at 12% -8%, color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 12%, transparent), transparent 60%),linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 88%, transparent), var(--dsw-alias-bg-layer-1));}',
'.bo-panel-main{height:auto;flex:1 1 0;min-height:0;padding-top:calc(18px + var(--dsh-frame-top-clearance, 0px));}',
'.bo-panel > *{flex:0 0 auto;}',
'.bo-hero{position:relative;display:flex;align-items:center;justify-content:space-between;gap:18px;padding:18px 20px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 22%, var(--dsw-alias-border-default,#2b3245));border-radius:16px;background:radial-gradient(circle at 8% 0%, color-mix(in srgb, #8b5cf6 15%, transparent), transparent 44%),linear-gradient(120deg, color-mix(in srgb, #22d3ee 6%, transparent), transparent 58%),var(--dsw-alias-bg-layer-2,#151923);box-shadow:0 10px 30px color-mix(in srgb, #000 24%, transparent);overflow:hidden;}',
'.bo-hero::after{content:"";position:absolute;inset:-40% -10%;background:repeating-linear-gradient(115deg, transparent 0 18px, color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent) 18px 19px);pointer-events:none;opacity:.6;}',
'.bo-brand{display:flex;align-items:center;gap:14px;min-width:0;z-index:1;}',
'.bo-shield{width:46px;height:46px;filter:drop-shadow(0 0 12px color-mix(in srgb, #22d3ee 45%, transparent));flex:none;}',
'.bo-kicker{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:color-mix(in srgb, #22d3ee 78%, var(--dsw-alias-label-secondary));}',
'.bo-title{margin:2px 0 0;font-size:19px;font-weight:650;letter-spacing:.01em;}',
'.bo-sub{margin:3px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.45;}',
'.bo-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;z-index:1;}',
'.bo-btn{appearance:none;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 86%, transparent);color:var(--dsw-alias-label-primary);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:550;cursor:pointer;transition:transform .16s ease, border-color .16s ease, background .16s ease;}',
'.bo-btn:hover:not(:disabled){transform:translateY(-1px);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 55%, var(--dsw-alias-border-default));}',
'.bo-btn:disabled{opacity:.55;cursor:default;}',
'.bo-btn-primary{border-color:color-mix(in srgb, #22d3ee 52%, var(--dsw-alias-border-default));background:linear-gradient(135deg, color-mix(in srgb, #22d3ee 26%, var(--dsw-alias-bg-layer-3)), color-mix(in srgb, #8b5cf6 24%, var(--dsw-alias-bg-layer-3)));}',
'.bo-status{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;font-size:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 80%, transparent);color:var(--dsw-alias-label-secondary);}',
'.bo-status.ok{border-color:color-mix(in srgb, #22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb, #86efac 82%, var(--dsw-alias-label-primary));}',
'.bo-status.err{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));color:#fca5a5;}',
'.bo-refreshing{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-tertiary);}',
'.bo-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}',
'.bo-stat{position:relative;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 94%, transparent), var(--dsw-alias-bg-layer-1));overflow:hidden;}',
'.bo-stat::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:2px;background:var(--bo-accent, #4f7cff);}',
'.bo-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);}',
'.bo-stat-value{margin-top:2px;font-size:22px;font-weight:680;letter-spacing:-.02em;font-variant-numeric:tabular-nums;}',
'.bo-stat-hint{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;}',
      '.bo-main{display:grid;grid-template-columns:minmax(280px,1.05fr) minmax(280px,1fr);gap:12px;align-items:stretch;min-height:0;}',
      '.bo-main.bo-main-single{grid-template-columns:minmax(0,1fr);}',
'.bo-main > .bo-card{display:flex;flex-direction:column;min-height:0;max-height:480px;}',
      '.bo-main.bo-main-single > .bo-card{max-height:760px;}',
'.bo-card-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:2px;}',
'.bo-inventory-scroll{max-height:420px;overflow-y:auto;padding-right:2px;}',
'.bo-card{padding:14px 16px;border-radius:14px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);min-width:0;}',
'.bo-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px;}',
'.bo-card-title{font-size:13px;font-weight:620;letter-spacing:.01em;}',
'.bo-card-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
'.bo-pulse{display:flex;align-items:center;gap:18px;flex-wrap:wrap;}',
'.bo-gauge-wrap{position:relative;width:126px;height:126px;flex:none;}',
'.bo-gauge{width:126px;height:126px;display:block;}',
'.bo-gauge-track{stroke:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);}',
'.bo-gauge-arc{transition:stroke-dashoffset .6s cubic-bezier(.22,1,.36,1);}',
'.bo-gauges{display:flex;align-items:center;gap:12px;flex-wrap:wrap;}',
'.bo-gauge-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;}',
'.bo-gauge-num{font-size:26px;font-weight:700;letter-spacing:-.04em;font-variant-numeric:tabular-nums;}',
'.bo-gauge-cap{font-size:10px;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.12em;}',
'.bo-bars{flex:1;min-width:170px;display:flex;flex-direction:column;gap:7px;}',
'.bo-bar-row{display:grid;grid-template-columns:74px 1fr 22px;align-items:center;gap:8px;font-size:11px;}',
'.bo-bar-name{color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-bar-track{height:7px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 50%, transparent);overflow:hidden;}',
'.bo-bar-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);transition:width .45s ease;}',
'.bo-bar-net{background:linear-gradient(90deg,#38bdf8,#818cf8);}.bo-bar-shell{background:linear-gradient(90deg,#fb923c,#f472b6);}.bo-bar-fs{background:linear-gradient(90deg,#34d399,#22d3ee);}.bo-bar-env{background:linear-gradient(90deg,#facc15,#fb923c);}.bo-bar-eval{background:linear-gradient(90deg,#f472b6,#a855f7);}',
'.bo-bar-num{text-align:right;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);}',
'.bo-list{display:flex;flex-direction:column;gap:7px;}',
'.bo-int{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:9px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);font-size:12px;}',
'.bo-int-node{flex-wrap:wrap;}',
'.bo-int.has-chart{flex-wrap:wrap;}',
'.bo-dim-chart{flex:0 0 auto;width:100%;max-width:100%;min-width:0;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding-left:16px;margin-top:2px;}',
'.bo-dim-summary{flex:none;font-size:10px;font-weight:650;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));font-variant-numeric:tabular-nums;}',
'.bo-dim-items{flex:1 1 100%;width:100%;min-width:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;}',
'.bo-dim-item{display:flex;flex-direction:column;gap:2px;min-width:0;}',
'.bo-dim-name{font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-dim-track{height:4px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);overflow:hidden;}',
'.bo-dim-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);}',
'.bo-dim-fill.bad{background:linear-gradient(90deg,#f59e0b,#ef4444);}',
'.bo-dim-val{font-size:9px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
'.bo-int-desc{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);padding-left:16px;white-space:pre-line;}',
'.bo-decision-actions{flex-basis:100%;display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;}',
'.bo-link{color:color-mix(in srgb,#67e8f9 78%, var(--dsw-alias-label-primary));text-decoration:underline;margin-left:4px;}',
'.bo-card-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-card-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
'.bo-collapsible .bo-card-toggle .bo-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-collapsible.is-open .bo-card-toggle .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-collapsible > .bo-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-collapsible.is-open > .bo-group-body{grid-template-rows:1fr;opacity:1;}',
'.bo-collapsible > .bo-group-body > .bo-group-inner{min-height:0;overflow:hidden;padding-top:10px;}',
'.bo-card-toggle-stats{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:right;}',
'.bo-int-data{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary);padding-left:16px;white-space:pre-line;}',
'.bo-int-cap{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);color:var(--dsw-alias-label-tertiary);white-space:nowrap;}',
'.bo-release-list{display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;padding-right:2px;}',
'.bo-release{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 65%, transparent);border-radius:11px;padding:9px 11px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);}',
'.bo-release.has-risk{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));}',
'.bo-release-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;}',
'.bo-release-tag{font-weight:650;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
'.bo-release-date{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-release-latest{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));}',
'.bo-release-risk{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-release-bullets{margin:6px 0 0;padding-left:16px;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
'.bo-release-bullets li.risk{color:#fca5a5;}',
'.bo-release-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:9px;}',
'.bo-btn-mini{padding:2px 8px;font-size:10px;border-radius:999px;}',
'.bo-dot{width:8px;height:8px;border-radius:50%;flex:none;background:#64748b;box-shadow:0 0 0 3px color-mix(in srgb, #64748b 18%, transparent);}',
'.bo-dot.ok{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb, #22c55e 20%, transparent);}.bo-dot.warn{background:#f59e0b;box-shadow:0 0 0 3px color-mix(in srgb, #f59e0b 20%, transparent);}',
'.bo-int-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;}',
'.bo-int-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;}',
'.bo-int-state{font-size:10px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 75%, transparent);color:var(--dsw-alias-label-secondary);}',
'.bo-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:8px 0;}',
'.bo-finding{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 75%, transparent);border-radius:999px;padding:8px 12px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);transition:border-radius .2s ease, background .2s ease;}',
'.bo-finding.is-open{border-radius:14px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);}',
'.bo-finding + .bo-finding{margin-top:8px;}',
'.bo-finding-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-finding-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
'.bo-finding-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}',
'.bo-finding-name{font-size:12px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
'.bo-finding-ver{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;}',
'.bo-finding-toggle .bo-chips{margin-top:0;flex:1 1 auto;}',
'.bo-finding-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-finding.is-open .bo-finding-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-finding-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-finding.is-open .bo-finding-body{grid-template-rows:1fr;opacity:1;}',
'.bo-finding-inner{min-height:0;overflow:hidden;}',
'.bo-chip{font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid color-mix(in srgb, #f59e0b 32%, var(--dsw-alias-border-default));background:color-mix(in srgb, #f59e0b 10%, transparent);color:color-mix(in srgb, #fde68a 60%, var(--dsw-alias-label-primary));}',
'.bo-chip.high{border-color:color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-files{margin-top:6px;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;}',
'.bo-errors{margin:6px 0 0;padding-left:16px;font-size:11px;color:#fca5a5;}',
'.bo-side{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;max-height:480px;overflow-y:auto;padding-right:2px;}',
'.bo-inv-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:7px;}',
'.bo-groups{display:flex;flex-direction:column;gap:8px;}',
'.bo-group{border:0;border-radius:0;background:transparent;overflow:visible;}',
'.bo-group-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:9px 14px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 40%, transparent);border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 58%, transparent);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer;text-align:left;transition:background .2s ease, border-color .2s ease, box-shadow .2s ease;}',
'.bo-group-toggle:hover{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 64%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 30%, var(--dsw-alias-border-default,#30384b));}',
'.bo-group.is-open .bo-group-toggle{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 46%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 24%, var(--dsw-alias-border-default,#30384b));}',
'.bo-group-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:2px;}',
'.bo-group-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease, background .2s ease;}',
'.bo-group.is-open .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-group-title{flex:1;min-width:0;font-size:13px;font-weight:620;letter-spacing:.01em;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-group-count{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 44%, transparent);padding:2px 8px;border-radius:999px;}',
'.bo-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-group.is-open .bo-group-body{grid-template-rows:1fr;opacity:1;}',
'.bo-group-inner{min-height:0;overflow:hidden;}',
'.bo-group-pad{padding:8px 4px 2px;}',
'.bo-inv-row{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:10px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 62%, transparent);background:linear-gradient(150deg, color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent), color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent));min-width:0;}',
'.bo-inv-main{flex:1;min-width:0;}',
'.bo-inv-name{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-inv-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-inv-item{flex-direction:column;align-items:stretch;flex-wrap:nowrap;gap:5px;min-width:0;max-width:100%;box-sizing:border-box;}',
'.bo-inv-head{display:flex;align-items:center;gap:8px;min-width:0;}',
'.bo-inv-details{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding-left:16px;min-width:0;}',
'.bo-inv-badges{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-start;}',
'.bo-badge{font-size:9px;line-height:1.4;padding:1px 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-default,#30384b);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);white-space:nowrap;}',
'.bo-badge-on{border-color:color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 70%, var(--dsw-alias-label-primary));}',
'.bo-badge-upd{border-color:color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 68%, var(--dsw-alias-label-primary));}',
'.bo-badge-find{border-color:color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 68%, var(--dsw-alias-label-primary));}',
'.bo-int-state.on{border:1px solid color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.upd{border:1px solid color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.find{border:1px solid color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.err{border:1px solid color-mix(in srgb,#ef4444 45%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-int-state.privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 26%, transparent);color:#fecaca;font-weight:700;}',
'.bo-int.bo-privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 14%, var(--dsw-alias-bg-layer-3,#1d2330));box-shadow:0 0 0 1px color-mix(in srgb,#ef4444 38%, transparent),0 0 14px color-mix(in srgb,#ef4444 20%, transparent);}',
'.bo-int.bo-privacy .bo-int-name{color:#fca5a5;font-weight:700;}',
'.bo-int.bo-privacy .bo-dot.err{background:#ff3b3b;box-shadow:0 0 0 4px color-mix(in srgb,#ff3b3b 28%, transparent),0 0 8px color-mix(in srgb,#ff3b3b 55%, transparent);}',
'.bo-privacy-matches{flex-basis:100%;display:flex;flex-direction:column;gap:4px;padding-left:16px;}',
'.bo-privacy-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;color:#fecaca;}',
'.bo-inv-item.bo-has-privacy{border-color:#ef4444;background:color-mix(in srgb,#ef4444 10%, var(--dsw-alias-bg-layer-3,#1d2330));}',
'.bo-int-capsule{flex-direction:column;align-items:stretch;gap:0;padding:0;overflow:hidden;}',
'.bo-int-capsule-head{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-int-capsule-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:-2px;border-radius:8px;}',
'.bo-int-capsule-head .bo-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-int-capsule.is-open .bo-int-capsule-head .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-int-capsule-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-int-capsule.is-open .bo-int-capsule-body{grid-template-rows:1fr;opacity:1;}',
'.bo-int-capsule-inner{min-height:0;overflow:hidden;padding:0 9px 8px 35px;display:flex;flex-direction:column;gap:4px;}',
'.bo-int-capsule-inner .bo-int-desc,.bo-int-capsule-inner .bo-int-data{padding-left:0;}',
'.bo-match-head{margin-top:8px;font-size:10px;color:var(--dsw-alias-label-secondary);}',
'.bo-matches{margin-top:5px;display:flex;flex-direction:column;gap:4px;}',
'.bo-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;padding:4px 7px;border-radius:7px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);}',
'.bo-match-loc{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-secondary);word-break:break-all;}',
'.bo-match-code{flex:1 1 100%;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:pre-wrap;word-break:break-word;}',
'.bo-dot.err{background:#ef4444;box-shadow:0 0 0 3px color-mix(in srgb, #ef4444 20%, transparent);}',
'.bo-legend{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 2px 9px;font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-legend-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;}',
'.bo-legend .bo-dot{width:7px;height:7px;box-shadow:none;}',
'.bo-group-toggle .bo-group-count{max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
'.bo-footer{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:10px;color:var(--dsw-alias-label-tertiary);padding:2px 2px 0;}',
'.bo-ack{font-size:10px;line-height:1.6;color:var(--dsw-alias-label-tertiary);padding:8px 2px 0;border-top:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 45%, transparent);}',
'.bo-spin{display:inline-block;width:11px;height:11px;border-radius:50%;border:2px solid color-mix(in srgb, currentColor 25%, transparent);border-top-color:currentColor;animation:bo-spin .8s linear infinite;}',
'@keyframes bo-spin{to{transform:rotate(360deg)}}',
'@keyframes bo-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
'@container (max-width:760px){.bo-grid{grid-template-columns:repeat(2,minmax(0,1fr));}.bo-main{grid-template-columns:1fr;}}',
'@media (max-width:640px){.bo-hero{align-items:flex-start;flex-direction:column;}.bo-grid{grid-template-columns:1fr;}.bo-actions{justify-content:flex-start;}}',
      '.bo-form{display:grid;grid-template-columns:minmax(90px,1fr) 120px 170px;gap:8px;align-items:end;}',
      '.bo-field{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.bo-input{width:100%;box-sizing:border-box;border-radius:8px;border:1px solid var(--dsw-alias-border-default,#30384b);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:6px 8px;font-size:12px;}',
      '.bo-actions-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center;}',
      '.bo-bar{height:6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);overflow:hidden;flex:1;min-width:60px;}',
      '.bo-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#22d3ee,#4f7cff);}',
      '.bo-bar-fill.warn{background:linear-gradient(90deg,#f59e0b,#f97316);}',
      '.bo-bar-fill.bad{background:linear-gradient(90deg,#ef4444,#f43f5e);}',
      '.bo-model-row{display:grid;grid-template-columns:minmax(0,1fr) 92px 110px;gap:8px;align-items:center;font-size:11px;padding:4px 0;}',
      '.bo-spark{display:flex;align-items:flex-end;gap:3px;height:72px;padding-top:6px;}',
      '.bo-spark-bar{flex:1;min-width:4px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,color-mix(in srgb,#22d3ee 80%, transparent),color-mix(in srgb,#4f7cff 50%, transparent));}',
      '.bo-chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 4px;}',
      '.bo-chart{border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#2b3245) 70%,transparent);border-radius:10px;padding:8px 10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#151923) 60%,transparent);}',
      '.bo-chart-head{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa4b8);margin-bottom:4px;}',
      '.bo-chart-axis{display:flex;justify-content:space-between;font-size:10px;color:var(--dsw-alias-label-tertiary,#6b7488);margin-top:2px;}',
      '.bo-chart-bars{display:flex;align-items:flex-end;gap:2px;height:64px;}',
      '.bo-chart-bar{flex:1;min-width:2px;border-radius:2px 2px 0 0;opacity:.88;}',
      '.bo-chart-bar.usage{background:linear-gradient(180deg,#22d3ee,#4f7cff);}',
      '.bo-chart-bar.cost{background:linear-gradient(180deg,#f59e0b,#ef4444);}',
      '.bo-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 45%, transparent);font-size:12px;}',
      '.bo-row:last-child{border-bottom:0;}',
      '.bo-name{font-weight:560;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.bo-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
      '.bo-rec-row{display:flex;flex-direction:column;gap:4px;}',
      '.bo-rec-head{display:flex;align-items:center;gap:7px;width:100%;}',
      '.bo-rec-toggle{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:0;padding:0;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none;transition:transform .2s ease;}',
      '.bo-rec-toggle.is-open{transform:rotate(90deg);}',
      '.bo-rec-children{display:flex;flex-direction:column;gap:6px;margin:4px 0 2px 18px;padding-left:10px;border-left:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);}',
      '.bo-rec-ring{flex:none;width:22px;height:22px;border-radius:50%;background:conic-gradient(#22d3ee 0 100%);box-shadow:inset 0 0 0 3px color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);}',
      '.bo-rec-ring-wrap{position:relative;flex:none;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;}',
      '.bo-rec-ring-hole{position:absolute;inset:5px;border-radius:50%;background:var(--dsw-alias-bg-layer-2,#151923);}',
      '.bo-rec-badge{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));white-space:nowrap;}',
      '.bo-rec-bar{position:relative;}',
      '.bo-rec-tick{position:absolute;top:-2px;bottom:-2px;width:2px;border-radius:1px;background:color-mix(in srgb,#f59e0b 82%,transparent);opacity:.9;}',
      '.bo-rec-tick.reached{background:#ef4444;}',
      '.bo-rec-thresholds{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:3px;}',
      '.bo-rec-details{display:flex;flex-direction:column;gap:4px;padding:2px 0 4px 25px;}',
      '.bo-rec-detail{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
      '.bo-rec-threshold{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 75%,transparent);white-space:nowrap;font-variant-numeric:tabular-nums;}',
      '.bo-rec-threshold.reached{border-color:color-mix(in srgb,#ef4444 55%,var(--dsw-alias-border-default));color:#fca5a5;}',
      '.bo-rec-remain{font-weight:650;color:color-mix(in srgb,#67e8f9 78%,var(--dsw-alias-label-primary));font-variant-numeric:tabular-nums;}',
      '.bo-rec-remain.over{color:#fca5a5;}',
      '@container (max-width:760px){.bo-form{grid-template-columns:minmax(0,1fr);}}',
    ].join('\n');

    function ensureCss() {
      if (typeof document === 'undefined') return;
      let tag = typeof document.querySelector === 'function' ? document.querySelector('style[data-plugin-css="' + NS + '/panel"]') : null;
      if (!tag) {
        tag = document.createElement('style');
        if (tag && tag.dataset) tag.dataset.pluginCss = NS + '/panel';
        else if (tag && typeof tag.setAttribute === 'function') tag.setAttribute('data-plugin-css', NS + '/panel');
        if (document.head && typeof document.head.appendChild === 'function') document.head.appendChild(tag);
      }
      if (tag) tag.textContent = String(css);
    }

    const zh = {
      'view.label': '预算官',
      'panel.kicker': 'BUDGET OFFICER · 额度与预算态势',
      'panel.title': '预算官',
      'panel.sub': '聚合套餐额度、余额、预算控制记录与上下文计费口径，给出方案建议。',
      'action.refresh': '刷新',
      'status.loading': '正在读取联动数据…',
      'status.error': '加载失败：{message}',
      'status.refreshing': '刷新中',
      'stat.budgetSessions': '预算会话',
      'stat.budgetUsed': '预算使用率',
      'stat.todayCost': '今日估算费用',
      'stat.adapters': '联动数据源',
      'hint.budgetSessions': 'budget-watch 台账',
      'hint.budgetUsed': '折算未命中缓存等价 token',
      'hint.todayCost': 'dsh-usage 台账',
      'hint.adapters': '已安装 / 候选',
      'pulse.title': '预算脉冲',
      'pulse.sub': '预算使用率与数据源覆盖',
      'pulse.used': '预算使用率',
      'pulse.coverage': '数据源覆盖',
      'pulse.records': '预算记录',
      'pulse.weighted': '已用加权 token',
      'pulse.granted': '总授权 token',
      'scheme.title': '控制方案与统一输入',
      'scheme.sub': '统一输入预算，换算到目标插件原生口径；切换前只作预览。',
      'scheme.amount': '预算数值',
      'scheme.unit': '统一输入单位',
      'scheme.target': '目标控制方案',
      'scheme.preview': '预览换算',
      'scheme.apply': '设为当前方案',
      'scheme.current': '当前：{name}（{mode}）',
      'scheme.native': '目标原生值',
      'scheme.display': '统一显示值',
      'scheme.assumption': '换算假设',
      'scheme.conservative': '保守换算',
      'usage.title': '用量与费用',
      'usage.sub': 'dsh-cost-meter 本地账本',
      'usage.total': '累计费用',
      'usage.today': '今日费用',
      'usage.tokens': '总 Tokens',
      'usage.top': '模型用量与费用',
      'usage.crossCheck': '交叉核验：通过 {verified} · 补充估算 {supplemented} · 偏离 {divergent} · 仅账本 {ledgerOnly} · 核验不足 {insufficient}',
      'usage.cost.ledger': '台账',
      'usage.cost.supplemented': 'models.dev 估算',
      'usage.cost.insufficient': '交叉核验不足',
      'usage.cost.divergent': '口径偏离',
      'usage.cost.verified': '核验通过',
      'usage.cacheHit': '缓存命中',
      'usage.peakBlended': '峰谷混合口径',
      'usage.peakNote': '账本费用来自 cost-meter，已按调用时刻计入峰谷档位（峰谷混合口径）；交叉核验的 models.dev 估算为单档基准，峰谷差会造成偏差。',
      'chart.usageTitle': '按日用量趋势',
      'chart.costTitle': '按日计费趋势',
      'chart.days': '{n} 天',
      'chart.tokens': 'Tokens',
      'chart.cost': '费用（CNY）',
      'usage.matched': '真身',
      'usage.antigravity': 'Antigravity 用量补充',
      'usage.antigravitySub': '来自会话事件折叠，与 dsh-usage 台账交叉核验',
      'usage.priceSource': '定价目录：models.dev（{n} 条）',
      'cli.title': 'CLI 登录清单',
      'cli.sub': '哪些 CLI 未安装或未登录；操作入口会打开宿主持久化终端，可把控制权交还给助手',
      'cli.open': '打开终端',
      'cli.opened': '已打开宿主持久化终端',
      'cli.empty': '未检测到需要处理的 CLI',
      'cli.state.ready': '已就绪',
      'cli.state.disabled': '额度查询未启用',
      'cli.state.cli-missing': 'CLI 未安装',
      'cli.state.login-required': '未登录',
      'cli.state.unconfigured': '未配置/未登录',
      'cli.state.error': '异常',
      'cli.state.unknown': '未知',
      'quota.external': 'Antigravity / Gemini 额度联动',
      'quota.antigravity': 'Antigravity 5h / 7d',
      'quota.gemini': 'Gemini 号池 / 额度',
      'quota.geminiActual': 'Gemini 实际模型降级守卫',
      'quota.antigravityNative': '反重力额度（dsh-antigravity-native）',
      'quota.noExternal': '暂无同源路由数据或对应插件未安装。',
      'quota.title': '额度与余额',
      'quota.sub': '来自已安装额度插件的只读记录',
      'quota.balances': '余额',
      'quota.plans': '套餐窗口',
      'records.title': '会话预算控制现状',
      'records.sub': 'budget-watch：每会话覆盖式发放 · 剩余预算与行为阈值',
      'records.remaining': '剩余 {remaining} / 发放 {granted} · 已用 {pct}%',
      'records.remainingOver': '已超 {over} / 发放 {granted} · 已用 {pct}%',
      'records.noGrant': '未登记预算 · 已用 {used}',
      'records.thresholdAt': '分界 {pct}% @ {at}',
      'records.reached': '已触发',
      'records.caliber': '口径：发放额为覆盖式重计，剩余=发放额-已用；已用=折算计费+套餐差额。',
      'records.empty': '暂无预算控制记录。',
      'records.stats': '{shown} / {total} 条',
      'records.children': '{n} 个子会话',
      'records.passThrough': '透传',
      'records.subagentShare': '子会话 {pct}%',
      'records.expand': '展开详情',
      'records.collapse': '收起详情',
      'records.detail': '已用 {used} · 剩余 {remaining} / 发放 {granted}',
      'records.detailOver': '已用 {used} · 超支 {over} / 发放 {granted}',
      'matrix.title': '联动矩阵',
      'matrix.sub': '已支持的联动源与安装状态；未安装项默认建议选装',
      'matrix.installed': '已安装',
      'matrix.disabled': '已安装未启用',
      'matrix.missing': '未安装',
      'matrix.optional': '未安装 · 建议选装',
      'matrix.caps': '能力',
      'matrix.surface': '接口',
      'matrix.tested': '测试版本',
      'suggest.title': '建议安装项',
      'suggest.sub': '不在联动矩阵内、由方案建议独立安装的控制类插件；不自动安装',
      'suggest.install': '安装源',
      'suggest.badge': '建议独立安装',
      'anomaly.title': '异常摘要',
      'footer.mode': '只读聚合 + 方案指导；预算官不直接抓取套餐接口。',
      'footer.updated': '数据时间：{time}',
      'compat.ok': '兼容', 'compat.bad': '接口不匹配',
    };
    const en = {
      'view.label': 'Budget Officer',
      'panel.kicker': 'BUDGET OFFICER · QUOTA & BUDGET PULSE',
      'panel.title': 'Budget Officer',
      'panel.sub': 'Aggregates quota, balances, budget control records and context billing calibers, with scheme guidance.',
      'action.refresh': 'Refresh',
      'status.loading': 'Loading linked data…',
      'status.error': 'Load failed: {message}',
      'status.refreshing': 'Refreshing',
      'stat.budgetSessions': 'Budget sessions',
      'stat.budgetUsed': 'Budget used',
      'stat.todayCost': 'Today estimate',
      'stat.adapters': 'Linked sources',
      'hint.budgetSessions': 'budget-watch ledgers',
      'hint.budgetUsed': 'miss-equivalent weighted tokens',
      'hint.todayCost': 'dsh-usage ledger',
      'hint.adapters': 'installed / candidates',
      'pulse.title': 'Budget pulse',
      'pulse.sub': 'Budget usage and source coverage',
      'pulse.used': 'Budget used',
      'pulse.coverage': 'Source coverage',
      'pulse.records': 'Budget records',
      'pulse.weighted': 'Weighted used',
      'pulse.granted': 'Total granted',
      'scheme.title': 'Control scheme & unified input',
      'scheme.sub': 'Enter a unified budget and preview conversion into the target native unit.',
      'scheme.amount': 'Budget amount',
      'scheme.unit': 'Unified unit',
      'scheme.target': 'Target scheme',
      'scheme.preview': 'Preview conversion',
      'scheme.apply': 'Set active scheme',
      'scheme.current': 'Active: {name} ({mode})',
      'scheme.native': 'Native target value',
      'scheme.display': 'Unified display value',
      'scheme.assumption': 'Assumptions',
      'scheme.conservative': 'Conservative conversion',
      'usage.title': 'Usage & cost',
      'usage.sub': '@linxin666/dsh-usage local ledger',
      'usage.total': 'Total cost',
      'usage.today': 'Today cost',
      'usage.tokens': 'Total tokens',
      'usage.top': 'Model usage & cost',
      'usage.crossCheck': 'Cross-check: verified {verified} · supplemented {supplemented} · divergent {divergent} · ledger-only {ledgerOnly} · insufficient {insufficient}',
      'usage.cost.ledger': 'ledger',
      'usage.cost.supplemented': 'models.dev estimate',
      'usage.cost.insufficient': 'insufficient cross-check',
      'usage.cost.divergent': 'divergent',
      'usage.cost.verified': 'verified',
      'usage.cacheHit': 'cache hit',
      'usage.peakBlended': 'peak/off-peak blended',
      'usage.peakNote': 'Ledger cost comes from cost-meter and is tiered at call time (peak/off-peak blended); models.dev cross-check estimates use a single flat price, so peak differences can create deviation.',
      'chart.usageTitle': 'Daily usage trend',
      'chart.costTitle': 'Daily billing trend',
      'chart.days': '{n} days',
      'chart.tokens': 'Tokens',
      'chart.cost': 'Cost (CNY)',
      'usage.matched': 'identity',
      'usage.antigravity': 'Antigravity usage supplement',
      'usage.antigravitySub': 'folded from session events, cross-checked against dsh-usage ledger',
      'usage.priceSource': 'price catalog: models.dev ({n} entries)',
      'cli.title': 'CLI login checklist',
      'cli.sub': 'Which CLIs are missing or not logged in; the action opens a host persistent terminal you can hand back to the assistant',
      'cli.open': 'Open terminal',
      'cli.opened': 'Host persistent terminal opened',
      'cli.empty': 'No CLI needs attention',
      'cli.state.ready': 'ready',
      'cli.state.disabled': 'quota query disabled',
      'cli.state.cli-missing': 'CLI missing',
      'cli.state.login-required': 'not logged in',
      'cli.state.unconfigured': 'not configured / logged in',
      'cli.state.error': 'error',
      'cli.state.unknown': 'unknown',
      'quota.external': 'Antigravity / Gemini quota linkage',
      'quota.antigravity': 'Antigravity 5h / 7d',
      'quota.gemini': 'Gemini account pool / quota',
      'quota.geminiActual': 'Gemini actual-model downgrade guard',
      'quota.antigravityNative': 'Antigravity quota (dsh-antigravity-native)',
      'quota.noExternal': 'No same-origin route data or plugin not installed.',
      'quota.title': 'Quotas & balances',
      'quota.sub': 'Read-only records from installed quota plugins',
      'quota.balances': 'Balances',
      'quota.plans': 'Plan windows',
      'records.title': 'Session budget control status',
      'records.sub': 'budget-watch: per-session overwrite grants · remaining budget and behavior thresholds',
      'records.remaining': 'remaining {remaining} / grant {granted} · used {pct}%',
      'records.remainingOver': 'over by {over} / grant {granted} · used {pct}%',
      'records.noGrant': 'no grant registered · used {used}',
      'records.thresholdAt': 'threshold {pct}% @ {at}',
      'records.reached': 'reached',
      'records.caliber': 'Caliber: each grant re-baselines; remaining = grant - used; used = weighted delta + quota delta.',
      'records.empty': 'No budget control records.',
      'records.stats': '{shown} / {total} records',
      'records.children': '{n} sub-session(s)',
      'records.passThrough': 'pass-through',
      'records.subagentShare': 'sub-sessions {pct}%',
      'records.expand': 'Expand details',
      'records.collapse': 'Collapse details',
      'records.detail': 'used {used} · remaining {remaining} / grant {granted}',
      'records.detailOver': 'used {used} · over by {over} / grant {granted}',
      'matrix.title': 'Integration matrix',
      'matrix.sub': 'Supported linkage sources; uninstalled entries are suggested optional installs',
      'matrix.installed': 'installed',
      'matrix.disabled': 'installed, disabled',
      'matrix.missing': 'not installed',
      'matrix.optional': 'not installed · suggested optional install',
      'matrix.caps': 'capabilities',
      'matrix.surface': 'surfaces',
      'matrix.tested': 'tested',
      'suggest.title': 'Suggested installs',
      'suggest.sub': 'Standalone control plugins outside the linkage matrix, recommended by the scheme; never auto-installed',
      'suggest.install': 'install spec',
      'suggest.badge': 'standalone install',
      'anomaly.title': 'Anomalies',
      'footer.mode': 'Read-only aggregation + scheme guidance; no direct plan-endpoint fetching.',
      'footer.updated': 'Data time: {time}',
      'compat.ok': 'compatible', 'compat.bad': 'interface mismatch',
    };

    function fmt(template, values) {
      return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (values && Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
    }
    function readCached() {
      try { if (typeof localStorage === 'undefined') return null; const raw = localStorage.getItem(CACHE_KEY); if (!raw) return null; const parsed = JSON.parse(raw); return parsed && parsed.schema === 'dsh-budget-officer/overview@1' ? parsed : null; } catch { return null; }
    }
    function writeCached(value) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* ignore */ }
    }
    function money(value, currency) {
      const num = Number(value);
      if (!Number.isFinite(num)) return '—';
      const cur = currency || 'CNY';
      const symbol = cur === 'USD' ? '$' : cur === 'CNY' ? '¥' : '';
      return symbol + num.toFixed(num >= 100 ? 0 : 2) + (symbol ? '' : ' ' + cur);
    }
    function tokens(value) {
      const num = Number(value);
      if (!Number.isFinite(num)) return '—';
      if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
      if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
      if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
      return String(Math.round(num));
    }
    function preview(value, max = 220) {
      if (value === null || value === undefined) return '';
      try {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        return text.length > max ? text.slice(0, max - 1) + '…' : text;
      } catch { return String(value).slice(0, max); }
    }
    function WalletIcon() {
      return h('svg', { className: 'bo-shield', viewBox: '0 0 64 64', 'aria-hidden': 'true' },
        h('defs', null, h('linearGradient', { id: 'boWalletGrad', x1: '0', y1: '0', x2: '1', y2: '1' },
          h('stop', { offset: '0%', stopColor: '#22d3ee' }), h('stop', { offset: '100%', stopColor: '#8b5cf6' }))),
        h('rect', { x: 9, y: 17, width: 46, height: 32, rx: 8, fill: 'url(#boWalletGrad)', stroke: 'color-mix(in srgb, #ffffff 34%, transparent)', strokeWidth: '1.5' }),
        h('path', { d: 'M13 23c0-4 3-7 7-7h24c4 0 7 3 7 7v4H13z', fill: 'color-mix(in srgb, #22d3ee 55%, #4f7cff)' }),
        h('circle', { cx: 44, cy: 35, r: 5, fill: 'var(--dsw-alias-bg-layer-1,#151923)' }),
        h('path', { d: 'M18 35h13M18 41h8', stroke: 'rgba(255,255,255,.8)', strokeWidth: 2.5, strokeLinecap: 'round' })
      );
    }
    function SidebarIcon({ size }) {
      const edge = typeof size === 'number' ? size : 18;
      return h('svg', { width: edge, height: edge, viewBox: '0 0 64 64', 'aria-hidden': 'true', style: { display: 'block' } },
        h('rect', { x: 8, y: 16, width: 48, height: 34, rx: 9, fill: 'currentColor' }),
        h('circle', { cx: 44, cy: 33, r: 5, fill: 'var(--dsw-alias-bg-layer-1,#151923)' }),
        h('path', { d: 'M18 33h12', stroke: 'var(--dsw-alias-bg-layer-1,#151923)', strokeWidth: 5, strokeLinecap: 'round' })
      );
    }
    function Gauge({ score, label, tone = 'low' }) {
      const radius = 46;
      const circumference = 2 * Math.PI * radius;
      const safe = Math.max(0, Math.min(100, Number(score) || 0));
      const offset = circumference * (1 - safe / 100);
      const gradientId = 'boGaugeGrad-' + tone;
      const colors = tone === 'high' ? ['#f59e0b', '#ef4444'] : ['#22c55e', '#22d3ee'];
      return h('div', { className: 'bo-gauge-wrap' },
        h('svg', { className: 'bo-gauge', viewBox: '0 0 126 126', role: 'img', 'aria-label': label },
          h('defs', null, h('linearGradient', { id: gradientId, x1: '0', y1: '0', x2: '1', y2: '1' },
            h('stop', { offset: '0%', stopColor: colors[0] }), h('stop', { offset: '100%', stopColor: colors[1] }))),
          h('circle', { className: 'bo-gauge-track', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9' }),
          h('circle', { className: 'bo-gauge-arc', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9', strokeLinecap: 'round', strokeDasharray: String(circumference), strokeDashoffset: String(offset), transform: 'rotate(-90 63 63)', style: { stroke: 'url(#' + gradientId + ')' } })
        ),
        h('div', { className: 'bo-gauge-center' },
          h('b', { className: 'bo-gauge-num' }, String(Math.round(Number(score) || 0))),
          h('span', { className: 'bo-gauge-cap' }, label)
        )
      );
    }
    function CollapsibleGroup({ title, count, defaultOpen = false, children }) {
      const [open, setOpen] = react.useState(defaultOpen);
      return h('div', { className: 'bo-group' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-group-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'bo-group-title' }, title),
          h('span', { className: 'bo-group-count' }, count)
        ),
        h('div', { className: 'bo-group-body', 'aria-hidden': !open },
          h('div', { className: 'bo-group-inner' }, h('div', { className: 'bo-group-pad' }, h('div', { className: 'bo-list bo-inv-list' }, children)))
        )
      );
    }
    function IntegrationCapsule({ item, t }) {
      const [open, setOpen] = react.useState(!(item.installed === true));
      const status = item.installed ? (item.enabled ? 'ok' : 'warn') : 'off';
      const stateText = item.installed ? (item.enabled ? t('matrix.installed') : t('matrix.disabled')) : (item.standalone ? t('suggest.badge') : t('matrix.optional'));
      const caps = Array.isArray(item.capabilities) ? item.capabilities : [];
      const surfaces = Array.isArray(item.surface) ? item.surface : [];
      return h('div', { className: 'bo-int bo-int-node bo-int-capsule' + (open ? ' is-open' : ''), title: item.install || item.name },
        h('button', { type: 'button', className: 'bo-int-capsule-head', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'bo-dot ' + status }),
          h('span', { className: 'bo-int-name' }, item.name),
          h('span', { className: 'bo-int-meta' }, item.version || '—'),
          h('span', { className: 'bo-int-cap' }, item.role || 'data'),
          h('span', { className: 'bo-int-state ' + (item.installed ? (item.enabled ? 'on' : 'find') : '') }, stateText)
        ),
        h('div', { className: 'bo-int-capsule-body', 'aria-hidden': !open },
          h('div', { className: 'bo-int-capsule-inner' },
            h('div', { className: 'bo-int-desc' }, item.summary || ''),
            h('div', { className: 'bo-chips' }, caps.map((c, i) => h('span', { className: 'bo-int-cap', key: i }, c))),
            surfaces.length ? h('div', { className: 'bo-int-data' }, t('matrix.surface') + ': ' + surfaces.join(' · ')) : null,
            item.testedVersion ? h('div', { className: 'bo-int-data' }, t('matrix.tested') + ': ' + item.testedVersion) : null,
            item.install ? h('div', { className: 'bo-int-data' }, t('suggest.install') + ': ' + item.install) : null
          )
        )
      );
    }

    function budgetRingGradient(record) {
      const total = Number(record.usedWeighted) || 0;
      if (!(total > 0)) return 'conic-gradient(#64748b 0 100%)';
      const colors = ['#818cf8', '#f59e0b', '#34d399', '#f472b6', '#facc15', '#a855f7'];
      const parts = [];
      let cursor = 0;
      const own = Math.max(0, Number(record.ownUsedWeighted) || 0);
      const ownEnd = Math.min(100, (own / total) * 100);
      if (ownEnd > 0) { parts.push('#22d3ee ' + cursor.toFixed(2) + '% ' + ownEnd.toFixed(2) + '%'); cursor = ownEnd; }
      const children = Array.isArray(record.children) ? record.children : [];
      children.forEach((child, index) => {
        const share = Math.max(0, (Number(child.usedWeighted) || 0) / total) * 100;
        if (share <= 0) return;
        const end = Math.min(100, cursor + share);
        parts.push(colors[index % colors.length] + ' ' + cursor.toFixed(2) + '% ' + end.toFixed(2) + '%');
        cursor = end;
      });
      if (cursor < 100) parts.push('#64748b ' + cursor.toFixed(2) + '% 100%');
      return 'conic-gradient(' + parts.join(',') + ')';
    }

    function BudgetRecordRow({ record: r, t, depth = 0, passThrough = false }) {
      const [open, setOpen] = react.useState(false);
      const children = Array.isArray(r.children) ? r.children : [];
      const hasChildren = children.length > 0;
      const pctValue = r.pct === null || r.pct === undefined ? 0 : Number(r.pct);
      const pct = Math.min(100, pctValue);
      const tone = r.overBudget || pctValue >= 100 ? 'bad' : (r.overThreshold || pctValue >= 60 ? 'warn' : '');
      const granted = Number(r.granted) || 0;
      const used = Number(r.usedWeighted) || 0;
      const remaining = Number(r.remaining) || 0;
      const overage = Number(r.overage) || 0;
      const thresholdPoints = Array.isArray(r.thresholds) ? r.thresholds : [];
      const sharePct = used > 0 ? Math.round(((Number(r.subagentUsedWeighted) || 0) / used) * 100) : 0;
      const metaText = granted > 0
        ? (overage > 0 ? fmt(t('records.remainingOver'), { over: tokens(overage), granted: tokens(granted), pct: pctValue.toFixed(0) }) : fmt(t('records.remaining'), { remaining: tokens(remaining), granted: tokens(granted), pct: pctValue.toFixed(0) }))
        : fmt(t('records.noGrant'), { used: tokens(used) });
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '12', height: '12' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      const detailText = granted > 0
        ? (overage > 0 ? fmt(t('records.detailOver'), { used: tokens(used), over: tokens(overage), granted: tokens(granted) }) : fmt(t('records.detail'), { used: tokens(used), remaining: tokens(remaining), granted: tokens(granted) }))
        : fmt(t('records.noGrant'), { used: tokens(used) });
      return h('div', { className: 'bo-rec-row' },
        h('div', { className: 'bo-rec-head' },
          h('button', { type: 'button', className: 'bo-rec-toggle' + (open ? ' is-open' : ''), 'aria-expanded': open, 'aria-label': t(open ? 'records.collapse' : 'records.expand'), onClick: () => setOpen((value) => !value) }, chevron),
          hasChildren ? h('span', { className: 'bo-rec-ring-wrap', title: fmt(t('records.subagentShare'), { pct: sharePct }) }, h('span', { className: 'bo-rec-ring', style: { background: budgetRingGradient(r) } }), h('span', { className: 'bo-rec-ring-hole' })) : null,
          h('span', { className: 'bo-dot ' + (r.overBudget ? 'err' : r.overThreshold ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name', title: r.sessionId }, (r.title ? r.title : '会话 ' + String(r.sessionId).slice(0, 8)) + (r.overBudget ? ' · 超预算' : r.overThreshold ? ' · 已告警' : '')),
          passThrough && depth > 0 ? h('span', { className: 'bo-rec-badge' }, t('records.passThrough')) : null,
          hasChildren ? h('span', { className: 'bo-rec-badge' }, fmt(t('records.children'), { n: children.length })) : null,
          hasChildren && sharePct > 0 ? h('span', { className: 'bo-rec-badge' }, fmt(t('records.subagentShare'), { pct: sharePct })) : null,
          h('span', { className: 'bo-int-meta' + (overage > 0 ? ' bo-rec-remain over' : '') }, metaText)
        ),
        h('div', { className: 'bo-inv-details' },
          h('div', { className: 'bo-bar bo-rec-bar' },
            h('div', { className: 'bo-bar-fill ' + tone, style: { width: pct + '%' } }),
            thresholdPoints.map((point, index) => h('span', { key: index, className: 'bo-rec-tick' + (point.reached ? ' reached' : ''), title: fmt(t('records.thresholdAt'), { pct: Math.round(point.ratio * 100), at: tokens(point.atWeighted || 0) }) + (point.reached ? ' · ' + t('records.reached') : ''), style: { left: Math.max(0, Math.min(100, point.ratio * 100)) + '%' } }))
          )
        ),
        open ? h('div', { className: 'bo-rec-details' },
          h('div', { className: 'bo-rec-detail' }, detailText),
          thresholdPoints.length > 0 ? h('div', { className: 'bo-rec-thresholds' }, thresholdPoints.map((point, index) => h('span', { key: index, className: 'bo-rec-threshold' + (point.reached ? ' reached' : '') }, fmt(t('records.thresholdAt'), { pct: Math.round(point.ratio * 100), at: point.atWeighted === null || point.atWeighted === undefined ? '—' : tokens(point.atWeighted) }) + (point.reached ? ' · ' + t('records.reached') : '')))) : null,
          hasChildren ? h('div', { className: 'bo-rec-children' }, children.map((child, index) => h(BudgetRecordRow, { key: String(child.sessionId || index) + index, record: child, t, depth: depth + 1, passThrough }))) : null
        ) : null
      );
    }

    function BudgetOfficerPanel({ t, host: entryHost, sessionId }) {
      const panelClass = 'bo-panel' + (entryHost === 'main' ? ' bo-panel-main' : '');
      const [state, setState] = react.useState(() => {
        const cached = readCached();
        return cached ? { phase: 'ready', data: cached, refreshing: true, cached: true } : { phase: 'loading' };
      });
      const [amount, setAmount] = react.useState('10');
      const [unit, setUnit] = react.useState('CNY');
      const [schemeId, setSchemeId] = react.useState('soft-budget-watch');
      const [preview, setPreview] = react.useState(null);
      const [notice, setNotice] = react.useState(null);
      const [cliNotice, setCliNotice] = react.useState(null);
      const [agQuota, setAgQuota] = react.useState(null);
      const [busy, setBusy] = react.useState(null);

      const load = react.useCallback(() => {
        setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: true, error: null } : { phase: 'loading' }));
        return fetch('/budget-officer/api/overview', { headers: { accept: 'application/json' } })
          .then(async (response) => {
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
            writeCached(body);
            setState({ phase: 'ready', data: body, refreshing: false, cached: false, error: null });
            if (body.schemes && body.schemes.activeSchemeId) setSchemeId(body.schemes.activeSchemeId);
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: false, error: message } : { phase: 'error', message }));
          });
      }, []);

      const loadAgQuota = react.useCallback(() => {
        if (typeof fetch !== 'function') return;
        fetch('/api/antigravity-native/quota', { headers: { accept: 'application/json' } })
          .then(async (response) => { const body = await response.json().catch(() => null); setAgQuota(body ? { status: response.status, ...body } : { ok: false, code: 'HTTP_' + response.status, message: 'HTTP ' + response.status }); })
          .catch((error) => setAgQuota({ ok: false, code: 'FETCH', message: error instanceof Error ? error.message : String(error) }));
      }, []);

      react.useEffect(() => { load(); loadAgQuota(); }, [load, loadAgQuota]);

      const runPreview = react.useCallback(async () => {
        setBusy('preview'); setNotice(null);
        try {
          const response = await fetch('/budget-officer/api/scheme/preview', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ schemeId, amount: Number(amount), unit }) });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) throw new Error(body.error || 'preview failed');
          setPreview(body);
        } catch (error) { setNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [schemeId, amount, unit]);

      const runApply = react.useCallback(async () => {
        setBusy('apply'); setNotice(null);
        try {
          const response = await fetch('/budget-officer/api/scheme/apply', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ schemeId }) });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) throw new Error(body.error || 'apply failed');
          setNotice({ ok: true, message: body.message || 'scheme recorded' });
          await load();
        } catch (error) { setNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [schemeId, load]);

      const openCliTerminal = react.useCallback(async (item) => {
        setCliNotice(null);
        try {
          const response = await fetch('/budget-officer/api/cli/terminal', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ key: item && item.key, sessionId: sessionId || undefined }) });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || !body.ok) throw new Error((body && body.error) || ('HTTP ' + response.status));
          setCliNotice({ ok: true, message: t('cli.opened') + (body.terminalTitle ? ' · ' + body.terminalTitle : '') });
        } catch (error) { setCliNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
      }, [sessionId, t]);

      const header = h('div', { className: 'bo-hero' },
        h('div', { className: 'bo-brand' }, h(WalletIcon),
          h('div', null,
            h('div', { className: 'bo-kicker' }, t('panel.kicker')),
            h('h2', { className: 'bo-title' }, t('panel.title')),
            h('p', { className: 'bo-sub' }, t('panel.sub'))
          )
        ),
        h('div', { className: 'bo-actions' },
          state.phase === 'ready' && state.refreshing ? h('span', { className: 'bo-refreshing' }, h('span', { className: 'bo-spin' }), t('status.refreshing')) : null,
          h('button', { type: 'button', className: 'bo-btn', disabled: busy !== null, onClick: () => { load(); loadAgQuota(); } }, t('action.refresh'))
        )
      );
      if (state.phase === 'loading') return h('div', { className: panelClass }, header, h('div', { className: 'bo-status' }, h('span', { className: 'bo-spin' }), t('status.loading')));
      if (state.phase === 'error') return h('div', { className: panelClass }, header, h('div', { className: 'bo-status err' }, fmt(t('status.error'), { message: state.message })));

      const data = state.data;
      const summary = data.summary || {};
      const usage = (data.usage && data.usage.usage) || {};
      const balances = (data.usage && data.usage.balances) || [];
      const plans = (data.usage && data.usage.plans) || [];
      const bw = data.budgetWatch || {};
      const records = bw.records || [];
      const schemes = (data.schemes && data.schemes.schemes) || [];
      const activeScheme = schemes.find((s) => s.active) || schemes[0] || { name: '—', mode: '—' };
      const adapters = data.adapters || [];
      const suggestions = data.suggestions || [];
      const anomalies = data.anomalies || [];
      const daily = usage.daily || [];
      const maxDaily = daily.reduce((n, d) => Math.max(n, Number(d.cost) || 0), 0) || 1;
      const usedPct = summary.budgetUsedPct === null || summary.budgetUsedPct === undefined ? 0 : Number(summary.budgetUsedPct);
      const coveragePct = summary.totalAdapters ? Math.round(((summary.installedAdapters || 0) / summary.totalAdapters) * 100) : 0;

      const stats = [
        ['stat.budgetSessions', String(summary.budgetSessions || 0), 'hint.budgetSessions', '#4f7cff'],
        ['stat.budgetUsed', summary.budgetUsedPct === null || summary.budgetUsedPct === undefined ? '—' : Number(summary.budgetUsedPct).toFixed(1) + '%', 'hint.budgetUsed', '#22d3ee'],
        ['stat.todayCost', money(summary.todayCostCny || 0, 'CNY'), 'hint.todayCost', '#8b5cf6'],
        ['stat.adapters', (summary.installedAdapters || 0) + ' / ' + (summary.totalAdapters || 0), 'hint.adapters', '#f59e0b'],
      ];

      const pulseCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('pulse.title')), h('span', { className: 'bo-card-sub' }, t('pulse.sub'))),
        h('div', { className: 'bo-pulse' },
          h('div', { className: 'bo-gauges' },
            h(Gauge, { score: Math.min(100, usedPct), label: t('pulse.used'), tone: usedPct >= 100 ? 'high' : 'low' }),
            h(Gauge, { score: coveragePct, label: t('pulse.coverage'), tone: 'low' })
          ),
          h('div', { className: 'bo-bars' },
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.records')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: Math.min(100, (summary.budgetSessions || 0)) + '%' } })), h('span', { className: 'bo-bar-num' }, String(summary.budgetSessions || 0))),
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.weighted')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: Math.min(100, usedPct) + '%' } })), h('span', { className: 'bo-bar-num' }, tokens(summary.totalUsedWeighted || 0))),
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.granted')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: '100%' } })), h('span', { className: 'bo-bar-num' }, tokens(summary.totalGranted || 0)))
          )
        )
      );

      const schemeCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('scheme.title')), h('span', { className: 'bo-card-sub' }, fmt(t('scheme.current'), { name: activeScheme.name, mode: activeScheme.mode }))),
        h('div', { className: 'bo-card-sub', style: { marginBottom: '10px' } }, t('scheme.sub')),
        h('div', { className: 'bo-form' },
          h('label', { className: 'bo-field' }, t('scheme.amount'), h('input', { className: 'bo-input', type: 'number', min: '0', step: '0.01', value: amount, onChange: (e) => setAmount(e.target.value) })),
          h('label', { className: 'bo-field' }, t('scheme.unit'), h('select', { className: 'bo-input', value: unit, onChange: (e) => setUnit(e.target.value) }, ['CNY','USD','weightedTokens','rawTokens'].map((u) => h('option', { key: u, value: u }, u)))),
          h('label', { className: 'bo-field' }, t('scheme.target'), h('select', { className: 'bo-input', value: schemeId, onChange: (e) => setSchemeId(e.target.value) }, schemes.map((s) => h('option', { key: s.id, value: s.id }, s.name + (s.installed ? '' : '（建议安装）')))))
        ),
        h('div', { className: 'bo-actions-row' },
          h('button', { type: 'button', className: 'bo-btn bo-btn-primary', disabled: busy !== null, onClick: runPreview }, busy === 'preview' ? '…' : t('scheme.preview')),
          h('button', { type: 'button', className: 'bo-btn', disabled: busy !== null, onClick: runApply }, busy === 'apply' ? '…' : t('scheme.apply'))
        ),
        notice ? h('div', { className: 'bo-status ' + (notice.ok ? 'ok' : 'err'), style: { marginTop: '10px' } }, notice.message) : null,
        preview ? h('div', { style: { marginTop: '10px' } },
          h('div', { className: 'bo-row' }, h('span', { className: 'bo-name' }, t('scheme.native')), h('span', null, String(preview.native.value) + ' ' + preview.native.unit)),
          h('div', { className: 'bo-row' }, h('span', { className: 'bo-name' }, t('scheme.display')), h('span', null, money(preview.display.value, preview.display.unit))),
          preview.conservativeNative ? h('div', { className: 'bo-row' }, h('span', { className: 'bo-name' }, t('scheme.conservative')), h('span', null, String(preview.conservativeNative.value) + ' ' + preview.conservativeNative.unit)) : null,
          h('div', { className: 'bo-card-sub', style: { marginTop: '6px' } }, preview.message),
          h('div', { className: 'bo-chips' }, (preview.assumptions || []).map((a, i) => h('span', { className: 'bo-int-cap', key: i }, a)))
        ) : null
      );

      const agQuotaInfo = agQuota && agQuota.ok === true && agQuota.quota ? agQuota.quota : null;
      const agGroups = agQuotaInfo && Array.isArray(agQuotaInfo.groups) ? agQuotaInfo.groups : [];
      const quotaCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('quota.title')), h('span', { className: 'bo-card-sub' }, t('quota.sub'))),
        h('div', { className: 'bo-card-scroll' },
          h('div', { className: 'bo-card-sub', style: { marginBottom: '4px' } }, t('quota.balances')),
          balances.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-list' }, balances.map((b, i) => h('div', { className: 'bo-int', key: i },
            h('span', { className: 'bo-dot ok' }),
            h('span', { className: 'bo-int-name' }, b.displayName || b.provider),
            h('span', { className: 'bo-int-state on' }, money(b.totalBalance, b.currency))
          ))),
          h('div', { className: 'bo-card-sub', style: { margin: '10px 0 4px' } }, t('quota.plans')),
          plans.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-list' }, plans.slice(0, 8).map((p, i) => h('div', { className: 'bo-int', key: i },
            h('span', { className: 'bo-dot ' + (p.planError ? 'warn' : 'ok') }),
            h('span', { className: 'bo-int-name' }, p.displayName || p.provider),
            h('span', { className: 'bo-int-state ' + (p.planError ? 'find' : 'on') }, p.planError ? p.planError : 'supported')
          ))),
          agGroups.length > 0 ? h('div', null,
            h('div', { className: 'bo-card-sub', style: { margin: '10px 0 4px' } }, t('quota.antigravityNative')),
            h('div', { className: 'bo-list' }, agGroups.map((g, gi) => h('div', { className: 'bo-int', key: gi },
              h('span', { className: 'bo-dot ok' }),
              h('span', { className: 'bo-int-name' }, g.name || '—'),
              h('span', { className: 'bo-int-state on' }, (g.buckets || []).map((b) => (b.name || b.id || '') + ' ' + b.remainingPercent + '%').join(' · '))
            )))
          ) : null
        )
      );

      const cliItems = (Array.isArray(data.cliChecklist) ? data.cliChecklist : []).map((item) => {
        if (item.key !== 'antigravity' || !agQuota) return item;
        if (agQuota.ok === true && agGroups.length > 0) return { ...item, state: 'ready', message: '来自 dsh-antigravity-native 的 agy 配额：' + agGroups.map((g) => g.name).join('、'), commands: [] };
        if (agQuota.ok === true) return { ...item, state: 'unconfigured', message: 'agy 已调用但未返回配额分组', commands: [] };
        const msg = agQuota.message || agQuota.code || 'query failed';
        return { ...item, state: /login|auth|登录/i.test(msg) ? 'login-required' : 'error', message: 'dsh-antigravity-native：' + msg, commands: [] };
      });
      const cliCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('cli.title')), h('span', { className: 'bo-card-sub' }, t('cli.sub'))),
        h('div', { className: 'bo-card-scroll' },
          cliItems.length === 0 ? h('div', { className: 'bo-empty' }, t('cli.empty')) : h('div', { className: 'bo-list' }, cliItems.map((item, i) => {
            const stateKey = 'cli.state.' + String(item.state || 'unknown');
            const tone = item.state === 'ready' ? 'ok' : (item.state === 'disabled' || item.state === 'unknown') ? 'warn' : 'err';
            return h('div', { className: 'bo-int bo-inv-item', key: (item.key || i) },
              h('div', { className: 'bo-inv-head' },
                h('span', { className: 'bo-dot ' + tone }),
                h('span', { className: 'bo-int-name' }, item.name || item.key),
                h('span', { className: 'bo-int-state' }, t(stateKey) === stateKey ? String(item.state || 'unknown') : t(stateKey)),
                h('button', { type: 'button', className: 'bo-btn', disabled: busy !== null, onClick: () => openCliTerminal(item) }, t('cli.open'))
              ),
              item.message ? h('div', { className: 'bo-int-data' }, item.message) : null,
              (item.commands || []).length ? h('div', { className: 'bo-chips' }, item.commands.map((c, j) => h('span', { className: 'bo-int-cap', key: j }, c))) : null
            );
          })),
          cliNotice ? h('div', { className: 'bo-status ' + (cliNotice.ok ? 'ok' : 'err') }, cliNotice.message) : null
        )
      );

      const usageCross = usage.crossCheck || {};
      const ag = data.antigravity && data.antigravity.usage ? data.antigravity.usage : null;
      const renderModelRow = (m, index) => {
        const status = m.crossCheck || (m.cost > 0 ? 'ledger-only' : 'insufficient');
        const tone = status === 'insufficient' ? 'err' : status === 'divergent' ? 'find' : status === 'supplemented' ? 'upd' : 'on';
        const stateKey = status === 'ledger-only' ? 'usage.cost.ledger' : status === 'supplemented' ? 'usage.cost.supplemented' : status === 'insufficient' ? 'usage.cost.insufficient' : status === 'divergent' ? 'usage.cost.divergent' : 'usage.cost.verified';
        return h('div', { className: 'bo-int bo-int-node', key: (m.key || m.model || 'model') + index, title: m.key || m.model },
          h('span', { className: 'bo-dot ' + (status === 'insufficient' ? 'warn' : status === 'divergent' ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name' }, m.model || m.key),
          h('span', { className: 'bo-int-meta' }, tokens(m.tokens)),
          h('span', { className: 'bo-int-state ' + tone }, money(m.costFinalCny !== undefined && m.costFinalCny !== null ? m.costFinalCny : m.cost, 'CNY') + (status === 'supplemented' ? ' ≈' : '')),
          h('span', { className: 'bo-int-state ' + tone }, t(stateKey)),
          m.cacheHitRate !== null && m.cacheHitRate !== undefined ? h('span', { className: 'bo-int-state' }, t('usage.cacheHit') + ' ' + (m.cacheHitRate * 100).toFixed(0) + '%') : null,
          m.peakTiered ? h('span', { className: 'bo-int-state upd' }, t('usage.peakBlended') + (m.peakAdjusted ? ' · ✓' : '')) : null,
          m.pricingMatch ? h('div', { className: 'bo-int-data' }, t('usage.matched') + ': ' + m.pricingMatch.providerId + '/' + m.pricingMatch.modelId + ' · ' + m.pricingMatch.confidence + (m.estimateCostCny !== null && m.estimateCostCny !== undefined ? ' · ≈' + money(m.estimateCostCny, 'CNY') : '')) : null
        );
      };
      const maxDailyTokens = daily.reduce((n, d) => Math.max(n, Number(d.tokens) || 0), 0) || 1;
      const usageTimeChart = daily.length > 0 ? h('div', { className: 'bo-chart-grid' },
        h('div', { className: 'bo-chart' },
          h('div', { className: 'bo-chart-head' }, h('span', null, t('chart.usageTitle') + ' · ' + t('chart.tokens')), h('span', null, fmt(t('chart.days'), { n: daily.length }))),
          h('div', { className: 'bo-chart-bars' }, daily.map((d, i) => h('div', { key: i, className: 'bo-chart-bar usage', title: d.day + ' · ' + tokens(d.tokens || 0) + ' · ' + (d.calls || 0) + ' calls', style: { height: Math.max(3, Math.round(((Number(d.tokens) || 0) / maxDailyTokens) * 60)) + 'px' } }))),
          h('div', { className: 'bo-chart-axis' }, h('span', null, daily[0].day), h('span', null, daily[daily.length - 1].day))
        ),
        h('div', { className: 'bo-chart' },
          h('div', { className: 'bo-chart-head' }, h('span', null, t('chart.costTitle') + ' · ' + t('chart.cost')), h('span', null, fmt(t('chart.days'), { n: daily.length }))),
          h('div', { className: 'bo-chart-bars' }, daily.map((d, i) => h('div', { key: i, className: 'bo-chart-bar cost', title: d.day + ' · ' + money(d.cost, 'CNY') + ((d.apiCostCny || 0) > 0 ? ' · API ' + money(d.apiCostCny, 'CNY') : ''), style: { height: Math.max(3, Math.round(((Number(d.cost) || 0) / maxDaily) * 60)) + 'px' } }))),
          h('div', { className: 'bo-chart-axis' }, h('span', null, daily[0].day), h('span', null, daily[daily.length - 1].day))
        )
      ) : null;

      const usageCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('usage.title')), h('span', { className: 'bo-card-sub' }, t('usage.sub'))),
        h('div', { className: 'bo-card-scroll' },
          data.priceCatalog ? h('div', { className: 'bo-card-sub', style: { marginBottom: '6px' } }, fmt(t('usage.priceSource'), { n: data.priceCatalog.entries || 0 }) + ' · ' + (data.priceCatalog.source || '')) : null,
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.total')), h('span', { className: 'bo-int-state on' }, money(usage.totalCostCny || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.today')), h('span', { className: 'bo-int-state on' }, money((usage.today && usage.today.cost) || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.tokens')), h('span', { className: 'bo-int-state on' }, tokens(usage.totalTokens || 0))),
          usageTimeChart,
          usage.pricingCaliber && usage.pricingCaliber.peakEnabled ? h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '4px 0' } }, t('usage.peakNote')) : null,
          h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '6px 0' } }, fmt(t('usage.crossCheck'), { verified: usageCross.verified || 0, supplemented: usageCross.supplemented || 0, divergent: usageCross.divergent || 0, ledgerOnly: usageCross.ledgerOnly || 0, insufficient: usageCross.insufficient || 0 })),
          h('div', { className: 'bo-card-sub', style: { margin: '10px 0 4px' } }, t('usage.top')),
          (usage.topModels || []).length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-list' }, (usage.topModels || []).map(renderModelRow)),
          ag && ag.available ? h('div', null,
            h('div', { className: 'bo-card-sub', style: { margin: '12px 0 4px' } }, t('usage.antigravity')),
            h('div', { className: 'bo-int-data', style: { paddingLeft: 0, marginBottom: '4px' } }, t('usage.antigravitySub')),
            h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, 'sessions / events'), h('span', { className: 'bo-int-state on' }, String(ag.sessions || 0) + ' / ' + String(ag.events || 0))),
            h('div', { className: 'bo-list' }, (ag.models || []).map(renderModelRow))
          ) : null
        )
      );

      const passThroughMode = Boolean(bw.fold && bw.fold.mode === 'pass-through');
      const recordsCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('records.title')), h('span', { className: 'bo-card-sub' }, t('records.sub') + (bw.fold && bw.fold.mode ? ' · ' + bw.fold.mode : ''))),
        h('div', { className: 'bo-card-sub', style: { marginBottom: '8px' } }, t('records.caliber')),
        records.length === 0 ? h('div', { className: 'bo-empty' }, t('records.empty')) : h('div', { className: 'bo-card-scroll bo-list' }, records.slice(0, 12).map((r, i) => h(BudgetRecordRow, { key: String(r.sessionId) + i, record: r, t, depth: 0, passThrough: passThroughMode })))
      );

      const matrixCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('matrix.title')), h('span', { className: 'bo-card-sub' }, t('matrix.sub'))),
        adapters.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-card-scroll' }, h('div', { className: 'bo-list' }, adapters.map((a) => h(IntegrationCapsule, { key: a.id, item: a, t }))))
      );

      const suggestedCard = suggestions.length === 0 ? null : h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('suggest.title')), h('span', { className: 'bo-card-sub' }, t('suggest.sub'))),
        h('div', { className: 'bo-card-scroll' }, h('div', { className: 'bo-list' }, suggestions.map((s) => h(IntegrationCapsule, { key: s.id, item: { ...s, name: s.package, version: null, installed: false, enabled: false, standalone: true, role: s.role || 'hard-control', surface: [], testedVersion: null }, t }))))
      );

      const anomaliesCard = anomalies.length > 0 ? h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('anomaly.title')), h('span', { className: 'bo-card-sub' }, String(anomalies.length))),
        h('div', { className: 'bo-list' }, anomalies.map((a, i) => h('div', { className: 'bo-int', key: i },
          h('span', { className: 'bo-dot ' + (a.level === 'warn' ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name' }, a.message),
          h('span', { className: 'bo-int-state' }, a.source)
        )))
      ) : null;

      return h('div', { className: panelClass },
        header,
        state.error ? h('div', { className: 'bo-status err' }, fmt(t('status.error'), { message: state.error })) : null,
        h('div', { className: 'bo-grid' }, stats.map(([labelKey, value, hintKey, accent]) => h('div', { className: 'bo-stat', key: labelKey, style: { '--bo-accent': accent } },
          h('div', { className: 'bo-stat-label' }, t(labelKey)),
          h('div', { className: 'bo-stat-value' }, value),
          h('div', { className: 'bo-stat-hint' }, t(hintKey))
        ))),
        anomaliesCard,
        h('div', { className: 'bo-main' }, pulseCard, quotaCard),
        h('div', { className: 'bo-main' }, schemeCard, recordsCard),
        h('div', { className: 'bo-main bo-main-single' }, usageCard),
        cliCard,
        h('div', { className: 'bo-main' }, matrixCard, suggestedCard),
        h('div', { className: 'bo-ack' }, t('footer.mode')),
        h('div', { className: 'bo-footer' },
          h('span', { className: 'bo-card-sub' }, 'Budget Officer · read-only aggregation'),
          h('span', { className: 'bo-card-sub' }, fmt(t('footer.updated'), { time: data.capturedAt || '' }))
        )
      );
    }

    const inject = ['slots', 'locale', 'connection'];
    function apply(ctx) {
      ensureCss();
      const hasLocale = ctx.locale && typeof ctx.locale.register === 'function' && typeof ctx.locale.bind === 'function';
      if (hasLocale) ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'budget-officer: dictionaries');
      const t = hasLocale ? ctx.locale.bind(NS) : ((key) => (zh[key] || key));
      const conversationPanel = (props) => BudgetOfficerPanel({ ...(props || {}), t: (props && props.t) || t, host: 'conversation' });
      const mainPanel = (props) => BudgetOfficerPanel({ ...(props || {}), t: (props && props.t) || t, host: 'main' });
      ctx.slots.inject('conversation.view', () => ctx.slots.register({ name: 'conversation.view', id: 'budget-officer', order: 23, label: () => t('view.label'), locale: NS }, conversationPanel));
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'budget-officer', locale: NS }, mainPanel));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'budget-officer', order: 33, label: () => t('view.label'), locale: NS }, SidebarIcon));
    }
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
