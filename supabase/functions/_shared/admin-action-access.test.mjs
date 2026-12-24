import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DAM_USER_ACTIONS, requiredAuth } from "./admin-action-access.ts";

test("admin-api routes actions through the selected authentication level", () => {
  assert.equal(DAM_USER_ACTIONS.size, 11);
  for (const action of DAM_USER_ACTIONS) assert.equal(requiredAuth(action), "dam");
  assert.equal(requiredAuth("purge-old-assets"), "admin");
  assert.equal(requiredAuth("unknown-action"), "admin");

  const source = readFileSync(new URL("../admin-api/index.ts", import.meta.url), "utf8");
  assert.match(source, /import \{ requiredAuth \} from "\.\.\/_shared\/admin-action-access\.ts"/);
  assert.match(
    source,
    /const authResult = requiredAuth\(action\) === "dam" \? await authenticateDamUser\(req\) : await authenticateAdmin\(req\);/,
  );

  const authPosition = source.indexOf("const authResult = requiredAuth(action)");
  const dispatchPosition = source.indexOf("switch (action)");
  assert.ok(authPosition >= 0 && authPosition < dispatchPosition, "authentication must precede dispatch");
  assert.match(source.slice(authPosition, dispatchPosition), /if \(authResult instanceof Response\) return authResult;/);
});
