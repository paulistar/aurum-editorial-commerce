import http from 'node:http';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = join(ROOT_DIR, 'dist');
const MAX_TELEMETRY_BYTES = 16 * 1024;

const DEFAULT_CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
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
  let rel;
  try {
    rel = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  } catch {
    return null;
  }
  if (rel.startsWith('..')) return null;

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

function applySecurityHeaders(res, cspReportOnly) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy-Report-Only', cspReportOnly);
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

  const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (rangeMatch) {
    const start = rangeMatch[1] ? Number(rangeMatch[1]) : Math.max(0, st.size - Number(rangeMatch[2]));
    const end = rangeMatch[1] && rangeMatch[2] ? Math.min(Number(rangeMatch[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${st.size}`);
      return res.end();
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
    res.setHeader('Content-Length', end - start + 1);
    if (req.method === 'HEAD') return res.end();
    const rangeStream = createReadStream(fullPath, { start, end });
    rangeStream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
    return rangeStream.pipe(res);
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', st.size);
  if (req.method === 'HEAD') return res.end();
  const fileStream = createReadStream(fullPath);
  fileStream.on('error', () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  return fileStream.pipe(res);
}

export function createAurumServer(options = {}) {
  const distDir = options.distDir || DEFAULT_DIST_DIR;
  const cspReportOnly = options.cspReportOnly || process.env.AURUM_CSP_REPORT_ONLY || DEFAULT_CSP_REPORT_ONLY;

  return http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const isRead = req.method === 'GET' || req.method === 'HEAD';

    applySecurityHeaders(res, cspReportOnly);

    if (isRead && reqPath === '/healthz') {
      return sendJson(req, res, 200, { status: 'ok', service: 'aurum-editorial-commerce' });
    }

    if (req.method === 'POST' && reqPath === '/api/telemetry') {
      // Drain anonymous aurum:journey payload with a 16 KB cap and zero PII storage
      let totalBytes = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_TELEMETRY_BYTES && !aborted) {
          aborted = true;
          res.statusCode = 413;
          res.setHeader('Cache-Control', 'no-store');
          res.end('Payload Too Large');
          req.destroy();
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
