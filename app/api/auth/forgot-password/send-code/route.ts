import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "crypto";
import { findUserByEmail, getResetRecord, saveResetCode } from "@/lib/passwordResetStore";
import { isDevOtpPreviewAllowed, sendTransactionalEmail } from "@/lib/email";
import firebaseConfig from "@/firebase-applet-config.json";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawEmail = body?.email;

    if (!rawEmail || typeof rawEmail !== "string") {
      return NextResponse.json(
        { error: "Por favor, informe um endereço de e-mail válido." },
        { status: 400 }
      );
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return NextResponse.json(
        { error: "O formato do e-mail informado é inválido." },
        { status: 400 }
      );
    }

    const now = Date.now();

    // 1. Check existing reset record cooldown (rate-limiting: 60 seconds)
    const existingRecord = await getResetRecord(cleanEmail);
    if (existingRecord) {
      const lastRequestedAt = existingRecord.createdAt || 0;
      const cooldownRemaining = 60 - Math.floor((now - lastRequestedAt) / 1000);

      if (cooldownRemaining > 0) {
        return NextResponse.json(
          {
            error: `Aguarde mais ${cooldownRemaining} segundos antes de solicitar um novo código.`,
            cooldownRemaining,
          },
          { status: 429 }
        );
      }
    }

    // 2. Locate user
    const user = await findUserByEmail(cleanEmail);

    // 3. Generate cryptographically secure 6-digit numeric OTP code
    const code = randomInt(100000, 1000000).toString();
    const expiresAt = now + 15 * 60 * 1000; // 15 minutes expiration

    // 4. Save record
    await saveResetCode(cleanEmail, code, expiresAt, user?.uid);

    const devPreview = isDevOtpPreviewAllowed();

    // 5. Send OTP code via real transactional email provider (server-side)
    const emailResult = await sendTransactionalEmail({
      to: cleanEmail,
      subject: "Código de recuperação de senha - Applane",
      text: `Você solicitou a redefinição de senha no Applane. Seu código de 6 dígitos é: ${code}. Ele é válido por 15 minutos. Se você não solicitou isso, ignore este e-mail.`,
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;">
        <h2 style="color:#1e3a8a;margin-bottom:12px;">Recuperação de senha no Applane</h2>
        <p style="color:#334155;">Use o código de 6 dígitos abaixo para redefinir sua senha:</p>
        <div style="font-size:32px;font-weight:800;letter-spacing:6px;background:#eff6ff;color:#1e3a8a;padding:16px 20px;border-radius:12px;text-align:center;margin:20px 0;">${code}</div>
        <p style="color:#64748b;font-size:13px;">Este código expira em 15 minutos. Se você não solicitou a redefinição, ignore este e-mail com segurança.</p>
      </div>`,
    });

    if (!emailResult.sent && !devPreview) {
      console.error(
        `[APPLANE - RECUPERAÇÃO DE SENHA] Falha no provedor de e-mail transacional: ${emailResult.error}`
      );
      return NextResponse.json(
        {
          error:
            "Serviço de envio de e-mail indisponível no momento. Tente novamente mais tarde.",
        },
        { status: 503 }
      );
    }

    if (devPreview && !emailResult.sent) {
      console.log(
        `========================================================================\n` +
        `[DEV - RECUPERAÇÃO DE SENHA] Código de 6 dígitos gerado!\n` +
        `Destinatário: ${cleanEmail} (UID: ${user?.uid || "N/A"})\n` +
        `Código OTP: ${code}\n` +
        `Expira em: 15 minutos (${new Date(expiresAt).toLocaleTimeString()})\n` +
        `========================================================================`
      );
    }

    // 6. Trigger Firebase Auth transactional email as complementary dispatch
    const apiKey = (firebaseConfig as any)?.apiKey;
    if (apiKey) {
      try {
        fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requestType: "PASSWORD_RESET",
              email: cleanEmail,
            }),
          }
        ).catch((e) => {
          console.warn("Firebase Auth transactional email dispatch notice:", e);
        });
      } catch (err) {
        console.warn("Could not dispatch Firebase Auth email:", err);
      }
    }

    return NextResponse.json({
      success: true,
      message:
        "Se este e-mail estiver cadastrado, você receberá um código de redefinição de 6 dígitos.",
      expiresAt,
      cooldownRemaining: 60,
      ...(devPreview ? { devCode: code } : {}),
    });
  } catch (error: any) {
    console.error("Erro ao gerar código de redefinição de senha:", error);
    return NextResponse.json(
      { error: "Erro interno no servidor ao processar o pedido de redefinição." },
      { status: 500 }
    );
  }
}
