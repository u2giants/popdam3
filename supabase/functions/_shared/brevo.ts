/**
 * Brevo (Sendinblue) transactional email helper.
 *
 * Uses the Brevo v3 REST API to send transactional emails.
 * Requires BREVO_API_KEY in environment.
 *
 * Logs never contain recipient addresses, subject text or raw provider bodies;
 * see ./log-redact.ts for the masking rules.
 */

import { maskEmail, maskEmailsInText, summarizeProviderBody } from "./log-redact.ts";
import { logger } from "./logger.ts";

/** One attempt only: a slow provider may still send, so a second try could send twice (#2187). */
const BREVO_TIMEOUT_MS = 15_000;

interface SendEmailParams {
  to: string;
  subject: string;
  htmlContent: string;
  /** Optional plain-text alternative for text-only clients. */
  textContent?: string;
  senderName?: string;
  senderEmail?: string;
}

export interface BrevoResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  /** Raw HTTP status from Brevo API */
  httpStatus?: number;
  /** Warning when Brevo returns 2xx but no messageId */
  warning?: string;
  /** Raw response body for debugging */
  rawBody?: string;
}

export async function sendBrevoEmail(params: SendEmailParams): Promise<BrevoResult> {
  const apiKey = Deno.env.get("BREVO_API_KEY");
  if (!apiKey) {
    return { ok: false, error: "Email delivery is not configured (BREVO_API_KEY missing)" };
  }

  const sender = {
    name: params.senderName ?? "PopDAM",
    email: params.senderEmail ?? "noreply@designflow.app",
  };

  const body: Record<string, unknown> = {
    sender,
    to: [{ email: params.to }],
    subject: params.subject,
    htmlContent: params.htmlContent,
  };
  if (params.textContent) body.textContent = params.textContent;

  logger.info("Sending email", { to: maskEmail(params.to), from: sender.email, subject_chars: params.subject.length });

  let res: Response;
  let rawText: string;
  try {
    res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    });
    // A 2xx status means the email is accepted, even if the rest of the answer never comes.
    rawText = await (res.ok ? res.text().catch(() => "") : res.text());
  } catch (fetchErr) {
    if (fetchErr instanceof Error && fetchErr.name === "TimeoutError") {
      const error = `Brevo did not answer within ${BREVO_TIMEOUT_MS / 1000} seconds. The email may still arrive.`;
      logger.error("Brevo did not answer in time; the email may still arrive", { timeout_seconds: BREVO_TIMEOUT_MS / 1000 });
      return { ok: false, error };
    }
    const msg = maskEmailsInText(fetchErr instanceof Error ? fetchErr.message : String(fetchErr));
    logger.error("Brevo network error", { reason: msg });
    return { ok: false, error: `Network error calling Brevo: ${msg}` };
  }

  const bodySummary = summarizeProviderBody(rawText);

  if (!res.ok) {
    logger.error("Brevo API error", { http_status: res.status, response: bodySummary });
    return {
      ok: false,
      error: `Brevo API error [${res.status}]: ${bodySummary}`,
      httpStatus: res.status,
      rawBody: bodySummary,
    };
  }
  logger.info("Brevo accepted the request", { http_status: res.status, response: bodySummary });

  // Parse the response body
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawText);
  } catch {
    logger.warn("Brevo response was not valid JSON", { response: bodySummary });
    return {
      ok: true,
      httpStatus: res.status,
      rawBody: bodySummary,
      warning: "Brevo returned 2xx but response was not valid JSON",
    };
  }

  const messageId = data.messageId as string | undefined;

  if (!messageId) {
    logger.warn("Brevo returned success without a message id", { http_status: res.status, response: bodySummary });
    return {
      ok: true,
      httpStatus: res.status,
      rawBody: bodySummary,
      warning: "Brevo accepted the request (HTTP 2xx) but returned no messageId. " +
        "This usually means the sender email/domain is not verified in your Brevo account. " +
        "Check Settings → Senders & IPs → Domains in Brevo.",
    };
  }

  logger.info("Brevo email sent", { message_id: messageId });
  return { ok: true, messageId, httpStatus: res.status };
}

/**
 * Build a simple, clean HTML invitation email.
 */
export function buildInviteHtml(signUpUrl: string, role: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
        <tr><td style="background:#18181b;padding:24px 32px;">
          <h1 style="margin:0;color:#ffffff;font-size:20px;font-weight:600;">PopDAM</h1>
        </td></tr>
        <tr><td style="padding:32px;">
          <h2 style="margin:0 0 16px;color:#18181b;font-size:18px;font-weight:600;">You've been invited!</h2>
          <p style="margin:0 0 16px;color:#52525b;font-size:14px;line-height:1.6;">
            You've been invited to join PopDAM as <strong>${role === "admin" ? "an Admin" : "a User"}</strong>.
            Click the button below to create your account and get started.
          </p>
          <table cellpadding="0" cellspacing="0" style="margin:24px 0;">
            <tr><td style="background:#18181b;border-radius:6px;padding:12px 24px;">
              <a href="${signUpUrl}" style="color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;display:inline-block;">Create your account</a>
            </td></tr>
          </table>
          <p style="margin:16px 0 0;color:#a1a1aa;font-size:12px;line-height:1.5;">
            If you didn't expect this invitation, you can safely ignore this email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
