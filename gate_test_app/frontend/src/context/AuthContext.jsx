import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { apiRequest, getStoredToken, setStoredToken } from "../utils/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest("/auth/me");
      setUser(data.user);
    } catch {
      setStoredToken("");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  const login = async (email, password) => {
    const data = await apiRequest("/auth/login", { method: "POST", body: { email, password } });
    setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (payload) => {
    const data = await apiRequest("/auth/register", { method: "POST", body: payload });
    setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (credential, targetStream = "CS") => {
    const data = await apiRequest("/auth/google", {
      method: "POST",
      body: { credential, targetStream },
    });
    setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const updateStream = async (targetStream) => {
    const data = await apiRequest("/auth/profile", { method: "PATCH", body: { targetStream } });
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    setStoredToken("");
    setUser(null);
  };

  const refreshUser = loadUser;

  return (
    <AuthContext.Provider value={{ user, loading, login, register, loginWithGoogle, logout, updateStream, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
