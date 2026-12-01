'use strict';

// Vercel supplies this header at its edge. Never use a query/body IP or a
// client-selected forwarding header as a fallback, or trust this off Vercel.
const ALLOWED_IPV4 = new Set(['202.28.179.24']);

module.exports = function ivNetworkAccess(request, response) {
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('CDN-Cache-Control', 'no-store');
    response.setHeader('Vercel-CDN-Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        return response.status(405).json({ allowed: false });
    }
    const header = request.headers?.['x-vercel-forwarded-for'];
    const address = typeof header === 'string' ? header.trim().replace(/^::ffff:/i, '') : '';
    const allowed = process.env.VERCEL === '1' && ALLOWED_IPV4.has(address);
    // No visitor IP, credentials or tokens are returned or logged here.
    return response.status(200).json({ allowed });
};
