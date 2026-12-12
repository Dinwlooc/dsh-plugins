// lib/drift.js — one run_code program keeps one line grid.
//
// 行工具按行号寻址，而行号只在写入前成立：一次落在前面的插入或删行会把其后所有行号顶偏。
// 所以同一程序内对同一文件必须自下而上写，后写的那笔起于前一笔之上。
// 本模块为每个程序记下每个文件已触达的最小行号；不逆序的写从该点起判为行漂移：
// 本次不落笔，并让同一程序其后的每一次文件工具调用一并作废。

const SCOPE_LIMIT = 256;

/** 行漂移是程序的致命错误：它要穿过工具外壳，让 PTC 中止该程序，而不是只留一段结果文字。 */
export function driftError(message) {
  const error = new Error(message);
  error.drift = true;
  return error;
}

export function createDriftGuard() {
  const scopes = new Map();

  /** 程序身份：PTC 程序内每次调用都带 rootCallId；程序外的单次调用各自成域。 */
  function keyOf(exec) {
    if (exec === undefined || exec === null) return 'anonymous';
    const id = exec.rootCallId !== undefined && exec.rootCallId !== null ? exec.rootCallId : exec.callId;
    return id === undefined || id === null ? 'anonymous' : String(id);
  }

  function scope(exec) {
    const key = keyOf(exec);
    const known = scopes.get(key);
    if (known !== undefined) { scopes.delete(key); scopes.set(key, known); return known; }
    const fresh = { floors: new Map(), failure: undefined };
    scopes.set(key, fresh);
    while (scopes.size > SCOPE_LIMIT) scopes.delete(scopes.keys().next().value);
    return fresh;
  }

  /** 进门先过这一关：已判作废的程序，其后的调用一律不执行。 */
  function enter(exec) {
    const entry = scope(exec);
    if (entry.failure !== undefined) throw driftError(entry.failure);
  }

  /**
   * 记一笔行工具的写。起行不小于本程序在该文件已触达的最小起行时，判为行漂移，并从此作废该程序。
   * 只有移动行号的写（`shift` 不为 0）降低该下限：等行改写自身不动行号，但落笔时用的行号
   * 同样是程序开始前的快照，所以它一样受判，只是不设下限。
   */
  function note(exec, file, start, shift, tool) {
    const entry = scope(exec);
    if (entry.failure !== undefined) throw driftError(entry.failure);
    const floor = entry.floors.get(file);
    if (floor !== undefined && start >= floor) {
      const message = 'line drift: ' + file + ' already shifted at line ' + floor + '; ' + tool
        + ' now starts at line ' + start + '. Inside one run_code every later call to a file must start above the line that last changed it. Not executed; the rest of this run_code is discarded.';
      entry.failure = message;
      throw driftError(message);
    }
    if (shift !== 0) entry.floors.set(file, start);
  }

  return { enter, note };
}
