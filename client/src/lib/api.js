export class ApiError extends Error {
  constructor(status, message, details = []) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, params } = {}) {
  let url = `/api${path}`;
  if (params) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null));
    if (qs.toString()) url += `?${qs}`;
  }
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the API server');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error?.message || res.statusText, data.error?.details);
  return data;
}

export const api = {
  packets: (params) => request('/packets', { params }),
  packet: (session, seq) => request(`/packets/${session}/${seq}`),
  sessions: () => request('/sessions'),
  gaps: (params) => request('/gaps', { params }),
  latency: (minutes) => request('/analytics/latency', { params: { minutes } }),
  history: (minutes) => request('/metrics/history', { params: { minutes } }),
  exchange: () => request('/exchange'),
  configureExchange: (body) => request('/exchange', { method: 'PATCH', body }),
  burst: () => request('/exchange/burst', { method: 'POST' }),
  restartExchange: () => request('/exchange/restart', { method: 'POST' }),
};
