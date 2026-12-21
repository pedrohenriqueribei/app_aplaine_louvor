export interface TransactionalEmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface TransactionalEmailResult {
  sent: boolean;
  provider: "resend" | "none";
  error?: string;
}

/**
 * Envia e-mail transacional via Resend HTTP API (server-side).
 * Requer RESEND_API_KEY e opcionalmente EMAIL_FROM configurados no ambiente.
 */
export async function sendTransactionalEmail(
  payload: TransactionalEmailPayload
): Promise<TransactionalEmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.EMAIL_FROM?.trim() || "Applane <no-reply@applane.com.br>";

  if (!apiKey) {
    return {
      sent: false,
      provider: "none",
      error: "RESEND_API_KEY não configurada no ambiente do servidor.",
    };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(
        `[email] Falha no envio via Resend (status ${res.status}):`,
        errText
      );
      return {
        sent: false,
        provider: "resend",
        error: `Falha ao enviar e-mail transacional (HTTP ${res.status}).`,
      };
    }

    return { sent: true, provider: "resend" };
  } catch (err: any) {
    console.error("[email] Erro de rede ao enviar e-mail via Resend:", err);
    return {
      sent: false,
      provider: "resend",
      error: "Erro de rede ao conectar com o provedor de e-mail.",
    };
  }
}

export function isDevOtpPreviewAllowed(): boolean {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.ALLOW_DEV_OTP_PREVIEW === "true"
  );
}
