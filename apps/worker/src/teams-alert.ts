/**
 * Posts a Microsoft Teams alert when a central AI provider key is unavailable,
 * so a missing key is never a silent stop. One alert per provider+status per hour.
 */
import { config } from "./config.js";
import { logger } from "./logger.js";

const REPEAT_MS = 60 * 60 * 1000;
const lastSent = new Map<string, number>();

export function teamsAlertCard(title: string, text: string): unknown {
  return {
    type: "message",
    attachments: [{
      contentType: "application/vnd.microsoft.card.adaptive",
      content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          { type: "TextBlock", text: title, weight: "Bolder", size: "Medium", wrap: true, color: "Attention" },
          { type: "TextBlock", text, wrap: true },
        ],
      },
    }],
  };
}

/** Fire-and-forget; returns the delivery promise for tests. */
export function alertMissingCentralKey(
  provider: string,
  status: string,
  message: string,
  fetchImpl: typeof fetch = fetch,
  destination = config.teamsAlertWebhookUrl,
  now = Date.now(),
): Promise<"delivered" | "suppressed" | "destination_unconfigured" | "delivery_failed"> {
  const dedupeKey = `${provider}:${status}`;
  const last = lastSent.get(dedupeKey);
  if (last !== undefined && now - last < REPEAT_MS) return Promise.resolve("suppressed");
  lastSent.set(dedupeKey, now);
  if (!destination) {
    logger.error("missing-AI-key Teams alert was not delivered: TEAMS_ALERT_WEBHOOK_URL is unset", { provider, status });
    return Promise.resolve("destination_unconfigured");
  }
  const card = teamsAlertCard(
    `PopDAM: AI key unavailable (${provider})`,
    `${message}\n\nAI jobs that need this key are stopping until this is fixed.`,
  );
  return fetchImpl(destination, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(card) })
    .then((r) => {
      if (r.ok) return "delivered" as const;
      logger.error("missing-AI-key Teams alert delivery failed", { provider, status, http_status: r.status });
      lastSent.delete(dedupeKey);
      return "delivery_failed" as const;
    }, (error: unknown) => {
      logger.error("missing-AI-key Teams alert delivery failed", { provider, status, error: error instanceof Error ? error.message : String(error) });
      lastSent.delete(dedupeKey);
      return "delivery_failed" as const;
    });
}

export function resetTeamsAlertsForTests(): void { lastSent.clear(); }
