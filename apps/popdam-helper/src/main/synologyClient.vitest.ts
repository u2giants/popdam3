import { expect, it, vi } from "vitest";
import { createServer } from "http";
import type { AddressInfo } from "net";

vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./credentials", () => ({ loadToken: () => null, storeToken: vi.fn(), deleteToken: vi.fn() }));

import { login } from "./synologyClient";

const PASSWORD = "p&ss=wörd %1";

it("sends the password in the body, never in the address", async () => {
  const seen: { url: string; body: URLSearchParams }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push({ url: req.url!, body: new URLSearchParams(body) });
    res.end('{"success":true,"data":{"sid":"a-session"}}');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = String((server.address() as AddressInfo).port);
    await expect(login({ url: "http://127.0.0.1", port, username: "someone", password: PASSWORD })).resolves.toBe("a-session");
    expect(seen.map((s) => s.url)).toEqual(["/webapi/auth.cgi"]);
    expect(seen[0].body.get("passwd")).toBe(PASSWORD);
  } finally {
    server.close();
  }
});

it("does not repeat the password when the address is wrong", async () => {
  const error: Error = await login({ url: "", port: "5001", username: "someone", password: PASSWORD }).then(
    () => { throw new Error("signed in"); },
    (e) => e,
  );
  expect(error.message).toContain("auth.cgi");
  expect(error.message).not.toContain("p&ss");
  expect(error.message).not.toContain(encodeURIComponent(PASSWORD));
});
