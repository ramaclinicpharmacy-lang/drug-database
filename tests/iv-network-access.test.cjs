const { test } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/iv-network-access.js');

function request(headers, { vercel = '1', method = 'GET', query, body } = {}) {
    const previous = process.env.VERCEL;
    if (vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = vercel;
    const response = { headers: {}, statusCode: null, body: null,
        setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; } };
    try { handler({ method, headers, query, body }, response); }
    finally { if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; }
    return response;
}

test('network access matches only the exact approved Vercel client address', () => {
    for (const address of ['202.28.179.24', '::ffff:202.28.179.24']) {
        assert.deepEqual(request({ 'x-vercel-forwarded-for': address }).body, { allowed: true });
    }
    for (const address of ['202.28.179.23', '202.28.179.25', '202.28.179.240', '10.6.130.1', '::1', '', null,
        '202.28.179.24, 198.51.100.1', ['202.28.179.24'], 'https://202.28.179.24', '202.28.179.24:443']) {
        assert.deepEqual(request({ 'x-vercel-forwarded-for': address }).body, { allowed: false });
    }
});

test('network access ignores caller IP parameters and alternative forwarding headers and fails closed off Vercel', () => {
    const headers = { 'x-forwarded-for': '202.28.179.24', 'x-real-ip': '202.28.179.24', 'cf-connecting-ip': '202.28.179.24' };
    assert.deepEqual(request(headers, { query: { ip: '202.28.179.24' }, body: { ip: '202.28.179.24' } }).body, { allowed: false });
    assert.deepEqual(request({ ...headers, 'x-vercel-forwarded-for': '198.51.100.1' }).body, { allowed: false });
    assert.deepEqual(request({ 'x-vercel-forwarded-for': '202.28.179.24' }, { vercel: '0' }).body, { allowed: false });
});

test('network responses cannot be reused by a shared cache and expose no IP or credential data', () => {
    const allowed = request({ 'x-vercel-forwarded-for': '202.28.179.24' });
    const denied = request({ 'x-vercel-forwarded-for': '198.51.100.1' });
    for (const response of [allowed, denied]) {
        assert.equal(response.statusCode, 200);
        assert.match(response.headers['cache-control'], /private, no-store/);
        assert.equal(response.headers['cdn-cache-control'], 'no-store');
        assert.equal(response.headers['vercel-cdn-cache-control'], 'no-store');
        assert.deepEqual(Object.keys(response.body), ['allowed']);
    }
    assert.equal(allowed.body.allowed, true); assert.equal(denied.body.allowed, false);
});

test('network access only accepts GET', () => {
    for (const method of ['POST', 'PUT', 'OPTIONS', 'HEAD']) {
        const response = request({ 'x-vercel-forwarded-for': '202.28.179.24' }, { method });
        assert.equal(response.statusCode, 405); assert.equal(response.headers.allow, 'GET');
        assert.deepEqual(response.body, { allowed: false });
    }
});
