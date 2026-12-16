import { useCallback, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface AuthState {
  authReady: boolean;
  user: User | null;
  isVerified: boolean;
  displayName: string;
  email: string;
  isSubmitting: boolean;
  isCheckingVerification: boolean;
  error: string | null;
  needsProviderSetup: boolean;
  clearError: () => void;
  signIn: (email: string, password: string) => Promise<boolean>;
  register: (fullName: string, email: string, password: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerification: () => Promise<boolean>;
  refreshVerification: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
}

function deriveDisplayName(user: User | null): string {
  if (!user) return '';
  if (user.displayName && user.displayName.trim()) return user.displayName.trim();
  if (user.email) {
    const localPart = user.email.split('@')[0] ?? '';
    const cleaned = localPart
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .trim();
    if (cleaned) return cleaned;
  }
  return 'SOCA Auditor';
}

function mapAuthError(err: unknown): { message: string; needsProviderSetup: boolean } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);

  if (code === 'auth/operation-not-allowed' || raw.includes('auth/operation-not-allowed')) {
    return {
      message:
        'Email/Password sign-in is not yet enabled in your Firebase project. Follow the one-time setup steps below in Firebase Console.',
      needsProviderSetup: true,
    };
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      message: 'Incorrect company email or password. Please check your credentials and try again.',
      needsProviderSetup: false,
    };
  }
  if (code === 'auth/invalid-email') {
    return {
      message: 'Please enter a valid company Outlook email address (e.g., name@company.com).',
      needsProviderSetup: false,
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      message: 'An account already exists for this email. Switch to Sign In or reset your password.',
      needsProviderSetup: false,
    };
  }
  if (code === 'auth/weak-password') {
    return {
      message: 'Choose a stronger password with at least 8 characters.',
      needsProviderSetup: false,
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      message: 'Too many attempts. Please wait a minute and try again.',
      needsProviderSetup: false,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      message: 'Unable to reach the sign-in service. Check your internet connection and try again.',
      needsProviderSetup: false,
    };
  }
  return {
    message: raw.length > 200 ? 'Authentication failed. Please try again.' : raw,
    needsProviderSetup: false,
  };
}

export function useAuth(): AuthState {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsProviderSetup, setNeedsProviderSetup] = useState(false);

  // Sync private owner-only user profile document once verified
  const syncUserProfile = useCallback(async (verifiedUser: User) => {
    const uid = verifiedUser.uid;
    const profilePath = `users/${uid}`;
    const displayName = deriveDisplayName(verifiedUser).slice(0, 120);
    const email = (verifiedUser.email ?? '').trim().toLowerCase().slice(0, 254);
    if (!email) return;

    try {
      const ref = doc(db, 'users', uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid,
          displayName,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const current = snap.data();
        if (current.displayName !== displayName || current.email !== email) {
          await updateDoc(ref, {
            displayName,
            email,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      // Log via structured handler without crashing sign-in UX if offline
      try {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      } catch {
        // Non-fatal during background profile sync
      }
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      const verified = Boolean(nextUser?.emailVerified);
      setIsVerified(verified);
      setAuthReady(true);
      if (nextUser && verified) {
        void syncUserProfile(nextUser);
      }
    });
    return () => unsub();
  }, [syncUserProfile]);

  const signIn = useCallback(async (rawEmail: string, password: string): Promise<boolean> => {
    const email = rawEmail.trim().toLowerCase();
    setError(null);
    setNeedsProviderSetup(false);
    setIsSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      setUser(cred.user);
      setIsVerified(Boolean(cred.user.emailVerified));
      return true;
    } catch (err) {
      const mapped = mapAuthError(err);
      setError(mapped.message);
      setNeedsProviderSetup(mapped.needsProviderSetup);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const register = useCallback(
    async (rawFullName: string, rawEmail: string, password: string): Promise<boolean> => {
      const fullName = rawFullName.trim().slice(0, 120);
      const email = rawEmail.trim().toLowerCase();
      setError(null);
      setNeedsProviderSetup(false);
      setIsSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (fullName) {
          await updateProfile(cred.user, { displayName: fullName });
        }
        await sendEmailVerification(cred.user);
        setUser(cred.user);
        setIsVerified(Boolean(cred.user.emailVerified));
        return true;
      } catch (err) {
        const mapped = mapAuthError(err);
        setError(mapped.message);
        setNeedsProviderSetup(mapped.needsProviderSetup);
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    []
  );

  const sendPasswordReset = useCallback(async (rawEmail: string): Promise<boolean> => {
    const email = rawEmail.trim().toLowerCase();
    setError(null);
    setNeedsProviderSetup(false);
    setIsSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, email);
      return true;
    } catch (err) {
      const mapped = mapAuthError(err);
      setError(mapped.message);
      setNeedsProviderSetup(mapped.needsProviderSetup);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const resendVerification = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    setError(null);
    setIsSubmitting(true);
    try {
      await sendEmailVerification(current);
      return true;
    } catch (err) {
      const mapped = mapAuthError(err);
      setError(mapped.message);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const refreshVerification = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    setError(null);
    setIsCheckingVerification(true);
    try {
      await current.reload();
      await current.getIdToken(true);
      const refreshed = auth.currentUser;
      const verified = Boolean(refreshed?.emailVerified);
      setUser(refreshed);
      setIsVerified(verified);
      if (refreshed && verified) {
        await syncUserProfile(refreshed);
        return true;
      }
      setError(
        'Email is not verified yet. Open the verification email in your Outlook inbox (or Junk folder) and click the link, then tap Continue again.'
      );
      return false;
    } catch (err) {
      const mapped = mapAuthError(err);
      setError(mapped.message);
      return false;
    } finally {
      setIsCheckingVerification(false);
    }
  }, [syncUserProfile]);

  const signOutUser = useCallback(async () => {
    setError(null);
    setNeedsProviderSetup(false);
    await signOut(auth);
    setUser(null);
    setIsVerified(false);
  }, []);

  return {
    authReady,
    user,
    isVerified,
    displayName: deriveDisplayName(user),
    email: user?.email ?? '',
    isSubmitting,
    isCheckingVerification,
    error,
    needsProviderSetup,
    clearError: () => {
      setError(null);
      setNeedsProviderSetup(false);
    },
    signIn,
    register,
    sendPasswordReset,
    resendVerification,
    refreshVerification,
    signOutUser,
  };
}
