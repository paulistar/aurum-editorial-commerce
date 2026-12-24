import http from 'node:http';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = join(ROOT_DIR, 'dist');
const MAX_TELEMETRY_BYTES = 16 * 1024;

const DEFAULT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveStaticFile(distDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/').filter(Boolean);
  if (segments.includes('..') || segments.includes('.')) return null;
  const rel = segments.join(sep);

  let resolvedDist;
  try {
    resolvedDist = realpathSync(resolve(distDir));
  } catch {
    return null;
  }
  const distPrefix = resolvedDist.endsWith(sep) ? resolvedDist : resolvedDist + sep;

  const candidates = rel === ''
    ? ['index.html']
    : [rel, `${rel}.html`, join(rel, 'index.html')];

  for (const candidate of candidates) {
    const fullPath = resolve(resolvedDist, candidate);
    if (fullPath !== resolvedDist && !fullPath.startsWith(distPrefix)) continue;
    try {
      const realFile = realpathSync(fullPath);
      if (!realFile.startsWith(distPrefix)) continue;
      const st = statSync(realFile);
      if (st.isFile()) return { fullPath: realFile, st };
    } catch {
      // continue checking next candidate
    }
  }
  return null;
}

function applySecurityHeaders(res, csp, cspReportOnly) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', csp);
  if (cspReportOnly) {
    res.setHeader('Content-Security-Policy-Report-Only', cspReportOnly);
  }
}

function sendJson(req, res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.setHeader('Cache-Control', 'no-store');
  res.end(req.method === 'HEAD' ? undefined : body);
}

function streamStaticFile(req, res, { fullPath, st }) {
  const ext = extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Last-Modified', st.mtime.toUTCString());

  if (/\.(svg|webp|png|jpe?g|woff2)$/i.test(ext)) {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  } else if (/\.(css|js)$/i.test(ext)) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }

  const rawRange = req.headers.range || '';
  const rangeMatch = /^bytes=(\d+-\d*|-\d+)$/.exec(rawRange);
  if (rangeMatch) {
    const [firstStr, lastStr] = rangeMatch[1].split('-');
    const isSuffix = firstStr === '';
    const suffixLen = isSuffix ? Number(lastStr) : 0;
    const hasExplicitLast = !isSuffix && lastStr !== '';
    const parsedStart = isSuffix ? Math.max(0, st.size - suffixLen) : Number(firstStr);
    const parsedEnd = hasExplicitLast ? Number(lastStr) : st.size - 1;
    const syntaxValid = isSuffix
      ? Number.isSafeInteger(suffixLen) && suffixLen > 0
      : Number.isSafeInteger(parsedStart) && (!hasExplicitLast || (Number.isSafeInteger(parsedEnd) && parsedStart <= parsedEnd));

    if (syntaxValid) {
      if (st.size === 0 || parsedStart >= st.size) {
        res.statusCode = 416;
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Range', `bytes */${st.size}`);
        return res.end();
      }
      const start = parsedStart;
      const end = Math.min(parsedEnd, st.size - 1);
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
      res.setHeader('Content-Length', end - start + 1);
      if (req.method === 'HEAD') return res.end();
      return pipeline(createReadStream(fullPath, { start, end }), res, (err) => {
        if (err && !res.headersSent) res.statusCode = 500;
        if (!res.writableEnded) res.end();
      });
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', st.size);
  if (req.method === 'HEAD') return res.end();
  return pipeline(createReadStream(fullPath), res, (err) => {
    if (err && !res.headersSent) res.statusCode = 500;
    if (!res.writableEnded) res.end();
  });
}

function rejectPayloadTooLarge(req, res) {
  req.resume();
  res.statusCode = 413;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'close');
  res.end('Payload Too Large');
  setTimeout(() => {
    if (!req.destroyed) req.destroy();
  }, 1000).unref();
}

export function createAurumServer(options = {}) {
  const distDir = options.distDir || DEFAULT_DIST_DIR;
  const csp = options.csp || process.env.AURUM_CSP || DEFAULT_CSP;
  const cspReportOnly = options.cspReportOnly || process.env.AURUM_CSP_REPORT_ONLY || '';

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const isRead = req.method === 'GET' || req.method === 'HEAD';

    applySecurityHeaders(res, csp, cspReportOnly);

    if (isRead && reqPath === '/healthz') {
      return sendJson(req, res, 200, { status: 'ok', service: 'aurum-editorial-commerce' });
    }

    if (req.method === 'POST' && reqPath === '/api/telemetry') {
      const contentLength = Number(req.headers['content-length']);
      if (Number.isFinite(contentLength) && contentLength > MAX_TELEMETRY_BYTES) {
        return rejectPayloadTooLarge(req, res);
      }

      // Drain anonymous aurum:journey payload with a 16 KB cap and zero PII storage
      let totalBytes = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_TELEMETRY_BYTES) {
          aborted = true;
          rejectPayloadTooLarge(req, res);
        }
      });
      req.on('error', () => {
        if (!res.headersSent) {
          res.statusCode = 400;
          res.end();
        }
      });
      req.on('end', () => {
        if (aborted) return;
        res.statusCode = 204;
        res.setHeader('Cache-Control', 'no-store');
        res.end();
      });
      return;
    }

    if (isRead) {
      const match = resolveStaticFile(distDir, reqPath);
      if (match) return streamStaticFile(req, res, match);
    }

    res.statusCode = 404;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(req.method === 'HEAD' ? undefined : 'Not Found');
  });

  server.keepAliveTimeout = 5000;
  server.headersTimeout = 15000;
  server.requestTimeout = 15000;
  server.timeout = 20000;
  return server;
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  const port = Number(process.env.PORT || 4322);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAurumServer();
  server.listen(port, host, () => {
    console.log(`Maison Aurum server listening at http://${host}:${port}`);
  });
}
