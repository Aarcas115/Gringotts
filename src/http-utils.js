export function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  };
}

export function sendJson(res, status, body, extraHeaders = {}) {
  const headers = {
    ...securityHeaders(),
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

export function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const fail = (status, message) => {
      const err = new Error(message);
      err.status = status;
      reject(err);
    };

    // Reject early when the client announces a body that is too big.
    const declared = Number.parseInt(req.headers?.['content-length'] ?? '', 10);
    if (Number.isInteger(declared) && declared > maxBytes) {
      fail(413, 'payload too large');
      return;
    }

    const chunks = [];
    let total = 0;
    let done = false;

    req.on('data', (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        done = true;
        chunks.length = 0;
        fail(413, 'payload too large');
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (done) return;
      done = true;
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        fail(400, 'invalid JSON');
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        fail(400, 'JSON body must be an object');
        return;
      }
      resolve(parsed);
    });

    req.on('error', (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

export function getBearerToken(req) {
  let header = req?.headers?.authorization;
  if (Array.isArray(header)) header = header[0];
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}
