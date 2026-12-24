import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fc from 'fast-check';
import { createAurumServer } from '../server.mjs';

let server;
let baseUrl;

describe('Aurum Production HTTP Server', () => {
  before(async () => {
    server = createAurumServer();
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('configures explicit Slowloris and socket timeouts', () => {
    assert.ok(server.headersTimeout > 0 && server.headersTimeout <= 15000);
    assert.ok(server.requestTimeout > 0 && server.requestTimeout <= 15000);
    assert.ok(server.timeout > 0 && server.timeout <= 20000);
    assert.ok(server.keepAliveTimeout > 0 && server.keepAliveTimeout <= 5000);
  });

  it('serves / with security headers and enforcing Content-Security-Policy', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('strict-transport-security'));
    assert.ok(res.headers.get('permissions-policy'));

    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /form-action 'self'/);
    assert.doesNotMatch(csp, /fonts\.googleapis\.com/);
    assert.equal(res.headers.get('content-security-policy-report-only'), null);

    const html = await res.text();
    assert.match(html, /Maison Aurum/);
    assert.match(html, /aurum:journey/);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /<link rel="canonical"/);
    assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  });

  it('serves /llms.txt for AI crawler discovery', async () => {
    const res = await fetch(`${baseUrl}/llms.txt`);
    assert.equal(res.status, 200);
    const txt = await res.text();
    assert.match(txt, /Maison Aurum/);
  });

  it('serves /atelier clean URL', async () => {
    const res = await fetch(`${baseUrl}/atelier`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /The Atelier/);
  });

  it('responds 200 on /healthz with JSON status', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const json = await res.json();
    assert.equal(json.status, 'ok');
  });

  it('accepts anonymous POST /api/telemetry with 204 No Content', async () => {
    const res = await fetch(`${baseUrl}/api/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'catalog_filter', complication: 'Tourbillon' }),
    });
    assert.equal(res.status, 204);
  });

  it('returns 404 with no-store on unknown routes', async () => {
    const res = await fetch(`${baseUrl}/non-existent-route`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('blocks encoded and raw path traversal attempts including valid route aliases', async () => {
    const rawGet = (rawPath) => new Promise((resolve, reject) => {
      const url = new URL(baseUrl);
      const req = http.request({ host: url.hostname, port: url.port, path: rawPath, method: 'GET' }, (r) => {
        r.resume();
        r.on('end', () => resolve(r.statusCode));
      });
      req.on('error', reject);
      req.end();
    });

    assert.equal(await rawGet('/%2e%2e/%2e%2e/package.json'), 404);
    assert.equal(await rawGet('/%2e%2e/%2e%2e/atelier'), 404);
    assert.equal(await rawGet('/%2e%2e'), 404);
    assert.equal(await rawGet('/../../package.json'), 404);
  });

  it('rejects oversized POST /api/telemetry payloads cleanly with 413 (chunked and content-length)', async () => {
    const huge = 'x'.repeat(20 * 1024);
    const res = await fetch(`${baseUrl}/api/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: huge,
    });
    assert.equal(res.status, 413);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-type') || '', /text\/plain/);

    // Chunked transfer without Content-Length (1 MB total) must return 413 without ECONNRESET
    const chunkedStatus = await new Promise((resolve, reject) => {
      const req = http.request(`${baseUrl}/api/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
      }, (r) => {
        r.resume();
        r.on('end', () => resolve(r.statusCode));
      });
      req.on('error', reject);
      const chunk = Buffer.alloc(16384, 'a');
      for (let i = 0; i < 64; i += 1) {
        if (req.destroyed) break;
        req.write(chunk);
      }
      req.end();
    });
    assert.equal(chunkedStatus, 413);
  });

  it('enforces RFC 9110 Range syntax and sets Cache-Control: no-store on 416', async () => {
    // Invalid Range syntax must be ignored (200 OK)
    for (const invalidRange of ['bytes=-', 'bytes=-0', 'bytes=10-5', 'bytes=abc-def']) {
      const res = await fetch(`${baseUrl}/favicon.svg`, {
        headers: { Range: invalidRange },
      });
      assert.equal(res.status, 200, `Expected 200 for invalid Range: ${invalidRange}`);
    }

    // Out-of-bounds Range must return 416 with Cache-Control: no-store
    const res416 = await fetch(`${baseUrl}/favicon.svg`, {
      headers: { Range: 'bytes=9999999-' },
    });
    assert.equal(res416.status, 416);
    assert.equal(res416.headers.get('cache-control'), 'no-store');
    assert.match(res416.headers.get('content-range') || '', /^bytes \*\/\d+$/);

    // Valid Range must return 206 Partial Content
    const res206 = await fetch(`${baseUrl}/favicon.svg`, {
      headers: { Range: 'bytes=0-15' },
    });
    assert.equal(res206.status, 206);
    assert.match(res206.headers.get('content-range') || '', /^bytes 0-15\/\d+$/);
    const body = await res206.text();
    assert.equal(Buffer.byteLength(body), 16);
  });

  it('fuzzes path traversal and Range headers with fast-check', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('..', '%2e%2e', '%2E%2e', '.', '%2e', '%00', '\\', '%5c'),
        fc.constantFrom('atelier', 'package.json', 'server.mjs', 'index.html'),
        async (badSeg, target) => {
          const url = new URL(baseUrl);
          const status = await new Promise((resolve, reject) => {
            const req = http.request(
              { host: url.hostname, port: url.port, path: `/${badSeg}/${target}`, method: 'GET' },
              (r) => {
                r.resume();
                r.on('end', () => resolve(r.statusCode));
              }
            );
            req.on('error', reject);
            req.end();
          });
          assert.equal(status, 404);
        }
      ),
      { numRuns: 32 }
    );

    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 40 }).filter((s) => !/[\r\n\0]/.test(s)),
        async (arbitraryRange) => {
          const res = await fetch(`${baseUrl}/favicon.svg`, {
            headers: { Range: arbitraryRange },
          });
          assert.ok([200, 206, 416].includes(res.status));
          if (res.status === 416) {
            assert.equal(res.headers.get('cache-control'), 'no-store');
          }
        }
      ),
      { numRuns: 30 }
    );
  });
});
