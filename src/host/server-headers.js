import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

/** This bundle's npm package name, as the DSH plugin manager lists it. */
export const PLUGIN_NAME = manifest.name
/** The installed manifest version; sent on authenticated server calls and
 * compared against the plugin manager's offered versions. */
export const PLUGIN_VERSION = manifest.version

const VERSION_MAX_LENGTH = 64
const SEMVER_NUMBER = '(?:0|[1-9][0-9]*)'
const SEMVER_PRERELEASE = `(?:${SEMVER_NUMBER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`
const SEMVER = new RegExp(
  `^${SEMVER_NUMBER}\\.${SEMVER_NUMBER}\\.${SEMVER_NUMBER}`
  + `(?:-${SEMVER_PRERELEASE}(?:\\.${SEMVER_PRERELEASE})*)?`
  + '(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$',
)

let hostVersionSource = null
let cachedHostVersion = null

/** Strict SemVer accepted by the server's version-reporting headers. */
export function validSemver(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= VERSION_MAX_LENGTH
    && !/[\r\n]/.test(value)
    && SEMVER.test(value)
}

/** How to read the running DSH release version. Consulted lazily because the
 * clientModules service may register after this plugin's apply(). */
export function setHostVersionSource(source) {
  hostVersionSource = typeof source === 'function' ? source : null
  cachedHostVersion = null
}

/** Running DSH release version, or null when it cannot be determined. */
export function currentDshVersion() {
  if (cachedHostVersion) return cachedHostVersion
  let candidate = null
  try {
    candidate = hostVersionSource?.() ?? null
  } catch {
    // Host facts are optional; never fail an authenticated request over them.
  }
  if (!validSemver(candidate)) return null
  cachedHostVersion = candidate
  return cachedHostVersion
}

/** Read the DSH release version published by the Host web boot graph (the
 * release identity shared with the CLI), falling back to the Desktop build
 * environment when that optional service is unavailable. */
export function detectDshVersion(ctx, env = process.env) {
  try {
    const graph = ctx?.get?.('clientModules')?.graph?.()
    const version = graph?.release?.version
    if (validSemver(version)) return version
  } catch {
    // Fall through to the Desktop environment.
  }
  const fallback = env?.DSH_CLIENT_VERSION
  return validSemver(fallback) ? fallback : null
}

export function bearerHeaders(token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'X-Aecpt-Student-Plugin-Version': PLUGIN_VERSION,
  }
  const dshVersion = currentDshVersion()
  if (dshVersion) headers['X-Aecpt-Student-DSH-Version'] = dshVersion
  return headers
}
