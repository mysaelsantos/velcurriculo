import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';
import type { VercelRequest, VercelResponse } from '../http/vercelTypes.js';

type LocalApiRoute = {
  filePath: string;
  query: Record<string, string | string[] | undefined>;
};

type VercelRewrite = {
  source: string;
  destination: string;
};

type CompiledRewrite = VercelRewrite & {
  paramNames: string[];
  pattern: RegExp;
};

type VercelConfig = {
  rewrites?: VercelRewrite[];
};

export const LOCAL_API_MAX_BODY_BYTES = Math.floor(4.5 * 1024 * 1024);

const appendQueryValue = (
  query: Record<string, string | string[] | undefined>,
  key: string,
  value: string,
) => {
  const current = query[key];
  if (Array.isArray(current)) {
    query[key] = [...current, value];
  } else if (current !== undefined) {
    query[key] = [current, value];
  } else {
    query[key] = value;
  }
};

const queryFromSearchParams = (searchParams: URLSearchParams) => {
  const query: Record<string, string | string[] | undefined> = {};
  searchParams.forEach((value, key) => appendQueryValue(query, key, value));
  return query;
};

const getApiFilePath = (root: string, pathname: string) => {
  const relativeApiPath = pathname.replace(/^\/api\//, '');
  if (!relativeApiPath) return '';

  const apiRoot = path.resolve(root, 'api');
  const filePath = path.resolve(apiRoot, `${relativeApiPath}.ts`);
  const normalizedApiRoot = `${apiRoot.toLowerCase()}${path.sep}`;
  const normalizedFilePath = filePath.toLowerCase();

  if (!normalizedFilePath.startsWith(normalizedApiRoot)) return '';
  return filePath;
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const safeDecodeURIComponent = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const compileRewrite = (rewrite: VercelRewrite): CompiledRewrite | null => {
  if (!rewrite.destination.startsWith('/api/')) return null;

  const paramNames: string[] = [];
  const patternSource = rewrite.source
    .split('/')
    .map((segment) => {
      if (!segment) return '';
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }

      return escapeRegex(segment);
    })
    .join('/');

  return {
    ...rewrite,
    paramNames,
    pattern: new RegExp(`^${patternSource}$`),
  };
};

const readApiRewrites = (root: string) => {
  const vercelConfigPath = path.join(root, 'vercel.json');
  if (!fs.existsSync(vercelConfigPath)) return [];

  try {
    const config = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8')) as VercelConfig;
    return (Array.isArray(config.rewrites) ? config.rewrites : [])
      .map(compileRewrite)
      .filter((rewrite): rewrite is CompiledRewrite => Boolean(rewrite));
  } catch {
    return [];
  }
};

const getDestinationWithParams = (rewrite: CompiledRewrite, match: RegExpExecArray) => {
  const params = rewrite.paramNames.reduce<Record<string, string>>((accumulator, name, index) => {
    accumulator[name] = safeDecodeURIComponent(match[index + 1] || '');
    return accumulator;
  }, {});

  return rewrite.destination.replace(/:([A-Za-z0-9_]+)/g, (_placeholder, key: string) => (
    encodeURIComponent(params[key] || '')
  ));
};

const resolveRewriteRoute = (
  root: string,
  rewrites: CompiledRewrite[],
  pathname: string,
  originalQuery: Record<string, string | string[] | undefined>,
): LocalApiRoute | null => {
  for (const rewrite of rewrites) {
    const match = rewrite.pattern.exec(pathname);
    if (!match) continue;

    const destinationUrl = new URL(getDestinationWithParams(rewrite, match), 'http://localhost');
    const filePath = getApiFilePath(root, destinationUrl.pathname);
    if (!filePath || !fs.existsSync(filePath)) return null;

    return {
      filePath,
      query: {
        ...originalQuery,
        ...queryFromSearchParams(destinationUrl.searchParams),
      },
    };
  }

  return null;
};

export const resolveLocalApiRoute = (root: string, rawUrl: string): LocalApiRoute | null => {
  let url: URL;
  try {
    url = new URL(rawUrl, 'http://localhost');
  } catch {
    return null;
  }

  const pathname = url.pathname.replace(/\/$/, '');
  const query = queryFromSearchParams(url.searchParams);
  const rewrittenRoute = resolveRewriteRoute(root, readApiRewrites(root), pathname, query);
  if (rewrittenRoute) return rewrittenRoute;

  const directApiFile = getApiFilePath(root, pathname);
  if (!directApiFile || !fs.existsSync(directApiFile)) return null;

  return { filePath: directApiFile, query };
};

const readRequestBody = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let byteLength = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.byteLength;
    if (byteLength > LOCAL_API_MAX_BODY_BYTES) throw new Error('LOCAL_API_BODY_TOO_LARGE');
    chunks.push(buffer);
  }

  if (chunks.length === 0) return undefined;

  const rawBody = Buffer.concat(chunks).toString('utf8');
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) return rawBody;
  if (!rawBody.trim()) return undefined;

  try {
    return JSON.parse(rawBody);
  } catch {
    throw new Error('LOCAL_API_INVALID_JSON');
  }
};

