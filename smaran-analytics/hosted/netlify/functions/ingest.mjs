import { json } from '../lib/shared.mjs';

/**
 * App usage events: no longer accepted (owner's order, 2026-10-10).
 *
 * Every sign-in in the app used to post an install id, the platform and the
 * person's email address and name here, and this function stored them.
 * SMARAN 1.0.86 and later send nothing; older installs still try, and are
 * refused here so nothing more is recorded. Nothing is read from the request
 * and nothing is stored.
 *
 * The website's own visit counter (hit.mjs) is separate and unchanged.
 */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-ingest-key',
  'access-control-max-age': '86400',
};

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }
  return json({ detail: 'SMARAN no longer collects usage data. Nothing was recorded.' }, 410, CORS);
};

export const config = { path: '/ingest' };
