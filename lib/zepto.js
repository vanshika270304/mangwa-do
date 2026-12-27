// Zepto login (OAuth 2.1 + PKCE) and calls to Zepto's official agent service: github.com/zeptonow/mcp
import { createHash, randomBytes } from 'node:crypto';
import { load, save } from './store.js';

const BASE = 'https://auth.zepto.co.in';
const RESOURCE = 'https://mcp.zepto.co.in';
const ENDPOINT = `${RESOURCE}/mcp`;
const rand = () => randomBytes(32).toString('base64url');

// code: login = sign in again, tool = Zepto said no, unknown = we cannot tell if it went through
export class ZeptoError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// On Vercel there is only a short-lived access token, never the renewal key.
const auth = () => (process.env.ZEPTO_ACCESS_TOKEN ? { access_token: process.env.ZEPTO_ACCESS_TOKEN.trim(), expires_at: Number(process.env.ZEPTO_EXPIRES_AT) || Infinity } : load('zepto', {}));
export const isLoggedIn = () => Boolean(auth().access_token);

async function post(path, body, form = false) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ZeptoError(`Zepto login service answered ${res.status}`, 'login');
  return res.json();
}

let pending = null;
export const isMine = (params) => Boolean(pending && params.get('state') === pending.state);

export async function startLogin(redirectUri) {
  const known = auth();
  let clientId = known.redirectUri === redirectUri ? known.clientId : null;
  if (!clientId) {
    const client = await post('/register', {
      client_name: 'Mangwa Do',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
    clientId = client.client_id;
    save('zepto', { clientId, redirectUri });
  }
  pending = { verifier: rand(), state: rand(), redirectUri, clientId };
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: pending.state,
    scope: 'tools:read tools:write',
    resource: RESOURCE,
  });
  return `${BASE}/authorize?${query}`;
}

export async function finishLogin(params) {
  const p = pending;
  pending = null;
  if (!p || params.get('state') !== p.state || !params.get('code')) {
    throw new ZeptoError('The login did not finish. Please try again.', 'login');
  }
  const token = await post('/token', {
      resource: RESOURCE,
    grant_type: 'authorization_code',
    code: params.get('code'),
    code_verifier: p.verifier,
    redirect_uri: p.redirectUri,
    client_id: p.clientId,
  }, true);
  keepToken(token, p);
}

function keepToken(token, { clientId, redirectUri }) {
  save('zepto', {
    clientId,
    redirectUri,
    access_token: token.access_token,
    refresh_token: token.refresh_token,
    expires_at: Date.now() + (token.expires_in ?? 3600) * 1000,
  });
  session = null;
}

let refreshing = null;
function refresh() {
  refreshing ??= (async () => {
    const a = auth();
    if (!a.refresh_token) throw new ZeptoError('Please log in to Zepto again.', 'login');
    const token = await post('/token', {
      resource: RESOURCE,
      grant_type: 'refresh_token',
      refresh_token: a.refresh_token,
      client_id: a.clientId,
    }, true);
    keepToken({ refresh_token: a.refresh_token, ...token }, a);
  })().finally(() => (refreshing = null));
  return refreshing;
}

let session = null;
let nextId = 1;

export function parseRpc(text, type, id) {
  if (!type.includes('text/event-stream')) return JSON.parse(text);
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data) continue;
    const msg = JSON.parse(data);
    if (msg.id === id) return msg;
  }
  throw new ZeptoError('Zepto sent an empty answer.', 'unknown');
}

async function rpc(method, params, { notify = false, retried = false } = {}) {
  const a = auth();
  if (!a.access_token) throw new ZeptoError('Please log in to Zepto first.', 'login');
  if (a.expires_at < Date.now() + 60_000 && !retried) {
    await refresh();
    return rpc(method, params, { notify, retried: true });
  }
  const id = nextId++;
  let res, text;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${a.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session?.id && { 'Mcp-Session-Id': session.id }),
        ...(session && { 'MCP-Protocol-Version': session.version }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(!notify && { id }) }),
      signal: AbortSignal.timeout(30_000),
    });
    text = await res.text();
  } catch {
    throw new ZeptoError('Zepto did not answer in time.', 'unknown');
  }
  if (res.status === 401 && !retried) {
    await refresh();
    throw new ZeptoError('Session renewed', 'retry');
  }
  if (res.status === 401 || res.status === 419) {
    throw new ZeptoError('Please log in to Zepto again.', 'login');
  }
  if (res.status === 404 && session) {
    session = null;
    throw new ZeptoError('Session ended', 'retry');
  }
  if (res.status === 403) {
    throw new ZeptoError("You are logged in, but Zepto is refusing requests from our app right now.", "tool");
  }
  if (res.status === 429) throw new ZeptoError('Zepto is busy. Try again in a minute.', 'tool');
  if (!res.ok) {
    throw new ZeptoError(`Zepto answered ${res.status}.`, res.status >= 500 ? 'unknown' : 'tool');
  }
  if (method === 'initialize') {
    const msg = parseRpc(text, res.headers.get('content-type') ?? '', id);
    return { result: msg.result, sessionId: res.headers.get('mcp-session-id') };
  }
  if (notify) return null;
  const msg = parseRpc(text, res.headers.get('content-type') ?? '', id);
  if (msg.error) throw new ZeptoError(msg.error.message ?? 'Zepto refused the request.', 'tool');
  return msg.result;
}

let connecting = null;
function connect() {
  connecting ??= (async () => {
    const { result, sessionId } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'mangwa-do', version: '0.1.0' },
    });
    session = { id: sessionId, version: result.protocolVersion };
    await rpc('notifications/initialized', {}, { notify: true });
  })().finally(() => (connecting = null));
  return connecting;
}

export function readToolData(result) {
  let body = result?.structuredContent;
  if (!body || !Object.keys(body).length) {
    const text = result?.content?.find((c) => c.type === 'text')?.text ?? '';
    try {
      body = JSON.parse(text);
    } catch {
      throw new ZeptoError(text.slice(0, 300) || 'Zepto sent an empty answer.', result?.isError ? 'tool' : 'unknown');
    }
  }
  if (result.isError || body.success === false) {
    const text = result.content?.find((c) => c.type === 'text')?.text;
    throw new ZeptoError(body.error?.message ?? body.message ?? text?.slice(0, 300) ?? 'Zepto refused the request.', 'tool');
  }
  return body.success === true && body.data ? body.data : body;
}

export const call = async (name, args) => readToolData(await raw(name, args));

export async function raw(name, args = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      if (!session) await connect();
      return await rpc('tools/call', { name, arguments: args });
    } catch (e) {
      // "retry" only happens when Zepto rejected the request before running it
      if (e.code === 'retry' && attempt < 2) continue;
      if (e.code === 'retry') throw new ZeptoError('Please log in to Zepto again.', 'login');
      throw e;
    }
  }
}

export async function listTools() {
  if (!session) await connect();
  return (await rpc('tools/list', {})).tools ?? [];
}
