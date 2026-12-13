const http = require("node:http");
const { isIP } = require("node:net");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const root = __dirname;
const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 8000);
const apiPrefix = "/api/virustotal";
const macLookupPrefix = "/api/maclookup";
const portScanPrefix = "/api/portscan";
const maxRequestBytes = 34 * 1024 * 1024;
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/mac-prefixes.json", ["mac-prefixes.json", "application/json; charset=utf-8"]],
]);

function respondJson(response, status, message) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify({ error: { message } }));
}

async function proxyMacLookup(request, response, pathname) {
  const origin = request.headers.origin;
  if (origin) {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
    if (originHost !== request.headers.host) {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
  }

  if (request.method !== "GET") {
    respondJson(response, 405, "Method not allowed.");
    return;
  }

  let mac;
  try {
    mac = decodeURIComponent(pathname.slice(macLookupPrefix.length + 1)).replace(/[:.\s-]/g, "");
  } catch {
    respondJson(response, 400, "Invalid MAC address.");
    return;
  }
  if (!/^[a-f\d]{12}$/i.test(mac)) {
    respondJson(response, 400, "Enter all 12 hexadecimal digits of a MAC address.");
    return;
  }

  try {
    const upstream = await fetch(`https://api.maclookup.app/v2/macs/${mac}?format=json`, {
      signal: AbortSignal.timeout(15_000),
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    const headers = {
      "content-type": upstream.headers.get("content-type") || "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    for (const name of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"]) {
      const value = upstream.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    response.writeHead(upstream.status, headers);
    response.end(body);
  } catch (error) {
    respondJson(response, 502, `Could not reach the lookup service: ${error.message}`);
  }
}

async function proxyPortScan(request, response, pathname) {
  const origin = request.headers.origin;
  if (origin) {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
    if (originHost !== request.headers.host) {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
  }

  const match = pathname.match(/^\/api\/portscan\/v1\/(fast|deep)$/);
  if (!match || !["GET", "POST"].includes(request.method)) {
    respondJson(response, 404, "Unsupported port scan endpoint.");
    return;
  }
  if (request.method === "POST") request.resume();

  try {
    const upstream = await fetch(`https://api.portscan.com/v1/${match[1]}`, {
      method: request.method,
      signal: AbortSignal.timeout(15_000),
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    const headers = {
      "content-type": upstream.headers.get("content-type") || "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    for (const name of ["retry-after", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "x-scan-duration-ms"]) {
      const value = upstream.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    response.writeHead(upstream.status, headers);
    response.end(body);
  } catch (error) {
    respondJson(response, 502, `Could not reach the port scan service: ${error.message}`);
  }
}

function resolveVirusTotalPath(method, pathname) {
  if (!pathname.startsWith(`${apiPrefix}/`)) return null;

  let segments;
  try {
    segments = pathname.slice(apiPrefix.length + 1).split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  if (segments.some((segment) => !segment || segment.includes("/") || segment.includes("\\"))) return null;

  const [resource, indicator] = segments;
  if (method === "POST" && segments.length === 1 && resource === "files") return "/files";
  if (method === "POST" && segments.length === 1 && resource === "urls") return "/urls";

  if (method !== "GET" || segments.length !== 2) return null;
  if (resource === "files" && /^(?:[a-f\d]{32}|[a-f\d]{40}|[a-f\d]{64})$/i.test(indicator)) {
    return `/files/${indicator}`;
  }
  if (resource === "urls" && /^[a-z\d_-]+$/i.test(indicator)) return `/urls/${indicator}`;
  if (resource === "domains" && /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(indicator)) {
    return `/domains/${indicator}`;
  }
  if (resource === "ip_addresses" && isIP(indicator)) return `/ip_addresses/${encodeURIComponent(indicator)}`;
  return null;
}

async function readRequestBody(request, maxBytes = maxRequestBytes) {
  const sizeLabel = maxBytes === maxRequestBytes ? "34 MiB" : `${Math.floor(maxBytes / 1024)} KiB`;
  const contentLength = Number(request.headers["content-length"] || 0);
  if (contentLength > maxBytes) {
    request.resume();
    throw Object.assign(new Error(`Request body exceeds the ${sizeLabel} proxy limit.`), { status: 413 });
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) {
      request.resume();
      throw Object.assign(new Error(`Request body exceeds the ${sizeLabel} proxy limit.`), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

async function proxyVirusTotal(request, response, pathname) {
  const origin = request.headers.origin;
  if (origin) {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
    if (originHost !== request.headers.host) {
      respondJson(response, 403, "Cross-origin requests are not allowed.");
      return;
    }
  }

  const targetPath = resolveVirusTotalPath(request.method, pathname);
  if (!targetPath) {
    respondJson(response, 404, "Unsupported analysis endpoint.");
    return;
  }

  const apiKey = request.headers["x-apikey"];
  if (typeof apiKey !== "string" || !apiKey.trim() || apiKey.length > 256) {
    respondJson(response, 401, "Enter a valid API key.");
    return;
  }

  const headers = { "x-apikey": apiKey.trim() };
  let body;
  if (request.method === "POST") {
    const contentType = request.headers["content-type"] || "";
    const expectedContentType = targetPath === "/files" ? /^multipart\/form-data;/i : /^application\/x-www-form-urlencoded(?:;|$)/i;
    if (!expectedContentType.test(contentType)) {
      respondJson(response, 415, "Unsupported request content type.");
      return;
    }
    headers["content-type"] = contentType;
    try {
      body = await readRequestBody(request);
    } catch (error) {
      respondJson(response, error.status || 400, error.message);
      return;
    }
  }

  try {
    const upstream = await fetch(`https://www.virustotal.com/api/v3${targetPath}`, {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(120_000),
    });
    const responseBody = Buffer.from(await upstream.arrayBuffer());
    response.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") || "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(responseBody);
  } catch (error) {
    respondJson(response, 502, `Could not reach the analysis service: ${error.message}`);
  }
}

const server = http.createServer(async (request, response) => {
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  } catch {
    respondJson(response, 400, "Invalid request URL.");
    return;
  }

  if (url.pathname === macLookupPrefix || url.pathname.startsWith(`${macLookupPrefix}/`)) {
    await proxyMacLookup(request, response, url.pathname);
    return;
  }

  if (url.pathname === portScanPrefix || url.pathname.startsWith(`${portScanPrefix}/`)) {
    await proxyPortScan(request, response, url.pathname);
    return;
  }

  if (url.pathname.startsWith(apiPrefix)) {
    await proxyVirusTotal(request, response, url.pathname);
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    respondJson(response, 405, "Method not allowed.");
    return;
  }

  const file = staticFiles.get(url.pathname);
  if (!file) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  try {
    const content = await readFile(path.join(root, file[0]));
    response.writeHead(200, {
      "content-type": file[1],
      "content-length": content.length,
      "x-content-type-options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    respondJson(response, 500, `Could not read the requested page: ${error.message}`);
  }
});

server.listen(port, host, () => {
  console.log(`MACDEV is available at http://localhost:${port}`);
});
