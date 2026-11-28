import React, { useState } from "react";
import { ArrowRight, BookMarked, CheckCircle2 } from "lucide-react";
import { api } from "../api";
import { PrimaryButton, SecondaryButton } from "../components/ui";

export default function Login({ onSuccess }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("student@demo.com");
  const [password, setPassword] = useState("demo123");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login(email, password)
          : await api.register(name, email, password);
      onSuccess(res.token, res.user);
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setError("");
    setEmail("student@demo.com");
    setPassword("demo123");
    setLoading(true);
    try {
      const res = await api.login("student@demo.com", "demo123");
      onSuccess(res.token, res.user);
    } catch (err) {
      setError(err.message || "Demo login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper-bg text-ink-primary flex flex-col justify-center px-6 py-12">
      <div className="w-full max-w-[960px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] bg-ink-accent text-[#fdfbf7] flex items-center justify-center">
              <BookMarked size={16} strokeWidth={1.5} />
            </div>
            <span className="text-[17px] font-semibold tracking-[-0.01em] text-ink-primary">
              GapFinder AI
            </span>
          </div>

          <h1 className="font-display text-[36px] sm:text-[42px] leading-[1.1] font-medium text-ink-primary tracking-[-0.02em]">
            Find what you don't know before the exam
          </h1>

          <p className="text-[15px] leading-6 text-ink-secondary max-w-[44ch]">
            Upload your syllabus, textbook chapters, and past papers. GapFinder AI tests your understanding with source-cited questions, diagnoses weak topics, and builds an adaptive revision schedule.
          </p>

          <div className="space-y-3 pt-2">
            {[
              "Extracts a weighted syllabus tree from past exam papers",
              "Generates diagnostic questions cited to exact file and page",
              "Updates your daily revision plan as your scores improve",
            ].map((line) => (
              <div key={line} className="flex items-start gap-2.5 text-[14px] text-ink-secondary">
                <CheckCircle2 size={16} strokeWidth={1.5} className="text-ink-accent shrink-0 mt-0.5" />
                <span>{line}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="card-surface rounded-[16px] p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between hairline-b pb-4">
              <div>
                <h2 className="text-[18px] font-medium text-ink-primary">
                  {mode === "login" ? "Sign in to your study desk" : "Create a student account"}
                </h2>
                <p className="text-[13px] text-ink-secondary mt-0.5">
                  {mode === "login"
                    ? "Your uploaded materials, attempts, and plans are saved"
                    : "Start a fresh workspace for your own course files"}
                </p>
              </div>
            </div>

            {error && (
              <div className="rounded-[8px] px-3.5 py-2.5 bg-[#b9382e]/[0.08] text-diag-weak text-[13px] hairline">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-ink-secondary" htmlFor="name">
                    Full name
                  </label>
                  <input
                    id="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Mehta"
                    className="w-full h-10 px-3 rounded-[8px] bg-paper-bg text-ink-primary text-[14px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-ink-secondary" htmlFor="email">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@demo.com"
                  className="w-full h-10 px-3 rounded-[8px] bg-paper-bg text-ink-primary text-[14px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-ink-secondary" htmlFor="password">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-10 px-3 rounded-[8px] bg-paper-bg text-ink-primary text-[14px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
                />
              </div>

              <PrimaryButton type="submit" disabled={loading} className="w-full h-10">
                <span>{loading ? "Signing in..." : mode === "login" ? "Sign in" : "Create account"}</span>
                <ArrowRight size={16} strokeWidth={1.5} />
              </PrimaryButton>
            </form>

            <div className="pt-4 hairline-t space-y-3">
              <div className="rounded-[8px] bg-paper-raised p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[12px] font-medium text-ink-secondary">Test login account</div>
                  <div className="font-mono text-[12px] text-ink-muted tabular-nums">
                    student@demo.com · demo123
                  </div>
                </div>
                <SecondaryButton type="button" onClick={handleDemoLogin} disabled={loading}>
                  Use test account
                </SecondaryButton>
              </div>

              <button
                type="button"
                onClick={() => {
                  setError("");
                  setMode(mode === "login" ? "register" : "login");
                }}
                className="text-[13px] text-ink-secondary hover:text-ink-primary transition-colors duration-150"
              >
                {mode === "login" ? "Need a separate student profile? Create account" : "Already have an account? Sign in"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