const attachVercelResponseHelpers = (res: ServerResponse): VercelResponse => {
  const vercelRes = res as VercelResponse;

  vercelRes.status = (code: number) => {
    vercelRes.statusCode = code;
    return vercelRes;
  };

  vercelRes.json = (body: unknown) => {
    if (!vercelRes.headersSent) {
      vercelRes.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    vercelRes.end(JSON.stringify(body));
  };

  vercelRes.send = (body: unknown) => {
    if (typeof body === 'string' || Buffer.isBuffer(body)) {
      vercelRes.end(body);
      return;
    }

    vercelRes.json(body);
  };

  return vercelRes;
};

const sendLocalApiError = (res: ServerResponse, statusCode: number, message: string) => {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ message }));
};

const firstHeaderValue = (value: string | string[] | undefined) => (
  Array.isArray(value) ? value[0] : value
);

const ensureForwardedHeaders = (req: IncomingMessage) => {
  const host = firstHeaderValue(req.headers.host);
  if (host && !req.headers['x-forwarded-host']) {
    req.headers['x-forwarded-host'] = host;
  }

  if (!req.headers['x-forwarded-proto']) {
    const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?$/i.test(host || '');
    req.headers['x-forwarded-proto'] = isLocalHost ? 'http' : 'https';
  }
};

const handleLocalApiRequest = async (
  server: ViteDevServer,
  root: string,
  req: IncomingMessage,
  res: ServerResponse,
) => {
  const route = resolveLocalApiRoute(root, req.url || '');
  if (!route) {
    sendLocalApiError(res, 404, 'API route not found in local dev server.');
    return;
  }

  try {
    const body = await readRequestBody(req);
    const module = await server.ssrLoadModule(route.filePath);
    const handler = module.default;

    if (typeof handler !== 'function') {
      sendLocalApiError(res, 500, 'API handler invalid in local dev server.');
      return;
    }

    const vercelReq = req as VercelRequest;
    ensureForwardedHeaders(vercelReq);
    vercelReq.body = body;
    vercelReq.query = route.query;

    await handler(vercelReq, attachVercelResponseHelpers(res));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'LOCAL_API_ERROR';

    if (message === 'LOCAL_API_BODY_TOO_LARGE') {
      sendLocalApiError(res, 413, 'Payload muito grande para a API local.');
      return;
    }

    if (message === 'LOCAL_API_INVALID_JSON') {
      sendLocalApiError(res, 400, 'JSON invalido na requisicao local.');
      return;
    }

    server.config.logger.error(`[local-api] ${message}`);
    sendLocalApiError(res, 500, 'Erro ao executar a API local.');
  }
};

export const localVercelApiPlugin = (): Plugin => ({
  name: 'vel-local-vercel-api',
  apply: 'serve',
  configureServer(server) {
    const root = server.config.root || process.cwd();

    server.middlewares.use(async (req, res, next) => {
      let pathname = '';
      try {
        pathname = new URL(req.url || '/', 'http://localhost').pathname;
      } catch {
        sendLocalApiError(res, 400, 'URL invalida na requisicao local.');
        return;
      }

      if (!pathname.startsWith('/api/') && !/^\/vagas(?:\/|$)/.test(pathname) && !/^\/sitemap(?:-paginas|-vagas)?\.xml$/.test(pathname)) {
        next();
        return;
      }

      await handleLocalApiRequest(server, root, req, res);
    });
  },
});
