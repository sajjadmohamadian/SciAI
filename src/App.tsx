import React, { useState, useEffect, lazy, Suspense } from "react";
import {
  Project,
  Dataset,
  Analysis,
  Capability,
} from "./types.js";
import {
  validateDashboardResponse,
  validateCapabilitiesResponse,
  validateAnalysisRunResponse,
  validateVersionsList,
} from "./utils/responseValidation.js";
import { Sidebar, NavTab } from "./components/Sidebar.js";
import { Header } from "./components/Header.js";
import { OverviewView } from "./components/OverviewView.js";
import { UploadDatasetModal } from "./components/Modals.js";
import { apiJson, getApiErrorMessage } from "./utils/apiClient.js";
import { StudioExportBoundary } from "./components/StudioExportBoundary.js";
import { useAuth } from "./context/AuthContext.js";
import { LoginView } from "./components/LoginView.js";
const CorpusPipelineStudio = lazy(() => import("./components/CorpusPipelineStudio.js").then((m) => ({ default: m.CorpusPipelineStudio })));
const DescriptiveAnalyticsStudio = lazy(() => import("./components/DescriptiveAnalyticsStudio.js").then((m) => ({ default: m.DescriptiveAnalyticsStudio })));
const EntityExplorerStudio = lazy(() => import("./components/EntityExplorerStudio.js").then((m) => ({ default: m.EntityExplorerStudio })));
const ThematicEvolutionStudio = lazy(() => import("./components/ThematicEvolutionStudio.js").then((m) => ({ default: m.ThematicEvolutionStudio })));
const FrontierDetectionStudio = lazy(() => import("./components/FrontierDetectionStudio.js").then((m) => ({ default: m.FrontierDetectionStudio })));
const HistoricalGenealogyStudio = lazy(() => import("./components/HistoricalGenealogyStudio.js").then((m) => ({ default: m.HistoricalGenealogyStudio })));
const NetworkStudio = lazy(() => import("./components/NetworkStudio.js").then((m) => ({ default: m.NetworkStudio })));
const ExportReportsStudio = lazy(() => import("./components/ExportReportsStudio.js").then((m) => ({ default: m.ExportReportsStudio })));
const MachineLearningStudio = lazy(() => import("./components/MachineLearningStudio.js").then((m) => ({ default: m.MachineLearningStudio })));
const ComparativeBenchmarkingStudio = lazy(() => import("./components/ComparativeBenchmarkingStudio.js").then((m) => ({ default: m.ComparativeBenchmarkingStudio })));
const PowerBIConnectorStudio = lazy(() => import("./components/PowerBIConnectorStudio.js").then((m) => ({ default: m.PowerBIConnectorStudio })));
const AdminUsersView = lazy(() => import("./components/AdminUsersView.js").then((m) => ({ default: m.AdminUsersView })));
import { AiProviderProvider } from "./context/AiProviderContext.js";
import { AlertBanner, Button, Input } from "./components/CommonUI.js";
import { KeyRound } from "lucide-react";

export default function App() {
  const { user, authEnabled, loading } = useAuth();
  if (loading)
    return (
      <div
        role="status"
        className="flex min-h-screen items-center justify-center bg-surface-canvas text-sm font-medium text-ink-muted"
      >
        Loading secure session…
      </div>
    );
  if (authEnabled && !user) return <LoginView />;
  if (authEnabled && user?.must_change_password) return <PasswordChangeGate />;
  return (
    <AiProviderProvider>
      <WorkspaceApp />
    </AiProviderProvider>
  );
}

function PasswordChangeGate() {
  const { changePassword, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-dark px-4 py-8">
      <form
        className="w-full max-w-md rounded-3xl border border-border-default bg-surface-canvas p-8 shadow-elevated"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await changePassword(current, next);
            setCurrent("");
            setNext("");
          } catch (err) {
            setError(getApiErrorMessage(err, "Password change failed."));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-500/25 bg-ink-primary text-white">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-ink-primary">
              Change your temporary password
            </h1>
            <p className="mt-0.5 text-xs text-ink-muted">
              Choose a new password before entering the workspace.
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4">
            <AlertBanner tone="danger">{error}</AlertBanner>
          </div>
        )}

        <div className="space-y-4">
          <Input
            label="Current password"
            required
            autoComplete="current-password"
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <Input
            label="New password (8+ characters)"
            required
            minLength={8}
            autoComplete="new-password"
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </div>

        <div className="mt-6 space-y-3">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy}
            disabled={busy}
            className="w-full"
          >
            {busy ? "Updating…" : "Update password"}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void logout()}
            className="w-full cursor-pointer py-1 text-center text-xs font-semibold text-ink-muted transition-colors hover:text-brand-500 hover:underline disabled:opacity-50"
          >
            Sign out
          </button>
        </div>
      </form>
    </main>
  );
}


