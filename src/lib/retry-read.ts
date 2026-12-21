// Only retry read requests. Checkout, payment and other writes are never replayed here.
export async function fetchReadWithRetry(url: string, options: Omit<RequestInit, 'method'> = {}): Promise<Response> {
  const read = () => fetch(url, { ...options, method: 'GET' });
  try {
    const response = await read();
    if (![502, 503, 504].includes(response.status)) return response;
    await response.body?.cancel().catch(() => {});
  } catch (error) {
    if (options.signal?.aborted || !(error instanceof TypeError)) throw error;
  }
  await new Promise(resolve => setTimeout(resolve, 350));
  options.signal?.throwIfAborted();
  return read();
}
