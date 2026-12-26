export const problem = (status: number, title: string) => ({ status, data: {
  type: 'about:blank', title, status, requestId: 'design', retryable: false,
  code: status === 403 ? 'permission_denied' : status === 404 ? 'not_found' : status === 409 ? 'idempotency_conflict' : 'invalid_request',
} });
export const missing = problem(404, 'Record unavailable');
export const denied = problem(403, 'Owner access required');
export const ok = (data: unknown, status = 200) => data == null ? missing : { data, status };
export const empty = { data: undefined, status: 204 };
