import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "crypto";
import { adminAuth } from "@/lib/firebase-admin";
import { isDevOtpPreviewAllowed, sendTransactionalEmail } from "@/lib/email";
import {
  getVerificationRecord,
  saveVerificationRecord,
} from "@/lib/verificationCodesStore";

async function authenticateUser(req: NextRequest): Promise<{ uid: string; email?: string } | NextResponse> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Autenticação obrigatória. Token Bearer não fornecido." },
      { status: 401 }
    );
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return NextResponse.json(
      { error: "Token de autenticação inválido." },
      { status: 401 }
    );
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return NextResponse.json(
      { error: "Sessão inválida ou expirada. Faça login novamente." },
      { status: 401 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await authenticateUser(req);
    if (authResult instanceof NextResponse) return authResult;

    const body = await req.json();
    const { email, userId } = body;

    if (!email || !userId) {
      return NextResponse.json(
        { error: "E-mail e identificador do usuário são obrigatórios." },
        { status: 400 }
      );
    }

    const cleanUserId = String(userId).trim();
    const cleanEmail = String(email).toLowerCase().trim();

    if (authResult.uid !== cleanUserId) {
      return NextResponse.json(
        { error: "Você não tem permissão para solicitar verificação para outra conta." },
        { status: 403 }
      );
    }

    const now = Date.now();

    // Check if there is already a recent code requested in the last 60 seconds (rate limiting)
    const existingRecord = await getVerificationRecord(cleanUserId);
    if (existingRecord) {
      const lastRequestedAt = existingRecord.createdAt || 0;
      const cooldownRemaining = 60 - Math.floor((now - lastRequestedAt) / 1000);

      if (cooldownRemaining > 0) {
        return NextResponse.json(
          {
            error: `Aguarde mais ${cooldownRemaining} segundos para reenviar um novo código.`,
            cooldownRemaining,
          },
          { status: 429 }
        );
      }
    }

    // Generate cryptographically secure 6-digit numeric code
    const code = randomInt(100000, 1000000).toString();
    const expiresAt = now + 10 * 60 * 1000; // 10 minutes from now

    await saveVerificationRecord(cleanUserId, cleanEmail, code, expiresAt);

    const devPreview = isDevOtpPreviewAllowed();
    const emailResult = await sendTransactionalEmail({
      to: cleanEmail,
      subject: "Seu código de verificação - Applane",
      text: `Seu código de verificação no Applane é: ${code}. Ele é válido por 10 minutos. Se você não solicitou este código, ignore este e-mail.`,
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;">
        <h2 style="color:#1e3a8a;margin-bottom:12px;">Confirme seu e-mail no Applane</h2>
        <p style="color:#334155;">Use o código abaixo para confirmar seu endereço de e-mail:</p>
        <div style="font-size:32px;font-weight:800;letter-spacing:6px;background:#eff6ff;color:#1e3a8a;padding:16px 20px;border-radius:12px;text-align:center;margin:20px 0;">${code}</div>
        <p style="color:#64748b;font-size:13px;">Este código expira em 10 minutos. Se você não solicitou esta verificação, ignore esta mensagem.</p>
      </div>`,
    });

    if (!emailResult.sent && !devPreview) {
      console.error(
        `[APPLANE - VERIFICAÇÃO DE E-MAIL] Provedor de e-mail indisponível para UID ${cleanUserId}: ${emailResult.error}`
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
      console.info(
        JSON.stringify({
          event: "email_verification_code_generated",
          delivery: "dev_preview",
          expiresInMinutes: 10,
          timestamp: new Date(now).toISOString(),
        })
      );
    }

    return NextResponse.json({
      success: true,
      message: "Código de validação enviado com sucesso para seu e-mail!",
      expiresAt,
      ...(devPreview ? { devCode: code } : {}),
    });
  } catch (error: any) {
    console.error("Erro ao gerar/enviar código de validação:", error);
    return NextResponse.json(
      { error: "Erro interno ao gerar código de validação." },
      { status: 500 }
    );
  }
}
