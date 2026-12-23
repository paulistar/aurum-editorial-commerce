import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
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

  it('serves / with security headers and CSP-Report-Only', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('strict-transport-security'));
    assert.ok(res.headers.get('permissions-policy'));
    assert.match(res.headers.get('content-security-policy-report-only') || '', /default-src 'self'/);
    assert.doesNotMatch(res.headers.get('content-security-policy-report-only') || '', /fonts\.googleapis\.com/);

    const html = await res.text();
    assert.match(html, /Maison Aurum/);
    assert.match(html, /aurum:journey/);
    assert.match(html, /application\/ld\+json/);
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

  it('blocks encoded and raw path traversal attempts', async () => {
    const res = await fetch(`${baseUrl}/%2e%2e/%2e%2e/package.json`);
    assert.equal(res.status, 404);

    const rawStatus = await new Promise((resolve, reject) => {
      const req = http.request(`${baseUrl}/../../package.json`, { method: 'GET' }, (r) => {
        r.resume();
        r.on('end', () => resolve(r.statusCode));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(rawStatus, 404);
  });

  it('rejects oversized POST /api/telemetry payloads with 413', async () => {
    const huge = 'x'.repeat(20 * 1024);
    const res = await fetch(`${baseUrl}/api/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: huge,
    });
    assert.equal(res.status, 413);
  });
});
