import React from "react";
import { BRAND } from "../brand.js";
import { NavTab } from "./Sidebar.js";
import { Menu, LogOut, RefreshCw, Plus, Database, Building2 } from "lucide-react";
import { Dataset } from "../types.js";

interface Props {
  activeTab: NavTab;
  onToggleMobileNav?: () => void;
  onRefresh?: () => void;
  onLogout?: () => void;
  onOpenUpload?: () => void;
  userRole?: "admin" | "user";
  datasets?: Dataset[];
  selectedDatasetId?: string;
  onSelectDataset?: (id: string) => void;
  organizationName?: string | null;
  userOrcid?: string | null;
  syncingOrcid?: boolean;
  onSyncMyOrcid?: () => void;
}

export function Header({
  activeTab,
  onToggleMobileNav,
  onLogout,
  onOpenUpload,
  datasets = [],
  selectedDatasetId,
  onSelectDataset,
  organizationName,
  userOrcid,
  syncingOrcid,
  onSyncMyOrcid,
}: Props) {
  const titles: Record<NavTab, { label: string }> = {
    overview: { label: "Overview" },
    "corpus-pipeline": { label: "Dataset & Corpus Pipeline" },
    "data-hygiene": { label: "Dataset & Corpus Pipeline" },
    datasets: { label: "Dataset & Corpus Pipeline" },
    openalex: { label: "Dataset & Corpus Pipeline" },
    merge: { label: "Dataset & Corpus Pipeline" },
    descriptive: { label: "Descriptive & Entity Analytics" },
    analyses: { label: "Descriptive & Entity Analytics" },
    entities: { label: "Entity Explorer" },
    authors: { label: "Entity Explorer" },
    sources: { label: "Entity Explorer" },
    keywords: { label: "Entity Explorer" },
    thematic: { label: "Thematic Evolution" },
    frontier: { label: "Dynamics & Frontier Detection" },
    historical: { label: "HistCite & RPYS" },
    collaboration: { label: "Network Analysis" },
    ml: { label: "Machine Learning" },
    benchmark: { label: "Comparative Benchmarking" },
    powerbi: { label: "Power BI Connector" },
    reports: { label: "Executive Reports" },
    ai: { label: "AI Research Assistance" },
    admin: { label: "User Administration" },
  };

  const current = titles[activeTab] || titles.overview;

  return (
    <header className="sticky top-0 z-20 border-b border-border-default bg-surface-canvas/95 backdrop-blur-xs">
      <div className="flex h-16 items-center justify-between gap-4 px-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          {onToggleMobileNav && (
            <button
              type="button"
              aria-label="Open navigation"
              onClick={onToggleMobileNav}
              className="rounded-xl border border-transparent p-1.5 text-ink-secondary transition-colors hover:border-border-default hover:bg-surface-subtle hover:text-ink-primary lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}

          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-xs">
            <span className="truncate font-medium text-ink-muted">{BRAND.name}</span>
            <span className="text-ink-subtle">/</span>
            <span className="truncate font-bold text-ink-primary">{current.label}</span>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {organizationName && (
            <div
              title="Active Organization Workspace"
              className="hidden lg:flex items-center gap-1.5 rounded-xl border border-brand-500/20 bg-brand-500/10 px-2.5 py-1.5 text-xs font-bold text-brand-700"
            >
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-44 truncate">{organizationName}</span>
            </div>
          )}
          {datasets.length > 0 && onSelectDataset && (
            <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-border-default bg-surface-subtle px-2.5 py-1.5 text-xs">
              <Database className="h-3.5 w-3.5 shrink-0 text-brand-500" />
              <select
                aria-label="Global Active Dataset"
                value={selectedDatasetId || datasets[0]?.id || ""}
                onChange={(e) => onSelectDataset(e.target.value)}
                className="max-w-56 truncate bg-transparent font-bold text-ink-primary focus:outline-none cursor-pointer"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.record_count ?? 0})
                  </option>
                ))}
              </select>
            </div>
          )}
          {userOrcid && onSyncMyOrcid && (
            <button
              type="button"
              onClick={onSyncMyOrcid}
              disabled={syncingOrcid}
              title={`Connected ORCID: ${userOrcid} ? Click to sync publications`}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingOrcid ? "animate-spin" : ""}`} />
              <span>{syncingOrcid ? "Syncing ORCID..." : "Sync My ORCID Corpus"}</span>
            </button>
          )}

          {onOpenUpload && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Upload dataset</span>
            </button>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-border-default bg-surface-canvas text-ink-secondary transition-colors hover:border-status-danger-border hover:bg-status-danger-bg hover:text-status-danger-text cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
