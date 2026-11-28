import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BookMarked,
  CalendarClock,
  ClipboardCheck,
  FolderUp,
  LogOut,
  Menu,
  MessageSquareText,
  TrendingUp,
  X,
} from "lucide-react";
import { api, clearAuthSession, getStoredUser, getToken, setAuthSession } from "./api";
import TopicChat from "./components/TopicChat";
import { SecondaryButton } from "./components/ui";
import Dashboard from "./pages/Dashboard";
import GapReport from "./pages/GapReport";
import Login from "./pages/Login";
import Quiz from "./pages/Quiz";
import RevisionPlan from "./pages/RevisionPlan";
import Upload from "./pages/Upload";

const NAV_GROUPS = [
  {
    label: "Diagnosis",
    items: [
      { id: "gap-report", label: "Gap report", icon: Activity },
      { id: "quiz", label: "Diagnostic quiz", icon: ClipboardCheck },
      { id: "plan", label: "Revision plan", icon: CalendarClock },
    ],
  },
  {
    label: "Study desk",
    items: [
      { id: "upload", label: "Materials & topics", icon: FolderUp },
      { id: "progress", label: "Progress & RAG", icon: TrendingUp },
    ],
  },
];

export default function App() {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getToken());
  const [activePage, setActivePage] = useState("gap-report");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [documents, setDocuments] = useState([]);
  const [topics, setTopics] = useState([]);
  const [gapReport, setGapReport] = useState(null);
  const [revisionPlan, setRevisionPlan] = useState(null);
  const [progress, setProgress] = useState([]);
  const [ragSpec, setRagSpec] = useState(null);
  const [loading, setLoading] = useState(false);

  const [quizTopicIds, setQuizTopicIds] = useState([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatTopic, setChatTopic] = useState("");

  const loadWorkspace = useCallback(async () => {
    if (!getToken()) return;
    setLoading(true);
    try {
      const [me, docs, tops, report, plan, prog, spec] = await Promise.all([
        api.me(),
        api.listDocuments(),
        api.listTopics(),
        api.getGapReport(),
        api.getRevisionPlan(),
        api.getProgress(),
        api.getRagArchitecture(),
      ]);
      setUser(me);
      setDocuments(docs);
      setTopics(tops);
      setGapReport(report);
      setRevisionPlan(plan);
      setProgress(prog);
      setRagSpec(spec);
    } catch {
      clearAuthSession();
      setToken("");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      loadWorkspace();
    }
  }, [token, loadWorkspace]);

  function handleAuthSuccess(newToken, newUser) {
    setAuthSession(newToken, newUser);
    setToken(newToken);
    setUser(newUser);
    setActivePage("gap-report");
  }

  function handleLogout() {
    clearAuthSession();
    setToken("");
    setUser(null);
  }

  function handleStartQuiz(topicIds) {
    setQuizTopicIds(topicIds || []);
    setActivePage("quiz");
    setMobileMenuOpen(false);
  }

  function handleExplainTopic(topicName) {
    setChatTopic(topicName || "");
    setChatOpen(true);
  }

  if (!token || !user) {
    return <Login onSuccess={handleAuthSuccess} />;
  }

  const weakCount = gapReport?.weak_count ?? 0;

  return (
    <div className="min-h-screen bg-paper-bg text-ink-primary flex">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-ink-primary/20 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-30 h-screen w-64 shrink-0 bg-paper-sidebar hairline-r flex flex-col justify-between p-4 transition-transform duration-200 ease-unslop ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div>
          <div className="h-10 px-2 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-[6px] bg-ink-accent text-[#fdfbf7] flex items-center justify-center">
                <BookMarked size={15} strokeWidth={1.5} />
              </div>
              <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink-primary">
                GapFinder AI
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden w-8 h-8 rounded-[6px] flex items-center justify-center text-ink-muted hover:text-ink-primary"
              aria-label="Close navigation"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>

          <nav className="mt-4">
            {NAV_GROUPS.map((group, gIdx) => (
              <div key={group.label} className={gIdx > 0 ? "mt-6" : ""}>
                <div className="px-2 mb-2 text-[12px] font-medium text-ink-muted">
                  {group.label}
                </div>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActivePage(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full h-9 px-2.5 rounded-[8px] flex items-center justify-between text-[14px] transition-colors duration-150 ease-unslop ${
                          active
                            ? "bg-paper-card text-ink-primary font-medium hairline shadow-[0_1px_2px_rgba(31,27,22,0.04)]"
                            : "text-ink-secondary hover:text-ink-primary hover:bg-paper-hover/60"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-4 flex items-center justify-center shrink-0">
                            <Icon
                              size={16}
                              strokeWidth={1.5}
                              className={active ? "text-ink-accent" : "text-ink-muted"}
                            />
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === "gap-report" && weakCount > 0 && (
                          <span className="font-mono text-[12px] text-diag-weak tabular-nums">
                            {weakCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        <div className="space-y-3 pt-4 hairline-t">
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="w-full h-9 px-3 rounded-[8px] bg-paper-card hairline flex items-center gap-2.5 text-[13px] font-medium text-ink-primary hover:bg-paper-hover transition-colors duration-150"
          >
            <MessageSquareText size={16} strokeWidth={1.5} className="text-ink-accent" />
            <span>Explain this topic</span>
          </button>

          <div className="px-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink-primary truncate">{user.name}</div>
              <div className="font-mono text-[11px] text-ink-muted truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="w-8 h-8 rounded-[6px] flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-paper-hover transition-colors duration-150 shrink-0"
            >
              <LogOut size={15} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="lg:hidden h-14 px-4 hairline-b bg-paper-bg flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-2 text-[14px] font-medium text-ink-primary"
          >
            <Menu size={18} strokeWidth={1.5} />
            <span>GapFinder AI</span>
          </button>
          <SecondaryButton onClick={() => setChatOpen(true)} className="h-8 px-3 text-[13px]">
            <MessageSquareText size={14} strokeWidth={1.5} className="text-ink-accent" />
            <span>Tutor</span>
          </SecondaryButton>
        </div>

        <main className="flex-1 w-full max-w-[1320px] mx-auto p-6 lg:p-8">
          {activePage === "gap-report" && (
            <GapReport
              report={gapReport}
              loading={loading}
              onStartQuiz={handleStartQuiz}
              onExplainTopic={handleExplainTopic}
              onNavigate={setActivePage}
            />
          )}

          {activePage === "quiz" && (
            <Quiz
              topics={topics}
              preselectedTopicIds={quizTopicIds}
              onQuizSubmitted={loadWorkspace}
              onNavigate={setActivePage}
              onExplainTopic={handleExplainTopic}
            />
          )}

          {activePage === "plan" && (
            <RevisionPlan
              plan={revisionPlan}
              loading={loading}
              onPlanUpdated={(updated) => setRevisionPlan(updated)}
              onStartQuiz={handleStartQuiz}
              onExplainTopic={handleExplainTopic}
            />
          )}

          {activePage === "upload" && (
            <Upload
              documents={documents}
              topics={topics}
              onDataChanged={loadWorkspace}
              onExplainTopic={handleExplainTopic}
            />
          )}

          {activePage === "progress" && (
            <Dashboard
              progress={progress}
              documents={documents}
              ragSpec={ragSpec}
            />
          )}
        </main>
      </div>

      <TopicChat
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        topics={topics}
        initialTopic={chatTopic}
      />
    </div>
  );
}
