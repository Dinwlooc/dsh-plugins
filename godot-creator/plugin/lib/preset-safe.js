// lib/preset-safe.js — preset row provider.
//
// Same registration surface as the official @deepseek-ai/dsh-agent-preset row
// (one config object -> ctx.agentPresets.register), with one difference: after
// registering it reads the registry's own self-check (agentPresets.list(), the
// `broken` field) and, when a row reports "never started", drops exactly those
// rows and registers again. A DSH upgrade that removes a package subpath then
// costs one tool instead of the whole preset.
//
// Kept dependency-free on purpose: a workspace-linked bundle resolves only
// packages present in the profile's node_modules.

export const name = 'preset-safe'
export const inject = ['agentPresets']

const MAX_ROUNDS = 4

/** Row ids the registry reported as failed (not merely waiting for a service). */
function failedRowIds(broken) {
  const ids = []
  for (const line of broken.split('\n')) {
    const match = /^(\S+) \(([^)]*)\):\s*(.*)$/.exec(line.trim())
    if (!match) continue
    if (match[3].startsWith('waiting for')) continue
    if (!ids.includes(match[1])) ids.push(match[1])
  }
  return ids
}

/** Copy the row list without the given ids, descending into group config arrays. */
function without(rows, ids) {
  const kept = []
  for (const row of rows) {
    if (ids.includes(row.id)) continue
    if (Array.isArray(row.config)) kept.push({ ...row, config: without(row.config, ids) })
    else kept.push(row)
  }
  return kept
}

const clone = (value) => JSON.parse(JSON.stringify(value))

export async function apply(ctx, config) {
  let rows = clone(config.plugins ?? [])
  const dropped = []
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let dispose
    try {
      dispose = await ctx.agentPresets.register({
        id: config.id,
        name: config.name,
        description: config.description,
        order: config.order,
        plugins: rows,
      })
    } catch (error) {
      ctx.logger.error(`preset ${config.id}: register failed: ${error?.message ?? error}`)
      return
    }
    const self = (await ctx.agentPresets.list()).find((row) => row.id === config.id)
    const broken = self?.broken
    const bad = broken === undefined ? [] : failedRowIds(broken)
    if (bad.length === 0) {
      if (dropped.length > 0) ctx.logger.warn(`preset ${config.id}: dropped unusable rows: ${dropped.join(', ')}`)
      else if (broken !== undefined) ctx.logger.warn(`preset ${config.id}: rows still waiting for host services: ${broken}`)
      ctx.effect(() => () => { Promise.resolve(dispose()).catch(() => {}) })
      return
    }
    await dispose()
    const before = rows.length
    rows = without(rows, bad)
    dropped.push(...bad)
    if (rows.length === before) {
      ctx.logger.error(`preset ${config.id}: unreachable rows, gave up: ${broken}`)
      return
    }
  }
  ctx.logger.error(`preset ${config.id}: still unhealthy after ${MAX_ROUNDS} rounds`)
}
