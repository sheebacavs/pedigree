// Calls to our own /api/* server functions, with the sign-in token attached.
import { getToken, refresh } from './auth.js';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function send(method, path, body, token) {
  try {
    return await fetch(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your internet connection and try again.');
  }
}

export async function api(method, path, body) {
  let token = await getToken();
  if (!token) throw new ApiError(401, 'Please sign in.');
  let res = await send(method, path, body, token);
  if (res.status === 401) {
    token = await refresh();
    if (!token) throw new ApiError(401, 'Your session ended. Please sign in again.');
    res = await send(method, path, body, token);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data && data.error) || `The server answered with an error (${res.status}).`, data && data.details);
  }
  return data;
}
