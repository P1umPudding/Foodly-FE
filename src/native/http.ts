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
