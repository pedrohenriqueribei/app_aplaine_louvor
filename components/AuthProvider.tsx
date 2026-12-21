'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User, signInWithPopup, GoogleAuthProvider, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, query, where, getDocs, collection, deleteDoc } from 'firebase/firestore';

interface AuthContextType {
  user: User | null;
  userData: any;
  loading: boolean;
  isSuperAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, name: string, data: { phone: string, instruments: string[], vocalRange: string, churchId?: string, roles?: { worship?: string[], multimedia?: string[], secretariat?: string[], dance?: string[] }, danceStyles?: string[], danceGroups?: string[], [key: string]: any }) => Promise<void>;
  markEmailVerified: () => void;
  refreshUserData: () => Promise<void>;
  updateUserProfilePhoto: (photoURL: string | null, targetUserId?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function saveUserCache(uid: string, data: any) {
  if (typeof window === 'undefined' || !uid || !data) return;
  try {
    localStorage.setItem(`applaine_cached_user_${uid}`, JSON.stringify(data));
  } catch {
    // ignore quota/security storage errors
  }
}

function loadUserCache(uid: string): any | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = localStorage.getItem(`applaine_cached_user_${uid}`);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore parse error
  }
  return null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const signingUpRef = React.useRef(false);

  const refreshUserData = async () => {
    if (!auth.currentUser) return;
    try {
      const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
      if (snap.exists()) {
        const data = snap.data();
        setUserData(data);
        saveUserCache(auth.currentUser.uid, data);
      }
    } catch (e: any) {
      console.warn('Could not refresh userData (possibly offline/network issue):', e?.message || e);
    }
  };

  const markEmailVerified = () => {
    setUserData((prev: any) => {
      const updated = prev ? { ...prev, emailVerified: true, email_verified: true } : prev;
      if (updated && auth.currentUser) {
        saveUserCache(auth.currentUser.uid, updated);
      }
      return updated;
    });
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      if (user) {
        // Optimistic hydration from cache to prevent blank screens or permission flickering during network latency
        const cached = loadUserCache(user.uid);
        if (cached) {
          setUserData(cached);
          if (cached.role === 'super_admin' || cached.super_admin === true || user.email === 'pedrohenriqueribei@gmail.com') {
            setIsSuperAdmin(true);
          }
        }

        try {
          // Resilient token retrieval: do not force refresh and catch transient network errors
          let tokenResult: any = null;
          try {
            tokenResult = await user.getIdTokenResult(false);
          } catch (tokenErr: any) {
            console.warn('Auth token result refresh non-fatal network error:', tokenErr?.message || tokenErr);
          }

          const isUserEmailAdmin = user.email === 'pedrohenriqueribei@gmail.com';
          const superAdmin = Boolean(tokenResult?.claims?.super_admin === true || isUserEmailAdmin);
          setIsSuperAdmin(superAdmin);

          let userDoc = null;
          let retries = 0;
          const maxRetries = 5;
          
          while (retries < maxRetries) {
            try {
              userDoc = await getDoc(doc(db, 'users', user.uid));
              if (userDoc.exists() || !signingUpRef.current) {
                break;
              }
            } catch (e: any) {
              const isNetworkError = e?.code === 'unavailable' || 
                                     e?.code === 'auth/network-request-failed' || 
                                     e?.message?.includes('network-request-failed') ||
                                     e?.message?.includes('offline');
              if (isNetworkError) {
                console.warn('Firestore network request unavailable; proceeding with cached/offline data:', e?.message || e);
                break;
              }
              if (retries === maxRetries - 1) {
                console.warn('Auth User Data getDoc final attempt:', e?.message || e);
              }
            }
            retries++;
            await new Promise((resolve) => setTimeout(resolve, Math.min(250 * Math.pow(1.25, retries), 1000)));
          }

          if (userDoc && userDoc.exists()) {
            let currentData = userDoc.data();
            let updates: any = {};
            let needsUpdate = false;

            if (!currentData.uid) {
              updates.uid = user.uid;
              needsUpdate = true;
            }
            if (!currentData.email && user.email) {
              updates.email = user.email;
              needsUpdate = true;
            }
            if (!currentData.name) {
              updates.name = user.displayName || 'Novo Integrante';
              needsUpdate = true;
            }
            if (!currentData.status) {
              updates.status = 'active';
              needsUpdate = true;
            }
            if (isUserEmailAdmin && currentData.role !== 'super_admin') {
              updates.role = 'super_admin';
              updates.super_admin = true;
              needsUpdate = true;
            }
            if (currentData.role === 'super_admin' || currentData.super_admin === true) {
              setIsSuperAdmin(true);
            }
            if (!currentData.roles) {
              updates.roles = { worship: [], multimedia: [], secretariat: [], dance: [] };
              needsUpdate = true;
            } else if (!currentData.roles.dance) {
              updates.roles = { ...currentData.roles, dance: [] };
              needsUpdate = true;
            }

            if (needsUpdate) {
              try {
                await updateDoc(doc(db, 'users', user.uid), updates);
                currentData = { ...currentData, ...updates };
              } catch (updateErr) {
                console.warn('Could not auto-sync user fields:', updateErr);
              }
            }

            setUserData(currentData);
            saveUserCache(user.uid, currentData);
          } else if (userDoc && !userDoc.exists()) {
            let existingPreCreatedUser = null;
            let existingPreCreatedDocId = null;
            if (user.email) {
              try {
                const q = query(collection(db, 'users'), where('email', '==', user.email));
                const snap = await getDocs(q);
                for (const d of snap.docs) {
                  if (d.id !== user.uid) {
                    existingPreCreatedUser = d.data();
                    existingPreCreatedDocId = d.id;
                    break;
                  }
                }
              } catch (err) {
                console.warn('Error searching for pre-created user by email:', err);
              }
            }

            if (existingPreCreatedUser && existingPreCreatedDocId) {
              const mergedUserData = {
                ...existingPreCreatedUser,
                uid: user.uid,
                updatedAt: serverTimestamp()
              };
              try {
                await setDoc(doc(db, 'users', user.uid), mergedUserData);
                await deleteDoc(doc(db, 'users', existingPreCreatedDocId));
                console.log(`Merged and cleaned up pre-created user document ${existingPreCreatedDocId} for auth user ${user.uid}`);
              } catch (e) {
                console.warn('Auth User Data Error on merging user profiles:', e);
              }
              setUserData(mergedUserData);
              saveUserCache(user.uid, mergedUserData);
            } else {
              const newUserData = {
                uid: user.uid,
                name: user.displayName || 'Novo Integrante',
                email: user.email,
                phone: '',
                instruments: [],
                vocalRange: '',
                churchId: '',
                status: 'active',
                roles: { worship: [], multimedia: [], secretariat: [], dance: [] },
                createdAt: serverTimestamp()
              };
              try {
                await setDoc(doc(db, 'users', user.uid), newUserData);
              } catch (e) {
                console.warn('Auth User Data Error on setDoc:', e);
              }
              const stateData = { ...newUserData, createdAt: new Date().toISOString() };
              setUserData(stateData);
              saveUserCache(user.uid, stateData);
            }
          } else {
            // Firestore is offline or still connecting; use safe fallback/cached data so user is not blocked
            if (!cached) {
              const fallback = {
                uid: user.uid,
                name: user.displayName || user.email?.split('@')[0] || 'Novo Integrante',
                email: user.email,
                phone: '',
                instruments: [],
                vocalRange: '',
                churchId: '',
                status: 'active',
                roles: { worship: [], multimedia: [], secretariat: [], dance: [] },
              };
              setUserData(fallback);
              saveUserCache(user.uid, fallback);
            }
          }
        } catch (error: any) {
          const isNetErr = error?.code === 'auth/network-request-failed' ||
                           error?.message?.includes('network-request-failed') ||
                           error?.code === 'unavailable';
          if (isNetErr) {
            console.warn('Auth User Data network request failed; falling back to cached session:', error?.message || error);
          } else {
            console.error('Auth User Data Error (general):', error);
          }

          // Resilient fallback: ensure user session is maintained from cache or basic profile
          const fallbackData = loadUserCache(user.uid) || {
            uid: user.uid,
            name: user.displayName || user.email?.split('@')[0] || 'Novo Integrante',
            email: user.email,
            phone: '',
            instruments: [],
            vocalRange: '',
            churchId: '',
            status: 'active',
            roles: { worship: [], multimedia: [], secretariat: [], dance: [] },
          };
          setUserData(fallbackData);
        } finally {
          setLoading(false);
        }
      } else {
        setUserData(null);
        setIsSuperAdmin(false);
        setLoading(false);
      }
    });

    const handleOnline = () => {
      if (auth.currentUser) {
        refreshUserData();
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const signInWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const signInWithEmail = async (email: string, pass: string) => {
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const signUpWithEmail = async (email: string, pass: string, name: string, data: { phone: string, instruments: string[], vocalRange: string, churchId?: string, roles?: { worship?: string[], multimedia?: string[], secretariat?: string[], dance?: string[], [key: string]: string[] | undefined }, danceStyles?: string[], danceGroups?: string[], dataNascimento?: any, [key: string]: any }) => {
    // 1. Validate required fields before creating the Firebase Auth user
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(data.phone || '').trim();
    const cleanPassword = String(pass || '');

    if (!cleanName || cleanName.length > 100) {
      throw new Error('Por favor, informe um nome válido (até 100 caracteres).');
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 100) {
      throw new Error('Por favor, informe um endereço de e-mail válido.');
    }
    if (cleanPassword.length < 6) {
      throw new Error('A senha deve ter pelo menos 6 caracteres.');
    }
    if (cleanPhone.length > 40) {
      throw new Error('Número de telefone inválido.');
    }

    // 2. Sanitize roles so self-registration can never assign privileged leadership/admin roles
    const privilegedTokens = new Set([
      'leader', 'lider', 'líder', 'admin', 'super_admin',
      'pastor', 'pastor_titular', 'pastor_auxiliar',
      'main_minister', 'mainminister',
      'worship_leader', 'multimedia_leader', 'dance_leader', 'secretariat_leader',
    ]);
    const rawRoles = data.roles || {};
    const sanitizedRoles: Record<string, string[]> = {
      worship: [],
      multimedia: [],
      secretariat: [],
      dance: [],
    };
    Object.entries(rawRoles).forEach(([dept, deptRoles]) => {
      if (Array.isArray(deptRoles)) {
        sanitizedRoles[dept] = deptRoles.filter(
          (r) => typeof r === 'string' && !privilegedTokens.has(r.trim().toLowerCase())
        );
      }
    });

    signingUpRef.current = true;
    let createdAuthUser: User | null = null;
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
      const user = userCredential.user;
      createdAuthUser = user;

      const newUserData: any = {
        uid: user.uid,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        instruments: data.instruments || [],
        vocalRange: data.vocalRange || '',
        churchId: data.churchId || '',
        role: 'membro',
        roles: sanitizedRoles,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user.uid,
        updatedBy: user.uid
      };

      if (data.dataNascimento !== undefined && data.dataNascimento !== null && data.dataNascimento !== '') {
        newUserData.dataNascimento = data.dataNascimento;
      }
      if (data.danceStyles && Array.isArray(data.danceStyles)) {
        newUserData.danceStyles = data.danceStyles;
      }
      if (data.danceGroups && Array.isArray(data.danceGroups)) {
        newUserData.danceGroups = data.danceGroups;
      }

      await setDoc(doc(db, 'users', user.uid), newUserData);

      // Save user to the respective church department subcollections if churchId is supplied
      if (data.churchId) {
        const depts = ['worship', 'multimedia', 'secretariat', 'dance'] as const;
        for (const dept of depts) {
          const deptRoles = sanitizedRoles[dept] || [];
          if (deptRoles.length > 0) {
            const memberRef = doc(db, 'churches', data.churchId, 'departments', dept, 'members', user.uid);
            const memberData: any = {
              userId: user.uid,
              roles: deptRoles,
              createdAt: serverTimestamp(),
              createdBy: user.uid,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
              joinedAt: serverTimestamp()
            };
            if (dept === 'dance' && data.danceStyles) {
              memberData.danceStyles = data.danceStyles;
            }
            await setDoc(memberRef, memberData);
          }
        }
      }
    } catch (err) {
      // Roll back Auth user if Firestore persistence fails to avoid orphan accounts
      if (createdAuthUser) {
        try {
          await createdAuthUser.delete();
        } catch (rollbackErr) {
          console.warn('Could not roll back orphaned Auth user:', rollbackErr);
        }
      }
      throw err;
    } finally {
      signingUpRef.current = false;
    }
  };

  const updateUserProfilePhoto = async (photoURL: string | null, targetUserId?: string) => {
    const targetUid = targetUserId || auth.currentUser?.uid;
    if (!targetUid) return;

    const isCurrent = !targetUserId || targetUserId === auth.currentUser?.uid;

    try {
      // 1. Atualiza no Firestore (onde a foto em base64/URL é armazenada com segurança)
      await updateDoc(doc(db, 'users', targetUid), {
        photoURL: photoURL || null,
        updatedAt: serverTimestamp(),
      });

      // 2. Atualiza o estado em memória para atualização instantânea em toda a interface
      if (isCurrent) {
        setUserData((prev: any) =>
          prev ? { ...prev, photoURL: photoURL || null } : prev
        );
      }

      // 3. Atualiza o perfil do Firebase Auth apenas se for URL válida curta (<= 2000 caracteres) ou remoção
      // O Firebase Auth rejeita strings base64 longas com o erro auth/invalid-profile-attribute
      if (isCurrent && auth.currentUser) {
        try {
          if (!photoURL) {
            await updateProfile(auth.currentUser, { photoURL: '' });
          } else if (!photoURL.startsWith('data:') && photoURL.length <= 2000) {
            await updateProfile(auth.currentUser, { photoURL });
          }
          setUser({ ...auth.currentUser } as User);
        } catch (authErr) {
          console.warn('Firebase Auth updateProfile photoURL ignorado (gerenciado pelo Firestore):', authErr);
        }
      }
    } catch (err) {
      console.error('Error updating profile photo in Firestore:', err);
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        userData,
        loading,
        isSuperAdmin,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        markEmailVerified,
        refreshUserData,
        updateUserProfilePhoto,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
