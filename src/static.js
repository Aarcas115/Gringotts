import fs from 'node:fs';
import path from 'node:path';
import { securityHeaders, sendJson } from './http-utils.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

export function resolveStaticPath(rootDir, urlPath) {
  if (typeof rootDir !== 'string' || rootDir.length === 0) return null;
  if (typeof urlPath !== 'string') return null;
  if (urlPath.includes('\0')) return null;
  if (urlPath.includes('\\')) return null;

  let rawPath = urlPath;
  const queryIndex = rawPath.indexOf('?');
  if (queryIndex !== -1) rawPath = rawPath.slice(0, queryIndex);
  const fragmentIndex = rawPath.indexOf('#');
  if (fragmentIndex !== -1) rawPath = rawPath.slice(0, fragmentIndex);

  if (rawPath.includes('\0') || rawPath.includes('\\')) return null;

  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) return null;
  if (decoded.includes('\\')) return null;
  if (/^[a-zA-Z]:/.test(decoded) || /^\/[a-zA-Z]:/.test(decoded)) return null;
  if (decoded.startsWith('//')) return null;

  const root = path.resolve(rootDir);

  if (decoded === '' || decoded === '/') {
    return path.join(root, 'index.html');
  }

  const segments = decoded.split('/');
  if (segments.some((segment) => segment === '..')) return null;
  if (segments.some((segment) => /^[a-zA-Z]:$/.test(segment))) return null;

  const filtered = segments.filter(
    (segment) => segment !== '' && segment !== '.',
  );
  if (filtered.some((segment) => segment.startsWith('.'))) return null;
  if (filtered.length === 0) {
    return path.join(root, 'index.html');
  }

  const resolved = path.resolve(root, ...filtered);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  if (resolved === root) return path.join(root, 'index.html');
  return resolved;
}

function sendNotFound(req, res, method) {
  if (method === 'HEAD') {
    res.writeHead(404, {
      ...securityHeaders(),
      'Content-Type': 'application/json',
    });
    res.end();
    return;
  }
  sendJson(res, 404, { error: 'not found' });
}

export function serveStatic(req, res, rootDir) {
  const method = req.method || 'GET';

  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(res, 405, { error: 'method not allowed' }, { Allow: 'GET, HEAD' });
    return;
  }

  const filePath = resolveStaticPath(rootDir, req.url || '/');
  if (!filePath) {
    sendNotFound(req, res, method);
    return;
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendNotFound(req, res, method);
    return;
  }

  if (!stat.isFile()) {
    sendNotFound(req, res, method);
    return;
  }

  let data;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    sendNotFound(req, res, method);
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    ...securityHeaders(),
    'Content-Type': contentType,
    'Content-Length': data.length,
    'Cache-Control': 'no-cache',
  });

  if (method === 'HEAD') {
    res.end();
  } else {
    res.end(data);
  }
}
