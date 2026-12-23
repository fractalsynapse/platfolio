export function isOperatorActivity(request: Request, origin: string) {
  const mode = request.headers.get('Sec-Fetch-Mode');
  if (request.method === 'GET') return mode === 'navigate' &&
    request.headers.get('Sec-Fetch-Dest') === 'document' && request.headers.get('Sec-Fetch-User') === '?1';
  return request.method === 'POST' && request.headers.get('Origin') === origin &&
    request.headers.get('Sec-Fetch-Site') === 'same-origin';
}
