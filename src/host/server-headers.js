import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

/** This bundle's npm package name, as the DSH plugin manager lists it. */
export const PLUGIN_NAME = manifest.name
/** The installed manifest version; sent on authenticated server calls and
 * compared against the plugin manager's offered versions. */
export const PLUGIN_VERSION = manifest.version

export function bearerHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'X-Aecpt-Student-Plugin-Version': PLUGIN_VERSION,
  }
}