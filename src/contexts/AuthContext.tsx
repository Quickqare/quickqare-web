import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import client from "../api/client";

type User = { _id: string; name: string; phone: string; email?: string; gender?: string };

type AuthCtx = {
  user: User | null;
  loading: boolean;
  sendOtp: (phone: string) => Promise<{ success: boolean; message: string }>;
  resendOtp: (phone: string) => Promise<{ success: boolean; message: string }>;
  verifyOtp: (phone: string, otp: string) => Promise<{ success: boolean; message: string; isNewUser?: boolean }>;
  completeProfile: (name: string, gender: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const Ctx = createContext<AuthCtx>({} as AuthCtx);
export const useAuth = () => useContext(Ctx);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // The session lives in an httpOnly cookie the browser sends automatically, so
  // there is no token in JS. We learn who the user is by asking the API.
  const refreshUser = useCallback(async () => {
    try {
      // `optional`: a visitor with no session gets 200 { user: null } instead of a 401 the browser would log as an
      // error on every page. An expired or revoked session is still a 401. (An older API ignores the flag.)
      const res = await client.get("/api/auth/me", { params: { optional: 1 } });
      setUser(res.data?.user ?? null);
    } catch {
      // 401 (no/invalid cookie) — treat as logged out.
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await refreshUser();
      setLoading(false);
    })();
  }, [refreshUser]);

  // OTP goes through our own API, never to MSG91 from the browser. MSG91's
  // widget endpoint answers with a cross-origin 302, and the Fetch spec forbids
  // a preflighted request (ours is preflighted by Content-Type: application/json)
  // from following one — the browser aborts it as "Failed to fetch" no matter
  // what CSP says. Server-side there is no preflight, no redirect restriction
  // and no CORS, and the MSG91 auth key stays out of the JS bundle.
  const sendOtp = async (phone: string) => {
    try {
      const res = await client.post("/api/auth/send-otp", { phone });
      if (res.data?.success) return { success: true, message: "" };
      return { success: false, message: res.data?.message ?? "Failed to send OTP" };
    } catch (e: any) {
      return { success: false, message: e.response?.data?.message ?? e?.message ?? "Failed to send OTP" };
    }
  };

  // There is no separate resend endpoint — re-sending is just another send. The
  // API rate-limits to one OTP per 60s per phone, which is what LoginModal's
  // resend cooldown is matched to.
  const resendOtp = async (phone: string) => {
    const res = await sendOtp(phone);
    return res.success ? res : { ...res, message: res.message || "Failed to resend OTP" };
  };

  const verifyOtp = async (phone: string, otp: string) => {
    try {
      // One call: the API verifies the OTP with MSG91, then replies with the user
      // and sets the httpOnly auth cookie (no token reaches JS).
      const res = await client.post("/api/auth/verify-otp", { phone, otp });
      if (res.data?.success) {
        const u = res.data.user;
        setUser(u);
        // `isNewUser` is authoritative — the API tells us whether this login just
        // created the account. The name check additionally re-prompts someone who
        // abandoned the details step last time (their name is still the "User"
        // placeholder). Gender is deliberately NOT part of this: it's optional
        // (ProfilePage offers "Prefer not to say"), so testing it here dragged
        // those users through "complete your profile" on every single login.
        const isNewUser = res.data?.isNewUser === true || u?.name === "User";
        return { success: true, message: "", isNewUser };
      }
      return { success: false, message: res.data?.message ?? "Verification failed" };
    } catch (e: any) {
      return { success: false, message: e.response?.data?.message ?? e?.message ?? "Verification failed" };
    }
  };

  const completeProfile = async (name: string, gender: string) => {
    try {
      const res = await client.patch("/api/user/profile", { name, gender });
      if (res.data?.success) {
        const u = res.data.data?.user;
        if (u) setUser({ ...u, _id: u.id ?? u._id } as User);
        return { success: true };
      }
      return { success: false, message: res.data?.message };
    } catch (e: any) {
      return { success: false, message: e.response?.data?.message ?? "Failed to update profile" };
    }
  };

  const logout = useCallback(async () => {
    try {
      await client.post("/api/auth/logout"); // clears the httpOnly cookie server-side
    } catch {
      // best-effort — clear local state regardless
    }
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, sendOtp, resendOtp, verifyOtp, completeProfile, logout, refreshUser }}>
      {children}
    </Ctx.Provider>
  );
};
