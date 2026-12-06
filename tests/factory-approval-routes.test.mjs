import assert from "node:assert/strict";
import test from "node:test";

import { handleClaimFactoryApprovalForms, handleCompleteFactoryApprovalForm } from "../supabase/functions/agent-api/factory-approval.ts";

function deps(client) {
  return {
    serviceClient: () => client,
    json: data => Response.json(data),
    err: (error, status) => Response.json({ error }, { status }),
  };
}

test("a signing exception leaves the next form deliverable", async () => {
  const rows = ["missing", "valid"].map(id => ({ id, program: "disney", storage_path: id }));
  const client = {
    schema: () => ({ rpc: async () => ({ data: rows }) }),
    storage: { from: () => ({ createSignedUrl: async path => {
      if (path === "missing") throw new Error("storage unavailable");
      return { data: { signedUrl: "signed" } };
    } }) },
  };
  const response = await handleClaimFactoryApprovalForms({}, "worker", "windows-render", deps(client));
  assert.deepEqual((await response.json()).forms.map(form => form.id), ["valid"]);
});

test("completion passes bounded text and aliases to the database", async () => {
  let saved;
  const client = { schema: () => ({ rpc: async (_name, args) => { saved = args; return {}; } }) };
  const response = await handleCompleteFactoryApprovalForm({
    form_id: "form", ocr_text: "x".repeat(200001), aliases: [" ", " Alias ", "alias"],
  }, "worker", "windows-render", deps(client));
  assert.equal(response.status, 200);
  assert.equal(saved.p_ocr_text.length, 200000);
  assert.deepEqual(saved.p_aliases, ["Alias"]);
});
