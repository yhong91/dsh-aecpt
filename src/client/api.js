/**
 * Same-origin Host proxy call shared by every panel surface (workbench main
 * panel, plugin config page, and the independent right-sidebar library tab).
 * Every request carries the panel marker; requests made for a connected account
 * also echo its binding id so a view opened for an earlier connection cannot act
 * on a later one.
 */
export async function api(path, options = {}, bindingId) {
  const headers = { 'X-Aecpt-Client': '1', ...options.headers };
  if (bindingId) headers['X-Aecpt-Binding'] = bindingId;
  if (options.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch('/aecpt-api' + path, { cache: 'no-store', ...options, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(data?.error?.detail || ('HTTP ' + res.status));
    error.status = res.status;
    error.code = data?.error?.code;
    error.data = data;
    throw error;
  }
  return data;
}