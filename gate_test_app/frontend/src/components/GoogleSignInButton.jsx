import React, { useEffect, useRef, useState } from "react";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

function loadGsiScript() {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required"));
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Sign-In script")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Unable to load Google Identity Services"));
    document.head.appendChild(script);
  });
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function GoogleSignInButton({
  targetStream = "CS",
  disabled = false,
  onSuccess,
  onError,
  label = "Continue with Google (Gmail)",
}) {
  const { loginWithGoogle } = useAuth();
  const { dark } = useTheme() || {};
  const btnContainerRef = useRef(null);
  const [clientId, setClientId] = useState(() => (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim());
  const [configLoaded, setConfigLoaded] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const latestRef = useRef({ loginWithGoogle, onSuccess, onError, targetStream });
  latestRef.current = { loginWithGoogle, onSuccess, onError, targetStream };

  useEffect(() => {
    let active = true;
    apiRequest("/auth/google/config")
      .then((cfg) => {
        if (!active) return;
        if (cfg?.clientId) setClientId(cfg.clientId);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!clientId || !btnContainerRef.current) return;
    let cancelled = false;
    loadGsiScript()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id || !btnContainerRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async (response) => {
            if (!response?.credential) {
              latestRef.current.onError?.("Google did not return a valid sign-in token.");
              return;
            }
            setBusy(true);
            try {
              const user = await latestRef.current.loginWithGoogle(
                response.credential,
                latestRef.current.targetStream
              );
              latestRef.current.onSuccess?.(user);
            } catch (err) {
              latestRef.current.onError?.(err.message || "Google sign-in failed");
            } finally {
              setBusy(false);
            }
          },
        });
        btnContainerRef.current.innerHTML = "";
        const containerW = Math.floor(
          btnContainerRef.current.parentElement?.getBoundingClientRect().width ||
            btnContainerRef.current.getBoundingClientRect().width ||
            280
        );
        window.google.accounts.id.renderButton(btnContainerRef.current, {
          type: "standard",
          theme: dark ? "filled_black" : "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          width: Math.max(200, Math.min(360, containerW)),
        });
        setGsiReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setGsiReady(false);
          latestRef.current.onError?.(err.message || "Unable to initialize Google Sign-In");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, dark]);

  const handleFallbackClick = () => {
    if (!clientId) {
      onError?.(
        "Google Sign-In is ready once GOOGLE_CLIENT_ID is added in your backend / Render environment variables (Authorized Origin: https://gateprep-platform.onrender.com)."
      );
      return;
    }
    window.google?.accounts?.id?.prompt?.();
  };

  if (clientId) {
    return (
      <div className={`w-full flex flex-col items-center ${disabled || busy ? "opacity-60 pointer-events-none" : ""}`}>
        <div ref={btnContainerRef} className="w-full max-w-full overflow-hidden flex justify-center min-h-[42px]" />
        {!gsiReady && (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={handleFallbackClick}
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2.5 transition"
          >
            <GoogleIcon />
            {busy ? "Signing in with Google..." : label}
          </button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || busy || !configLoaded}
      onClick={handleFallbackClick}
      className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2.5 transition disabled:opacity-60"
    >
      <GoogleIcon />
      {label}
    </button>
  );
}
