/**
 * Pairing a new agent with the one-time code an administrator made, and
 * refreshing the row of an agent that is paired already.
 */
import type { AgentType, PairReply, RegisterReply } from "../agent-contract.ts";
import { sha256Hex, toHex } from "../crypto.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import type { Database } from "../typed-client.ts";
import { optionalString, requireString } from "../validators.ts";
import { logAuth401 } from "./auth-log.ts";

type Tables = Database["public"]["Tables"];

// ── Route: register ─────────────────────────────────────────────────

// Security (#210): register is no longer an anonymous upsert. A new agent
// must obtain its key through the admin-issued pairing-code flow (`pair`).
// `register` only lets an already-registered agent (proven by its current
// x-agent-key) refresh its own row; it can never create a row, change its
// key, or take over another agent's name.
export async function handleRegister(
  body: Record<string, unknown>,
  signIn: () => Promise<{ agentId: string; agentName: string; agentType: string } | Response>,
) {
  const agentName = requireString(body, "agent_name");
  const agentType = requireString(body, "agent_type");

  if (!["bridge", "windows-render"].includes(agentType)) {
    return err("agent_type must be 'bridge' or 'windows-render'");
  }

  const auth = await signIn();
  if (auth instanceof Response) return auth;

  if (auth.agentType !== agentType) {
    return err("agent_type does not match the registered agent", 403);
  }

  const db = serviceClient();
  const update: Tables["agent_registrations"]["Update"] = { last_heartbeat: new Date().toISOString() };
  if (agentName !== auth.agentName) {
    const { data: clash, error: clashErr } = await db
      .from("agent_registrations")
      .select("id")
      .eq("agent_name", agentName)
      .maybeSingle();
    if (clashErr) return err(clashErr.message, 500);
    if (clash) return err("agent_name is already registered to another agent", 409);
    update.agent_name = agentName;
  }

  const { error } = await db
    .from("agent_registrations")
    .update(update)
    .eq("id", auth.agentId);

  if (error) return err(error.message, 500);
  return json<RegisterReply>({ ok: true, agent_id: auth.agentId });
}

// ── Route: pair (unified pairing code flow for bridge + windows) ────

export async function handlePair(body: Record<string, unknown>) {
  const pairingCode = requireString(body, "pairing_code");
  const agentName = optionalString(body, "agent_name") || "agent";

  const db = serviceClient();

  // Look up pairing code
  const { data: pairing, error: lookupErr } = await db
    .from("agent_pairings")
    .select("id, agent_type, agent_name, status, expires_at")
    .eq("pairing_code", pairingCode)
    .eq("status", "pending")
    .maybeSingle();

  if (lookupErr) return err("The pairing code could not be checked. Try again.", 500);
  if (!pairing) {
    logAuth401("invalid_pairing_code", "pair", body, {
      pairing_code_prefix: pairingCode.slice(0, 4),
      agent_name: agentName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Check expiry
  if (new Date(pairing.expires_at).getTime() < Date.now()) {
    // Mark as expired
    // The code is refused by its date, whether or not this is saved.
    const { error: expireErr } = await db.from("agent_pairings").update({ status: "expired" }).eq("id", pairing.id);
    if (expireErr) console.error("[pair] could not mark the code as expired:", expireErr.code);
    logAuth401("expired_pairing_code", "pair", body, {
      pairing_id: pairing.id,
      agent_name: agentName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Generate a permanent agent key
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  const rawKey = toHex(keyBytes);

  // Hash for DB storage
  const hashHex = await sha256Hex(rawKey);

  // Use the agent name from the pairing code or the request
  const finalName = agentName !== "agent" ? agentName : (pairing.agent_name || pairing.agent_type);

  // Security (#212): claim the code atomically BEFORE touching registrations.
  // Only one concurrent request can flip pending -> consumed.
  const { data: claimed, error: claimErr } = await db
    .from("agent_pairings")
    .update({ status: "consumed", consumed_at: new Date().toISOString() })
    .eq("id", pairing.id)
    .eq("status", "pending")
    .select("id");

  if (claimErr) return err("Failed to claim pairing code — please retry", 500);
  if (!claimed || claimed.length !== 1) {
    logAuth401("pairing_code_already_consumed", "pair", body, {
      pairing_id: pairing.id,
      agent_name: finalName,
    });
    return err("Invalid or expired pairing code", 401);
  }

  // Put the code back if registration fails, so a legit retry still works.
  const releaseClaim = () =>
    db.from("agent_pairings")
      .update({ status: "pending", consumed_at: null })
      .eq("id", pairing.id)
      .eq("status", "consumed")
      .is("agent_registration_id", null);

  // Never let a pairing code overwrite an agent of a different type. Codes are
  // admin-issued and single-use, so re-keying an existing agent of the SAME
  // type (the admin repair / re-pair flow) stays allowed, updated in place.
  const { data: existing, error: existErr } = await db
    .from("agent_registrations")
    .select("id, agent_type")
    .eq("agent_name", finalName)
    .maybeSingle();
  if (existErr) {
    await releaseClaim();
    return err(existErr.message, 500);
  }
  if (existing && existing.agent_type !== pairing.agent_type) {
    await releaseClaim();
    return err("agent_name is already registered to a different agent type", 409);
  }

  let agentData: { id: string };
  if (existing) {
    const { error: updErr } = await db
      .from("agent_registrations")
      .update({ agent_key_hash: hashHex, last_heartbeat: new Date().toISOString() })
      .eq("id", existing.id);
    if (updErr) {
      await releaseClaim();
      return err(updErr.message, 500);
    }
    agentData = { id: existing.id };
  } else {
    const { data: inserted, error: insErr } = await db
      .from("agent_registrations")
      .insert({
        agent_name: finalName,
        agent_type: pairing.agent_type,
        agent_key_hash: hashHex,
        last_heartbeat: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (insErr || !inserted) {
      await releaseClaim();
      return err(insErr?.message || "Failed to register agent", insErr?.code === "23505" ? 409 : 500);
    }
    agentData = inserted;
  }

  // Link the consumed code to the registration (audit; the claim is already done)
  const { error: linkErr } = await db
    .from("agent_pairings")
    .update({ consumed_by_agent_id: agentData.id, agent_registration_id: agentData.id })
    .eq("id", pairing.id);
  if (linkErr) console.error("[pair] could not link the code to its agent:", linkErr.code);

  return json<PairReply>({
    ok: true,
    agent_id: agentData.id,
    agent_key: rawKey,
    agent_type: pairing.agent_type as AgentType,
  });
}
