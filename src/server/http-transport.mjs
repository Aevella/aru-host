class HttpError extends Error {
  constructor(status, code, message, { issues = [], recovery = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.issues = issues;
    this.recovery = recovery;
  }
}

function sendJSON(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, { "content-length": "0", ...extraHeaders });
  res.end();
}

function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    function receive(chunk) {
      total += chunk.length;
      if (total > limit) {
        reject(new HttpError(413, "package.too_large", "body exceeds limit"));
        req.off("data", receive);
        chunks.length = 0;
        req.resume();
        return;
      }
      chunks.push(chunk);
    }
    req.on("data", receive);
    req.on("end", () => { if (total <= limit) resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

async function readJSONBody(req, limit) {
  const raw = await readRawBody(req, limit);
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "body.invalid_json", "body is not JSON");
  }
}

export { HttpError, sendJSON, sendEmpty, readRawBody, readJSONBody };
