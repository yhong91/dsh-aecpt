/**
 * Plugin self-update through the DSH-native plugin manager.
 *
 * The Host exposes two panel routes: a read-only version check and an
 * explicit update. The check asks `pluginManager.listVersions` for versions
 * newer than the installed manifest (registry lookup owned by DSH; this
 * plugin never queries npm itself). The update runs `updateBundle` only for
 * the recommended newest stable, compatible, non-deprecated bundle version,
 * and only when the panel posts it after the user's explicit confirmation.
 * Linked/path installations answer `refused: not-updatable`; the panel then
 * stays quiet instead of offering an update it cannot perform.
 */

import { PLUGIN_NAME, PLUGIN_VERSION } from './server-headers.js'

const CHECK_TIMEOUT = 30_000

/** Newest listed version that is a stable, compatible, non-deprecated bundle.
 * `listVersions` already returns only versions newer than the installed one,
 * newest first, so the first match is the recommended update target. */
export function recommendedTarget(list) {
  if (list?.status !== 'listed' || !Array.isArray(list.versions)) return null
  for (const entry of list.versions) {
    if (entry && typeof entry.version === 'string' && entry.version
      && entry.bundle && !entry.prerelease && !entry.deprecated && !entry.incompatible) {
      return entry.version
    }
  }
  return null
}

function refusedReason(problem, reason) {
  if (problem === 'not-updatable') return '当前安装方式不支持在线更新（例如本地链接安装），请在 DSH 插件页手动更新'
  if (problem === 'network') return '无法连接插件注册表，暂时检查不到新版本'
  if (problem === 'not-found') return '插件注册表中没有此包的可更新版本'
  return String(reason || '暂时检查不到新版本')
}

/** Normalized GET /plugin-version payload. Never throws: an unavailable
 * service, a refused lookup or a network failure all answer quietly so the
 * workbench keeps working without an update button. */
export async function pluginVersionPayload(ctx) {
  const base = { package: PLUGIN_NAME, current: PLUGIN_VERSION }
  const manager = ctx.get('pluginManager')
  if (typeof manager?.listVersions !== 'function') {
    return { ...base, supported: false, status: 'unavailable', updateAvailable: false, target: null, versions: [] }
  }
  let list
  try {
    list = await manager.listVersions(PLUGIN_NAME, undefined, AbortSignal.timeout(CHECK_TIMEOUT))
  } catch (error) {
    return {
      ...base, supported: true, status: 'error',
      reason: String(error?.message || error), updateAvailable: false, target: null, versions: [],
    }
  }
  if (list?.status !== 'listed') {
    return {
      ...base, supported: true, status: 'refused',
      problem: list?.problem || 'unknown', reason: refusedReason(list?.problem, list?.reason),
      updateAvailable: false, target: null, versions: [],
    }
  }
  const versions = (Array.isArray(list.versions) ? list.versions : []).map(entry => ({
    version: String(entry?.version || ''),
    prerelease: Boolean(entry?.prerelease),
    deprecated: String(entry?.deprecated || ''),
    incompatible: Boolean(entry?.incompatible),
    bundle: Boolean(entry?.bundle),
    tags: Array.isArray(entry?.tags) ? entry.tags.map(String) : [],
    publishedAt: String(entry?.publishedAt || ''),
  }))
  const target = recommendedTarget(list)
  return {
    ...base, supported: true, status: 'listed',
    installed: String(list.installed || PLUGIN_VERSION),
    registry: list.registry ?? null,
    versions, target, updateAvailable: Boolean(target),
  }
}

let updateInFlight = false

/** Run the explicit panel update. Only the currently recommended target is
 * accepted, re-checked against a fresh `listVersions` answer so a stale or
 * forged version string can never reach `updateBundle`. */
export async function runPluginUpdate(ctx, version) {
  const fail = (status, code, detail, extra = {}) => ({ status, payload: { error: { code, detail, ...extra } } })
  const manager = ctx.get('pluginManager')
  if (typeof manager?.listVersions !== 'function' || typeof manager?.updateBundle !== 'function') {
    return fail(503, 'plugin_manager_unavailable', '当前 DSH 没有可用的插件管理服务，无法在线更新')
  }
  const wanted = typeof version === 'string' ? version.trim() : ''
  if (!wanted) return fail(400, 'invalid_plugin_version', '请指定要更新到的版本号')
  if (updateInFlight) return fail(409, 'update_in_flight', '已有插件更新正在进行，请等待完成')

  let list
  try {
    list = await manager.listVersions(PLUGIN_NAME, undefined, AbortSignal.timeout(CHECK_TIMEOUT))
  } catch (error) {
    return fail(502, 'plugin_version_check_failed', `更新前检查版本失败：${String(error?.message || error)}`)
  }
  if (list?.status !== 'listed') {
    return fail(409, 'plugin_not_updatable', refusedReason(list?.problem, list?.reason), { problem: list?.problem || 'unknown' })
  }
  const target = recommendedTarget(list)
  if (!target || wanted !== target) {
    return fail(400, 'invalid_plugin_version',
      target ? `只能更新到当前推荐的最新稳定版本 v${target}` : '当前没有可更新的稳定版本')
  }

  updateInFlight = true
  let outcome
  try {
    outcome = await manager.updateBundle(PLUGIN_NAME, wanted)
  } catch (error) {
    return fail(502, 'plugin_update_failed', `插件更新失败：${String(error?.message || error)}`)
  } finally {
    updateInFlight = false
  }
  const result = outcome?.result
  const application = result?.application
  if (application === 'applied' || application === 'restart-required') {
    return {
      status: 200,
      payload: {
        ok: true,
        from: String(outcome.from || PLUGIN_VERSION),
        to: String(outcome.to || wanted),
        application,
        restartRequired: application === 'restart-required',
        warnings: Array.isArray(result.warnings) ? result.warnings.map(String) : [],
      },
    }
  }
  return fail(502, 'plugin_update_failed', '插件更新未完成，请重试或到 DSH 插件页手动更新', {
    application: application || 'unknown',
    step: outcome?.step || '',
    diagnostic: String(result?.error?.diagnostic || result?.error?.code || ''),
    restored: outcome?.restore?.application || '',
  })
}