import { sendPasswordResetEmail } from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { db, auth } from "@/lib/firebase";
import firebaseConfig from "@/firebase-applet-config.json";

export interface CreatePastorInput {
  churchId: string;
  name: string;
  email: string;
  phone?: string;
  pastoralTitle?: string;
  password: string;
  status?: string;
  sendInviteLink?: boolean;
}

export interface PastorActionResult {
  success: boolean;
  message: string;
  pastorUid?: string;
  isNewUser?: boolean;
  resetLinkSent?: boolean;
  error?: string;
}

/**
 * Criação segura de conta pastoral exclusivamente via backend (/api/admin/create-pastor),
 * garantindo que o UID real do Firebase Authentication seja sempre resolvido pelo servidor
 * sem criação client-side de documentos com UID sintético (pastor_*).
 */
export async function createPastorAccount(
  input: CreatePastorInput
): Promise<PastorActionResult> {
  const cleanName = String(input.name || "").trim();
  const cleanEmail = String(input.email || "").trim().toLowerCase();
  const cleanPhone = String(input.phone || "").trim();
  const password = String(input.password || "").trim();
  const title =
    input.pastoralTitle === "Pastor Auxiliar"
      ? "Pastor Auxiliar"
      : "Pastor Titular";
  const pastorStatus = input.status === "inactive" ? "inactive" : "active";
  const churchId = String(input.churchId || "").trim();

  if (!cleanName || !cleanEmail || !password) {
    throw new Error("Nome completo, e-mail e senha provisória são obrigatórios.");
  }
  if (password.length < 6) {
    throw new Error("A senha provisória precisa ter no mínimo 6 caracteres.");
  }
  if (!churchId) {
    throw new Error("O vínculo com a congregação (churchId) é obrigatório.");
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Você precisa estar autenticado como Administrador Geral para cadastrar pastores.");
  }

  const idToken = await currentUser.getIdToken();
  const res = await fetch("/api/admin/create-pastor", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      churchId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      pastoralTitle: title,
      password,
      status: pastorStatus,
      sendInviteLink: Boolean(input.sendInviteLink),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(
      data?.error ||
        "Não foi possível criar ou vincular a conta pastoral no servidor."
    );
  }

  const pastorUid: string = data.pastor?.uid || "";
  if (!pastorUid || pastorUid.startsWith("pastor_")) {
    throw new Error(
      "O servidor não retornou um UID válido do Firebase Authentication."
    );
  }

  // Sincronização secundária do cache client-side apenas quando o UID real já está confirmado
  try {
    const pastorUserData: any = {
      uid: pastorUid,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      churchId,
      role: "pastor",
      pastoralTitle: title,
      status: pastorStatus,
      emailVerified: true,
      email_verified: true,
      roles: {
        worship: ["leader"],
        multimedia: ["leader"],
        dance: ["leader", "dance_leader"],
        secretariat: ["leader", "admin"],
        biblico: ["leader"],
        acolhimento: ["leader"],
        intercessao: ["leader"],
        evangelismo: ["leader"],
        tesouraria: ["leader"],
        patrimonio: ["leader"],
      },
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    };
    if (data.pastor?.isNewUser) {
      pastorUserData.createdAt = serverTimestamp();
      pastorUserData.createdBy = currentUser.uid;
    }
    await setDoc(doc(db, "users", pastorUid), pastorUserData, { merge: true });
  } catch (syncErr) {
    console.warn("[pastorService] Perfil já persistido pelo servidor (sincronização local ignorada):", syncErr);
  }

  return {
    success: true,
    message: data.message || `Conta pastoral criada com sucesso para ${cleanName}!`,
    pastorUid,
    isNewUser: Boolean(data.pastor?.isNewUser),
    resetLinkSent: Boolean(data.resetLink),
  };
}

/**
 * Ativa ou suspende a conta do pastor na congregação.
 */
export async function togglePastorStatus(
  churchId: string,
  pastorUid: string,
  newStatus: "active" | "inactive"
): Promise<{ success: boolean; status: string }> {
  if (!churchId || !pastorUid) {
    throw new Error("churchId e pastorUid são obrigatórios.");
  }

  // 1. Atualiza na coleção de usuários
  try {
    await updateDoc(doc(db, "users", pastorUid), {
      status: newStatus,
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || "super_admin",
    });
  } catch (err) {
    console.warn("[pastorService] Não foi possível atualizar status do usuário na coleção users:", err);
  }

  // 2. Atualiza no array de pastores da igreja
  const churchRef = doc(db, "churches", churchId);
  const snap = await getDoc(churchRef);
  if (snap.exists()) {
    const cData = snap.data();
    const existingPastors = Array.isArray(cData.pastors) ? cData.pastors : [];
    const updated = existingPastors.map((p: any) =>
      p.uid === pastorUid ? { ...p, status: newStatus, updatedAt: new Date().toISOString() } : p
    );
    await updateDoc(churchRef, {
      pastors: updated,
      updatedAt: serverTimestamp(),
    });
  }

  return { success: true, status: newStatus };
}

/**
 * Desvincula o pastor da congregação.
 */
export async function removePastorFromChurch(
  churchId: string,
  pastorUid: string,
  pastorName?: string
): Promise<{ success: boolean }> {
  if (!churchId || !pastorUid) {
    throw new Error("churchId e pastorUid são obrigatórios.");
  }

  const churchRef = doc(db, "churches", churchId);
  const snap = await getDoc(churchRef);
  if (snap.exists()) {
    const cData = snap.data();
    const existingPastors = Array.isArray(cData.pastors) ? cData.pastors : [];
    const updated = existingPastors.filter((p: any) => p.uid !== pastorUid);

    const updates: any = {
      pastors: updated,
      updatedAt: serverTimestamp(),
    };

    if (cData.pastor && (cData.pastor === pastorName || updated.length > 0)) {
      updates.pastor = updated[0]?.name || "";
    }

    await updateDoc(churchRef, updates);
  }

  // Remove vínculo do usuário
  try {
    await updateDoc(doc(db, "users", pastorUid), {
      churchId: "",
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || "super_admin",
    });
  } catch (err) {
    console.warn("[pastorService] Erro ao desvincular igreja do perfil do pastor:", err);
  }

  return { success: true };
}

/**
 * Envia e-mail oficial de redefinição / convite de primeiro acesso ao pastor.
 */
export async function sendPastorInviteEmail(email: string): Promise<{ success: boolean; message: string }> {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error("E-mail é obrigatório.");
  }

  if (typeof window !== "undefined" && auth) {
    await sendPasswordResetEmail(auth, cleanEmail);
  } else if (firebaseConfig.apiKey) {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${firebaseConfig.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "PASSWORD_RESET",
          email: cleanEmail,
        }),
      }
    );
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error?.message || "Erro ao solicitar link de redefinição.");
    }
  }

  return {
    success: true,
    message: `Link de primeiro acesso enviado com sucesso para ${cleanEmail}!`,
  };
}
