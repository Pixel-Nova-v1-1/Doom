import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Send, ShieldAlert, Terminal } from "lucide-react";
import { ApiError, havenApi } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type { AssistantResponse } from "../types/haven";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: AssistantResponse;
}

const QUICK_PROMPTS = [
  "Which shelters have the most capacity right now?",
  "What hazards should I avoid near Downtown or SR-520?",
  "What essential supplies should we pack in a go-bag?",
  "How do I register an anonymous evacuation group?",
];

export function AssistantPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "HAVEN Advisory Console initialized. Query live shelter capacities, district availability, simulated hazard advisories, evacuation procedures, anonymous registration, or preparedness kits.",
      meta: {
        reply: "",
        engine_mode: "RULE_BASED_LOCAL",
        engine_label: "Structured Local Advisory Engine (Rule-Based)",
        disclaimer:
          "Deterministic local lookup grounded in HAVEN SQLite records — NOT produced by a generative AI / LLM model.",
        matched_topics: ["overview"],
        referenced_shelters: [],
        referenced_incidents: [],
        suggested_prompts: QUICK_PROMPTS,
      },
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setError(null);
    setBusy(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", content: trimmed }]);
    setInput("");
    try {
      const res = await havenApi.askAssistant(trimmed);
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", content: res.reply, meta: res },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to reach advisory engine.");
    } finally {
      setBusy(false);
    }
  }

  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitMessage(input);
  }

  const latestMeta = [...messages].reverse().find((m) => m.meta)?.meta;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Advisory Console</h1>
          <p className="page-subtitle">
            Structured intelligence terminal grounded in live database state. Transparently labeled
            as rule-based when no external LLM provider is configured.
          </p>
        </div>
        <span className="status-blade amber">
          <Terminal size={12} />
          RULE-BASED LOCAL ENGINE
        </span>
      </div>

      <div className="terminal-layout">
        <section className="surface">
          <div className="surface-header">
            <h2 className="surface-title">Advisory Terminal Session</h2>
            <span className="surface-meta">LIVE DB GROUNDED</span>
          </div>

          <div className="terminal-log" aria-live="polite">
            {messages.map((msg) => (
              <div key={msg.id} className={`term-msg ${msg.role}`}>
                {msg.role === "assistant" && msg.meta && (
                  <div className="term-tag">
                    <span>{msg.meta.engine_label}</span>
                    <span>{msg.meta.engine_mode}</span>
                  </div>
                )}
                <div>{msg.content}</div>
              </div>
            ))}
            {busy && (
              <div className="term-msg assistant mono" style={{ color: "var(--color-silver-muted)" }}>
                Querying live shelter &amp; hazard tables...
              </div>
            )}
          </div>

          {error && (
            <div style={{ padding: "8px 14px" }}>
              <div className="notice-banner notice-red">{error}</div>
            </div>
          )}

          <form
            onSubmit={onFormSubmit}
            style={{
              display: "flex",
              gap: "8px",
              padding: "12px 14px",
              borderTop: "1px solid var(--border-subtle)",
              background: "#060a09",
            }}
          >
            <label htmlFor="assistant-input" className="sr-only">
              Query the advisory console
            </label>
            <input
              id="assistant-input"
              className="field-input mono"
              style={{ fontSize: "12.5px" }}
              placeholder="Query shelters in Bellevue, hazards, go-bag essentials..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}>
              <Send size={13} />
              Execute
            </button>
          </form>
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <section className="surface">
            <div className="surface-header">
              <h2 className="surface-title">Quick Directives</h2>
            </div>
            <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="route-option-btn"
                  style={{ fontSize: "12px", color: "var(--color-silver-bright)", padding: "8px 10px" }}
                  onClick={() => void submitMessage(q)}
                  disabled={busy}
                >
                  {q}
                </button>
              ))}
            </div>
          </section>

          {latestMeta && (latestMeta.referenced_shelters.length > 0 || latestMeta.referenced_incidents.length > 0) && (
            <section className="surface">
              <div className="surface-header">
                <h2 className="surface-title">Referenced Records</h2>
              </div>
              <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                {latestMeta.referenced_shelters.map((s) => (
                  <Link
                    key={s.id}
                    to={`/evacuation?shelter=${encodeURIComponent(s.id)}`}
                    className="route-option-btn"
                    style={{ textDecoration: "none", padding: "8px 10px" }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-gold-bright)" }}>
                        {s.id}
                      </span>
                      <StatusBadge value={s.status} />
                    </div>
                    <span style={{ fontSize: "12px", color: "var(--color-silver-bright)" }}>{s.name}</span>
                    <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-emerald-signal)" }}>
                      {s.remaining} open
                    </span>
                  </Link>
                ))}
                {latestMeta.referenced_incidents.map((inc) => (
                  <div key={inc.id} className="route-option-btn" style={{ cursor: "default", padding: "8px 10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-silver-muted)" }}>
                        {inc.code}
                      </span>
                      <StatusBadge value={inc.severity} />
                    </div>
                    <span style={{ fontSize: "12px", color: "var(--color-silver-bright)" }}>{inc.title}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="notice-banner notice-amber" style={{ fontSize: "11.5px" }}>
            <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Transparency &amp; Safety:</strong> Deterministic responses grounded in demo
              SQLite records, not generative AI. Not medical advice — contact local emergency
              services for urgent situations.
            </div>
          </div>

          <div className="notice-banner notice-emerald" style={{ fontSize: "11.5px" }}>
            <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              External LLM support is configured exclusively server-side via{" "}
              <code className="mono">HAVEN_LLM_PROVIDER</code> and{" "}
              <code className="mono">HAVEN_LLM_API_KEY</code>.
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
