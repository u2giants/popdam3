import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { getDefaultResultOrder, setDefaultResultOrder } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fetch as undiciFetch } from "undici";
import { createMetaDispatcher } from "./meta-connection.js";

async function listen(server: Server, host: string, port = 0): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, ipv6Only: true }, resolve);
  });
  return (server.address() as AddressInfo).port;
}

async function close(server: Server): Promise<void> {
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
}

test("Meta prefers IPv6 while ordinary worker requests keep their DNS order", async () => {
  const originalOrder = getDefaultResultOrder();
  const ipv6 = createServer((_request, response) => response.end("IPv6"));
  const ipv4 = createServer((_request, response) => response.end("IPv4"));
  const dispatcher = createMetaDispatcher();
  try {
    setDefaultResultOrder("ipv4first");
    const port = await listen(ipv6, "::1");
    await listen(ipv4, "127.0.0.1", port);
    const url = `http://localhost:${port}`;
    assert.equal(await (await fetch(url)).text(), "IPv4");
    const options = { dispatcher, signal: AbortSignal.timeout(2000) };
    assert.equal(await (await undiciFetch(url, options)).text(), "IPv6");
    assert.equal(getDefaultResultOrder(), "ipv4first");
    assert.equal(await (await fetch(url)).text(), "IPv4");
  } finally {
    setDefaultResultOrder(originalOrder);
    await dispatcher.close();
    await Promise.all([close(ipv6), close(ipv4)]);
  }
});

test("Meta retains IPv4 connection fallback when IPv6 cannot connect", async () => {
  const ipv4 = createServer((_request, response) => response.end("IPv4 fallback"));
  const dispatcher = createMetaDispatcher();
  try {
    const port = await listen(ipv4, "127.0.0.1");
    const options = { dispatcher, signal: AbortSignal.timeout(2000) };
    assert.equal(await (await undiciFetch(`http://localhost:${port}`, options)).text(), "IPv4 fallback");
  } finally {
    await dispatcher.close();
    await close(ipv4);
  }
});

test("Meta dispatcher works with undici fetch over IPv6-first lookup", async () => {
  const originalOrder = getDefaultResultOrder();
  const ipv6 = createServer((_request, response) => response.end("IPv6"));
  const ipv4 = createServer((_request, response) => response.end("IPv4"));
  const dispatcher = createMetaDispatcher();
  try {
    setDefaultResultOrder("ipv4first");
    const port = await listen(ipv6, "::1");
    await listen(ipv4, "127.0.0.1", port);
    const url = `http://localhost:${port}`;
    const options = { dispatcher, signal: AbortSignal.timeout(2000) };
    assert.equal(await (await undiciFetch(url, options)).text(), "IPv6");
    await close(ipv6);
    assert.equal(await (await undiciFetch(url, options)).text(), "IPv4");
  } finally {
    setDefaultResultOrder(originalOrder);
    await dispatcher.close();
    await Promise.all([close(ipv6), close(ipv4)]);
  }
});

test("meta dispatcher rejects an invalid certificate", async () => {
  // Made for this run only, so no key is kept in the repository.
  const dir = mkdtempSync(join(tmpdir(), "meta-cert-"));
  const [keyFile, certFile] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", keyFile, "-out", certFile],
  { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1", MSYS2_ARG_CONV_EXCL: "*" } });
  let requests = 0;
  const server = createHttpsServer(
    { key: readFileSync(keyFile), cert: readFileSync(certFile) },
    (_request, response) => { requests++; response.end("reached"); },
  );
  const dispatcher = createMetaDispatcher();
  try {
    const port = await listen(server, "::1");
    await assert.rejects(
      undiciFetch(`https://localhost:${port}`, { dispatcher, signal: AbortSignal.timeout(5000) }),
      (error: Error) => (error.cause as { code?: string }).code === "DEPTH_ZERO_SELF_SIGNED_CERT",
    );
    assert.equal(requests, 0);
  } finally {
    await dispatcher.close();
    await close(server);
    rmSync(dir, { recursive: true, force: true });
  }
});
