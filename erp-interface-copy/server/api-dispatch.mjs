import { Buffer } from 'node:buffer';
import { apiRoutes } from './api-routes.mjs';

function defaultAllowedOrigins() {
  return [
    'http://localhost:3000',
    'http://localhost:4000',
    'http://localhost:5173',
    process.env.VINNX_APP_URL,
    process.env.PUBLIC_SITE_URL?.split('/#/')[0],
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
  ].filter(Boolean);
}

function getAllowedOrigins() {
  return (process.env.CORS_ORIGINS || defaultAllowedOrigins().join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function isLocalDevOrigin(origin) {
  if (!origin || process.env.VERCEL || process.env.NODE_ENV === 'production') return false;
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname === '0.0.0.0'
      || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
      || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)
      || /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname);
  } catch {
    return false;
  }
}

export function setCors(req, res) {
  const origin = req.headers?.origin;
  const allowedOrigins = getAllowedOrigins();
  if (origin && (allowedOrigins.includes(origin) || allowedOrigins.includes('*') || isLocalDevOrigin(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-asaas-access-token,x-feed-secret,x-focusnfe-secret,x-push-secret,x-internal-secret');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

async function readBody(req) {
  if (req.body !== undefined) return req.body;

  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (!chunks.length) return {};

  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};

  const contentType = req.headers?.['content-type'] || '';
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  return raw;
}

function createResponseAdapter(res) {
  if (typeof res.status === 'function' && typeof res.json === 'function') return res;

  const apiRes = {
    status(code) {
      res.statusCode = code;
      return apiRes;
    },
    setHeader(name, value) {
      res.setHeader(name, value);
      return apiRes;
    },
    json(payload) {
      if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
    },
    end(payload = '') {
      res.end(payload);
    },
  };
  return apiRes;
}

function sendJson(res, statusCode, payload) {
  const out = createResponseAdapter(res);
  return out.status(statusCode).json(payload);
}

export async function dispatchApiRequest(req, res) {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    const out = createResponseAdapter(res);
    return out.status(204).end();
  }

  const requestUrl = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const route = apiRoutes.find((item) => item.path === requestUrl.pathname);

  if (!route) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  try {
    const mod = await import(route.module);
    const handler = mod.default;
    if (typeof handler !== 'function') throw new Error(`Route ${route.path} does not export a default handler`);

    req.query = { ...(req.query || {}), ...Object.fromEntries(requestUrl.searchParams.entries()) };
    if (route.action && !req.query.action) req.query.action = route.action;
    req.body = await readBody(req);

    return await handler(req, createResponseAdapter(res));
  } catch (error) {
    console.error(`[api] ${requestUrl.pathname} failed`, error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify({ error: error?.message || 'Internal server error' }));
  }
}
