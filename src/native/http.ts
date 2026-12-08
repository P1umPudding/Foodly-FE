// Page fetch for the recipe import (#358) in the native app: CapacitorHttp goes through the native HTTP stack, so a
// foreign site's missing CORS headers don't matter there. Called explicitly; fetch is not patched globally. The timeouts
// are a backstop, the caller enforces its own (#451).
export async function nativeGetText(url: string, timeoutMs: number): Promise<{ status: number; data: string }> {
  const { CapacitorHttp } = await import('@capacitor/core')
  const response = await CapacitorHttp.get({
    url,
    responseType: 'text',
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
  })
  return {
    status: response.status,
    data: typeof response.data === 'string' ? response.data : JSON.stringify(response.data),
  }
}

// Recipe image for the import (#394). CapacitorHttp hands a binary body over the bridge as base64; the caller checks
// header and size before decoding (decodeBase64) and the file signature after (sniffImageType, #417). The timeouts are
// a backstop, the caller enforces its own.
export async function nativeGetImage(
  url: string,
  timeoutMs: number,
): Promise<{ status: number; headers: Record<string, string>; data: unknown }> {
  const { CapacitorHttp } = await import('@capacitor/core')
  const response = await CapacitorHttp.get({
    url,
    responseType: 'blob',
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
  })
  // Header names differ in case between Android and iOS.
  const headers = Object.fromEntries(Object.entries(response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  return { status: response.status, headers, data: response.data }
}
