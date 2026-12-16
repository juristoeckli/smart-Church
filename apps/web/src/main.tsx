import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AccountSetupPage } from "./AccountSetupInvitation";
import { LegalDocuments } from "./LegalDocuments";
import "./styles.css";
import "./events.css";
import "./dark-mode.css";
import "./auth.css";
import "./community.css";

function MaintenanceRedirect() {
  useEffect(() => {
    let stopped = false;
    let checking = false;
    const check = async () => {
      if (stopped || checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const response = await fetch("/api/health", {
          cache: "no-store",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        });
        if (!stopped && response.headers.get("X-Smart-Church-Maintenance") === "1") {
          window.location.replace(window.location.href);
        }
      } catch {
        // A transient network failure should not disrupt the current session.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void check(), 5_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void check();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return null;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <>
      <MaintenanceRedirect />
      {/^\/account-setup\/?$/.test(window.location.pathname)
        ? <AccountSetupPage />
        : window.location.pathname === "/privacy-policy" || window.location.pathname === "/privacy-policy/"
          ? <LegalDocuments page="privacy" />
          : window.location.pathname === "/terms-of-service" || window.location.pathname === "/terms-of-service/"
            ? <LegalDocuments page="terms" />
            : <App />}
    </>
  </React.StrictMode>,
);