// Optional password-change dialog for authenticated users.
function PasswordChangeDialog({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    if (next.length < 8) {
      setError("The new password must contain at least 8 characters.");
      return;
    }
    if (next !== confirm) {
      setError("The new passwords do not match.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await changePassword(current, next);
      onSuccess();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, "Password change failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-4 rounded-2xl border border-border-default bg-surface-canvas p-6 shadow-elevated"
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-dialog-title"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="password-dialog-title" className="text-lg font-bold text-ink-primary">
            Change password
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-ink-muted hover:bg-surface-subtle disabled:opacity-50"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <label className="block space-y-1 text-sm text-ink-secondary">
          <span>Current password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            className="w-full rounded-xl border border-border-default bg-surface-canvas px-3 py-2 text-ink-primary"
          />
        </label>

        <label className="block space-y-1 text-sm text-ink-secondary">
          <span>New password (at least 8 characters)</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            className="w-full rounded-xl border border-border-default bg-surface-canvas px-3 py-2 text-ink-primary"
          />
        </label>

        <label className="block space-y-1 text-sm text-ink-secondary">
          <span>Confirm new password</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className="w-full rounded-xl border border-border-default bg-surface-canvas px-3 py-2 text-ink-primary"
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600">{error}</p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm text-ink-secondary hover:bg-surface-subtle disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-ink-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Updating…" : "Update password"}
          </button>
        </div>
      </form>
    </div>
  );
}
function WorkspaceApp() {
  const { user, authEnabled, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [project, setProject] = useState<Project | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string>("");

  const [modal, setModal] = useState<"upload" | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [syncingOrcid, setSyncingOrcid] = useState(false);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>("");
  const [passwordChangeOpen, setPasswordChangeOpen] = useState(false);

  const selectedDataset =
    datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const [projectsRes, capsRes] = await Promise.all([
        fetch("/api/projects"),
        fetch("/api/analysis/capabilities"),
      ]);
      const projectsPayload = projectsRes.ok ? await projectsRes.json().catch(() => null) : null;
      const projectsList = Array.isArray(projectsPayload)
        ? projectsPayload
        : Array.isArray(projectsPayload?.projects)
          ? projectsPayload.projects
          : [];
      const activeProjectId = projectsList[0]?.id || "default";
      const dashRes = await fetch(`/projects/${encodeURIComponent(activeProjectId)}/dashboard`);

      const dashData = dashRes.ok ? await dashRes.json() : null;
      const capsData = capsRes.ok ? await capsRes.json() : [];

      const valDash = validateDashboardResponse(dashData);
      if (valDash.success && valDash.data) {
        setProject(valDash.data.project);
        setDatasets(valDash.data.datasets);
        setAnalyses(valDash.data.analyses);
        setSelectedDatasetId((current) =>
          valDash.data.datasets.some((dataset) => dataset.id === current)
            ? current
            : valDash.data.datasets[0]?.id || ""
        );
      } else {
        setMessage(valDash.error || "Dashboard payload is malformed.");
      }

      setCapabilities(validateCapabilitiesResponse(capsData));
    } catch (err) {
      console.error("Failed to load SciAI dashboard:", err);
      setMessage("Failed to connect to backend server.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const quickRunCapability = async (
    capabilityId: string,
    customDatasetId?: string,
    parameters?: Record<string, unknown>
  ): Promise<Analysis | null> => {
    const dsId = customDatasetId || selectedDatasetId || datasets[0]?.id;
    const targetDataset = datasets.find((d) => d.id === dsId);
    if (!targetDataset) {
      if (!datasets.length) setModal("upload");
      else setMessage("Cannot execute: the selected dataset is unavailable.");
      return null;
    }

    try {
      const vRes = await fetch(`/datasets/${targetDataset.id}/versions`);
      if (!vRes.ok) {
        setMessage(
          `Cannot execute: failed to load versions for dataset "${targetDataset.name}".`
        );
        return null;
      }
      const vData = await vRes.json();
      const safeList = validateVersionsList(vData);
      const version = safeList.find((v) => v.dataset_id === targetDataset.id);

      if (!version?.id) {
        setMessage(
          `Cannot execute: dataset "${targetDataset.name}" has no snapshot versions.`
        );
        return null;
      }

      const newAnalysis = await apiJson<any>("/api/analyses/run", {
        project_id: project?.id,
        dataset_version_id: version.id,
        capability_id: capabilityId,
        parameters: parameters || {},
      });

      const valAnalysis = validateAnalysisRunResponse(newAnalysis);
      if (valAnalysis.success && valAnalysis.data) {
        const analysis = valAnalysis.data;
        setAnalyses((previous) => [
          analysis,
          ...previous.filter((item) => item.id !== analysis.id),
        ]);
        setMessage("");
        return analysis;
      }
      setMessage(
        valAnalysis.error || "Execution returned invalid analysis structure."
      );
      return null;
    } catch (err: unknown) {
      console.error("Quick run failed:", err);
      setMessage(
        getApiErrorMessage(err, "Failed to execute analysis on server")
      );
      return null;
    }
  };

  const handleSyncMyOrcid = async () => {
    if (!user?.orcid || syncingOrcid) return;
    setSyncingOrcid(true);
    try {
      const result = await apiJson<{
        success: boolean;
        dataset: { id: string; name: string };
        documents_count: number;
      }>("/api/orcid/import", {
        orcid: user.orcid,
        enrich_openalex: true,
      });
      await loadDashboard();
      setSelectedDatasetId(result.dataset.id);
      setMessage(`Synced ${result.documents_count} publications from ORCID (${user.orcid}) into "${result.dataset.name}".`);
    } catch (err) {
      setMessage(getApiErrorMessage(err, "Failed to sync ORCID corpus."));
    } finally {
      setSyncingOrcid(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-subtle/50 font-sans text-ink-primary antialiased selection:bg-brand-500 selection:text-white">
      <Sidebar
        isAdmin={authEnabled && user?.role === "admin"}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        project={project || undefined}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onRequestPasswordChange={() => setPasswordChangeOpen(true)}
      />

      <div className="w-full lg:pl-64">
        <Header
          activeTab={activeTab}
          onRefresh={loadDashboard}
          onToggleMobileNav={() => setMobileNavOpen((prev) => !prev)}
          datasets={datasets}
          selectedDatasetId={selectedDataset?.id}
          onSelectDataset={setSelectedDatasetId}
          onOpenUpload={() => setModal("upload")}
          onLogout={authEnabled ? () => void logout() : undefined}
          userRole={user?.role}
          organizationName={user?.organization_name}
          userOrcid={user?.orcid}
          syncingOrcid={syncingOrcid}
          onSyncMyOrcid={handleSyncMyOrcid}
        />

        <main className="mx-auto max-w-[1600px] px-5 py-8 sm:px-8">
          {message && (
            <div className="mb-6 flex items-center justify-between rounded-xl border border-border-default bg-surface-canvas px-4 py-3 text-xs font-semibold text-ink-secondary shadow-card">
              <span>{message}</span>
              <button
                type="button"
                onClick={() => setMessage("")}
                className="cursor-pointer text-ink-subtle transition-colors hover:text-ink-primary"
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </div>
          )}

          <Suspense fallback={<div role="status" className="rounded-2xl border border-border-default bg-surface-canvas p-10 text-center text-xs font-semibold text-ink-muted">Loading research studio...</div>}><StudioExportBoundary key={activeTab} studio={activeTab}>
            {activeTab === "overview" && (
              <div className="space-y-8">
                <OverviewView
                  datasets={datasets}
                  selectedDatasetId={selectedDataset?.id}
                  onSelectDataset={setSelectedDatasetId}
                  analyses={analyses}
                  capabilities={capabilities}
                  loading={loading}
                  onQuickRun={quickRunCapability}
                  onNavigateTab={(tab) => {
                    setActiveTab(tab);
                    if (tab === "openalex") {
                      setMessage(
                        "OpenAlex Explorer launched inside Dataset & Corpus Pipeline."
                      );
                    } else if (tab === "merge") {
                      setMessage(
                        "Smart Merge Studio launched inside Dataset & Corpus Pipeline."
                      );
                    } else {
                      setMessage("");
                    }
                  }}
          onOpenUpload={() => setModal("upload")}
                />
              </div>
            )}

            {(activeTab === "corpus-pipeline" ||
              activeTab === "data-hygiene" ||
              activeTab === "datasets" ||
              activeTab === "openalex" ||
              activeTab === "merge") && (
              <CorpusPipelineStudio
                datasets={datasets}
                selectedDatasetId={selectedDataset?.id}
                onSelectDataset={setSelectedDatasetId}
          onOpenUpload={() => setModal("upload")}
                onOpenDescriptive={(datasetId) => {
                  setSelectedDatasetId(datasetId);
                  setActiveTab("descriptive");
                }}
                onRefreshData={loadDashboard}
                onDatasetDeleted={(deletedIds) => {
                  setDatasets((current) =>
                    current.filter(
                      (dataset) => !deletedIds.includes(dataset.id)
                    )
                  );
                  setSelectedDatasetId((current) =>
                    deletedIds.includes(current)
                      ? datasets.find(
                          (dataset) => !deletedIds.includes(dataset.id)
                        )?.id || ""
                      : current
                  );
                  setMessage(
                    `${deletedIds.length} dataset${deletedIds.length === 1 ? "" : "s"} successfully deleted.`
                  );
                  loadDashboard();
                }}
                initialStep={
                  activeTab === "openalex"
                    ? "openalex"
                    : activeTab === "merge"
                      ? "merge"
                      : activeTab === "data-hygiene"
                        ? "hygiene"
                        : "repository"
                }
              />
            )}

            {(activeTab === "descriptive" || activeTab === "analyses") && (
              <DescriptiveAnalyticsStudio
                datasets={datasets}
                selectedDatasetId={selectedDataset?.id}
                onSelectDataset={setSelectedDatasetId}
                onQuickRun={quickRunCapability}
              />
            )}

            {(activeTab === "entities" ||
              activeTab === "authors" ||
              activeTab === "sources" ||
              activeTab === "keywords") && (
              <EntityExplorerStudio
                datasets={datasets}
                selectedDatasetId={selectedDataset?.id}
                onSelectDataset={setSelectedDatasetId}
                focusDimension={activeTab === "sources" ? "sources" : "authors"}
                focusKey={activeTab}
                onQuickRun={quickRunCapability}
              />
            )}

            {activeTab === "thematic" && (
              <ThematicEvolutionStudio
                datasets={datasets}
                onSelectDataset={setSelectedDatasetId}
                activeDatasetId={selectedDataset?.id}
                onNavigateToFrontier={() => setActiveTab("frontier")}
              />
            )}

            {activeTab === "frontier" && (
              <FrontierDetectionStudio
                datasets={datasets}
                onSelectDataset={setSelectedDatasetId}
                activeDatasetId={selectedDataset?.id}
              />
            )}

            {activeTab === "historical" && (
              <HistoricalGenealogyStudio
                datasets={datasets}
                onSelectDataset={setSelectedDatasetId}
              />
            )}

            {activeTab === "collaboration" && (
              <NetworkStudio
                datasets={datasets}
                selectedDatasetId={selectedDataset?.id}
                onSelectDataset={setSelectedDatasetId}
              />
            )}

            {activeTab === "ml" && (
              <MachineLearningStudio
                dataset={selectedDataset}
                datasets={datasets}
                onSelectDataset={setSelectedDatasetId}
                analyses={analyses}
                onTriggerAnalysis={async (capId) => {
                  await quickRunCapability(capId, selectedDataset?.id);
                }}
              />
            )}

            {activeTab === "benchmark" && (
              <ComparativeBenchmarkingStudio datasets={datasets} />
            )}

            {activeTab === "powerbi" && (
              <PowerBIConnectorStudio
                datasets={datasets}
                selectedDatasetId={selectedDataset?.id}
                onSelectDataset={setSelectedDatasetId}
                analyses={analyses}
              />
            )}

            {(activeTab === "reports" || activeTab === "ai") && (
              <ExportReportsStudio
                key={activeTab}
                dataset={selectedDataset}
                datasets={datasets}
                onSelectDataset={setSelectedDatasetId}
                analyses={analyses}
                initialMode={activeTab === "ai" ? "question_driven_ai" : "packages_and_auto"}
                onNavigateToPowerBI={() => setActiveTab("powerbi")}
                onNavigateToAI={() => setActiveTab("ai")}
              />
            )}
          </StudioExportBoundary></Suspense>
          {activeTab === "admin" && authEnabled && user?.role === "admin" && (
            <Suspense fallback={<div role="status" className="p-8 text-center text-xs text-ink-muted">Loading administration...</div>}><AdminUsersView /></Suspense>
          )}
        </main>
      </div>

      {modal === "upload" && (
        <UploadDatasetModal
          onClose={() => setModal(null)}
          onUploadSuccess={(msg) => {
            setMessage(msg);
            loadDashboard();
          }}
        />
      )}

      {passwordChangeOpen && (
        <PasswordChangeDialog
          onClose={() => setPasswordChangeOpen(false)}
          onSuccess={() => setMessage("Password changed successfully.")}
        />
      )}
    </div>
  );
}
