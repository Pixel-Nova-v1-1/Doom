import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Lock, LogOut, ShieldCheck, X } from "lucide-react";
import { ApiError, havenApi } from "../api/client";
import type { AuthSession } from "../types/haven";

interface OperatorModalProps {
  open: boolean;
  session: AuthSession;
  onClose: () => void;
  onSessionChange: (next: AuthSession) => void;
}

export function OperatorModal({ open, session, onClose, onSessionChange }: OperatorModalProps) {
  const [username, setUsername] = useState("commander");
  const [roleChoice, setRoleChoice] = useState("commander");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const next = await havenApi.login(username.trim(), password);
      setPassword("");
      onSessionChange(next);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setError(null);
    setBusy(true);
    try {
      const next = await havenApi.logout();
      onSessionChange(next);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="overlay-backdrop center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="op-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-panel"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="surface-header">
              <h2 id="op-modal-title" className="surface-title">
                {session.authenticated ? (
                  <ShieldCheck size={15} color="#22b383" />
                ) : (
                  <Lock size={15} color="#b69a62" />
                )}
                Operator Authentication
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClose}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>

            <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {session.authenticated ? (
                <>
                  <div className="notice-banner notice-emerald">
                    <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      Signed in as <strong className="mono">{session.username}</strong> ({session.role}).
                      Shelter overrides, alert acknowledgements, registration status updates, and
                      unmasked registry records are enabled.
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--color-silver-muted)" }}>
                    Session expires: {session.expires_at ? new Date(session.expires_at).toLocaleString() : "N/A"}
                  </div>
                  {error && <div className="notice-banner notice-red">{error}</div>}
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                    <button type="button" className="btn" onClick={onClose}>
                      Keep Session
                    </button>
                    <button type="button" className="btn btn-gold" onClick={handleLogout} disabled={busy}>
                      <LogOut size={14} />
                      {busy ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <p style={{ margin: 0, fontSize: "12.5px", color: "var(--color-silver)" }}>
                    Map exploration, route planning, shelter lookup, and group intake work without
                    sign-in. Authenticate to perform operator-only mutations or view unmasked names.
                  </p>
                  <div className="notice-banner notice-amber" style={{ fontSize: "11.5px" }}>
                    <div>
                      Use <code className="mono">HAVEN_OPERATOR_PASSWORD</code> from{" "}
                      <code className="mono">backend/.env</code>, or the ephemeral random passcode
                      printed to the backend console in development mode.
                    </div>
                    <div className="field-group">
                      <label htmlFor="op-role" className="field-label">Demo role</label>
                      <select
                        id="op-role"
                        className="field-input"
                        value={roleChoice}
                        onChange={(e) => {
                          const role = e.target.value;
                          setRoleChoice(role);
                          setUsername(role === "shelter_manager" ? "shelter_mgr" : role === "field_team" ? "field_team" : role === "citizen" ? "citizen" : "commander");
                        }}
                      >
                        <option value="commander">Commander</option>
                        <option value="shelter_manager">Shelter Manager · SHL-001</option>
                        <option value="field_team">Field Team</option>
                        <option value="citizen">Citizen</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="op-user" className="field-label">
                      Username
                    </label>
                    <input
                      id="op-user"
                      className="field-input"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      required
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="op-pass" className="field-label">
                      Passcode
                    </label>
                    <input
                      id="op-pass"
                      type="password"
                      className="field-input"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </div>
                  {error && <div className="notice-banner notice-red">{error}</div>}
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" }}>
                    <button type="button" className="btn" onClick={onClose}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                      {busy ? "Verifying..." : "Sign In"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
