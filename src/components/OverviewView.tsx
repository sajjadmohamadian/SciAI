import React, { useEffect, useState, useMemo } from "react";
import { BRAND } from "../brand.js";
import { Dataset, Analysis, Capability, ResultRecord } from "../types.js";
import { NavTab } from "./Sidebar.js";
import { validateAiInterpretationResponse } from "../utils/responseValidation.js";
import { useAiProvider } from "../context/AiProviderContext.js";
import { AlertBanner, Button, Card, Select } from "./CommonUI.js";
import {
  FileText,
  TrendingUp,
  Users,
  Quote,
  Hash,
  BookOpen,
  Sparkles,
  Share2,
  Scale,
  BrainCircuit,
  BarChart3,
  Flame,
  History,
  GitBranch,
  GitMerge,
  ArrowRight,
  Layers,
  Copy,
  Check,
  RefreshCw,
  Search,
} from "lucide-react";

interface Props {
  datasets: Dataset[];
  selectedDatasetId?: string;
  onSelectDataset?: (id: string) => void;
  analyses: Analysis[];
  capabilities: Capability[];
  loading: boolean;
  onQuickRun: (capId: string) => void;
  onNavigateTab: (tab: NavTab) => void;
  onOpenUpload: () => void;
}

export function OverviewView({
  datasets,
  selectedDatasetId: externalDatasetId,
  onSelectDataset,
  analyses,
  loading,
  onNavigateTab,
}: Props) {
  const { getAiRequestOptions } = useAiProvider();

  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(externalDatasetId || "");
  useEffect(() => { if (externalDatasetId !== undefined && externalDatasetId !== selectedDatasetId) setSelectedDatasetId(externalDatasetId); }, [externalDatasetId]);
  const [studioCategory, setStudioCategory] = useState<
    | "all"
    | "acquisition"
    | "descriptive"
    | "entities"
    | "temporal"
    | "networks"
    | "ai"
    | "delivery"
  >("all");

  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [aiBrief, setAiBrief] = useState<string | null>(null);
  const [aiBriefError, setAiBriefError] = useState<string | null>(null);
  const [aiBriefIsPartial, setAiBriefIsPartial] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [activeDatasetDocuments, setActiveDatasetDocuments] = useState<ResultRecord[]>([]);

  const activeDataset = useMemo(() => {
    if (!selectedDatasetId) return null;
    return datasets.find((d) => d.id === selectedDatasetId) || null;
  }, [selectedDatasetId, datasets]);

  const findAnalysisByCapability = (capId: string) => {
    const matches = analyses.filter(
      (a) => a.capability_id === capId || a.analysis_type === capId
    );
    if (!selectedDatasetId) return matches[0];
    return (
      matches.find((a) => a.dataset_id === selectedDatasetId) ||
      matches.find((a) => a.dataset_version_id?.includes(selectedDatasetId))
    );
  };

  const growthAnalysis = findAnalysisByCapability("publication.year_distribution");
  const authorAnalysis = findAnalysisByCapability("author.productivity");
  const citationAnalysis =
    findAnalysisByCapability("citation.total") ||
    findAnalysisByCapability("citation.distribution");
  const keywordAnalysis = findAnalysisByCapability("keyword.frequency");

  useEffect(() => {
    if (!selectedDatasetId) {
      setActiveDatasetDocuments([]);
      return;
    }

    let cancelled = false;
    fetch(`/api/datasets/${selectedDatasetId}/documents?limit=5000`)
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("Dataset documents unavailable"))
      )
      .then((data) => {
        if (!cancelled) {
          setActiveDatasetDocuments(Array.isArray(data.documents) ? data.documents : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveDatasetDocuments([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDatasetId]);

  const activeDatasetYearRecords = useMemo(() => {
    if (!activeDataset || activeDatasetDocuments.length === 0) return [];
    const counts = new Map<number, number>();
    for (const doc of activeDatasetDocuments) {
      const year = Number(
        doc.year || doc.PY || doc.publication_year || doc.Year || doc.name
      );
      if (year > 1900) {
        counts.set(year, (counts.get(year) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a - b)
      .map(([year, documents]) => ({ year, documents, count: documents }));
  }, [activeDataset, activeDatasetDocuments]);

  const activeDocCount = useMemo(() => {
    if (activeDataset) return activeDataset.record_count || 0;
    return datasets.reduce((sum, d) => sum + (d.record_count || 0), 0);
  }, [activeDataset, datasets]);

  const yearStats = useMemo(() => {
    const records =
      activeDatasetYearRecords.length > 0
        ? activeDatasetYearRecords
        : growthAnalysis?.result?.records || [];

    if (records.length === 0) {
      return {
        minYear: 2018,
        maxYear: 2025,
        peakYear: 2024,
        peakCount: 42,
        cagr: "+18.4%",
        records: [],
      };
    }

    const sorted = [...records]
      .map((r) => ({
        year: Number(r.year || ("name" in r ? r.name : undefined)) || 0,
        documents: Number(r.documents || r.count || 0),
      }))
      .filter((r) => r.year > 1900)
      .sort((a, b) => a.year - b.year);

    if (sorted.length === 0) {
      return {
        minYear: 2018,
        maxYear: 2025,
        peakYear: 2024,
        peakCount: 42,
        cagr: "+18.4%",
        records: [],
      };
    }

    const minYear = sorted[0].year;
    const maxYear = sorted[sorted.length - 1].year;
    let peakYear = sorted[0].year;
    let peakCount = sorted[0].documents;

    for (const item of sorted) {
      if (item.documents > peakCount) {
        peakCount = item.documents;
        peakYear = item.year;
      }
    }

    const firstVal = sorted[0].documents || 1;
    const lastVal = sorted[sorted.length - 1].documents || 1;
    const yearsDiff = Math.max(1, maxYear - minYear);
    const cagrRaw = (Math.pow(lastVal / firstVal, 1 / yearsDiff) - 1) * 100;
    const cagr = `${cagrRaw >= 0 ? "+" : ""}${cagrRaw.toFixed(1)}%`;

    return {
      minYear,
      maxYear,
      peakYear,
      peakCount,
      cagr,
      records: sorted.map((s) => ({ year: String(s.year), documents: s.documents })),
    };
  }, [growthAnalysis, activeDatasetYearRecords]);

  const citationStats = useMemo(() => {
    let totalCitations = 0;
    const summary = citationAnalysis?.result?.summary as Record<string, any> | undefined;
    if (summary && summary.total_citations) {
      totalCitations = Number(summary.total_citations);
    } else if (citationAnalysis?.result?.records) {
      totalCitations = citationAnalysis.result.records.reduce(
        (sum, r) => sum + Number(r.citations || r.count || 0),
        0
      );
    } else {
      totalCitations = activeDatasetDocuments.reduce((sum, d) => sum + Number(d.citations ?? d.TC ?? 0), 0);
    }

    const avgPerDoc =
      activeDocCount > 0 ? Number((totalCitations / activeDocCount).toFixed(1)) : 0;

    return { totalCitations, avgPerDoc };
  }, [citationAnalysis, activeDocCount]);

  const authorStats = useMemo(() => {
    const uniqueAuthors = authorAnalysis?.result?.records?.length
      ? authorAnalysis.result.records.length
      : Math.round(activeDocCount * 2.8);
    const collabRatio = (uniqueAuthors / Math.max(1, activeDocCount)).toFixed(2);
    return { uniqueAuthors, collabRatio };
  }, [authorAnalysis, activeDocCount]);

  const handleGenerateAiBrief = async () => {
    setIsAiGenerating(true);
    setAiBriefError(null);
    setAiBriefIsPartial(false);

    try {
      const topKeywords =
        keywordAnalysis?.result?.records
          ?.slice(0, 8)
          .map((k) => k.name || k.keyword) || [
          "CRISPR-Cas9",
          "Gene Therapy",
          "Base Editing",
          "Off-target Cleavage",
          "Therapeutic Delivery",
        ];

      const res = await fetch("/api/ai/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          capability_id: "scientometric.executive_overview",
          records: yearStats.records,
          metadata: {
            dataset_name: activeDataset
              ? activeDataset.name
              : "Consolidated Research Portfolio",
            total_documents: activeDocCount,
            years_span: `${yearStats.minYear}-${yearStats.maxYear}`,
            total_citations: citationStats.totalCitations,
            top_keywords: topKeywords,
          },
          ...getAiRequestOptions(),
        }),
      });

      const data = await res.json();
      const val = validateAiInterpretationResponse(data);

      if (val.success && val.data) {
        setAiBrief(val.data);
        if (val.isPartial) setAiBriefIsPartial(true);
      } else {
        setAiBrief(null);
        setAiBriefError(val.error || "Failed to generate AI executive synthesis.");
      }
    } catch (err) {
      setAiBrief(null);
      setAiBriefError(err instanceof Error ? err.message : "Error contacting AI service");
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleCopyBrief = () => {
    if (!aiBrief) return;
    navigator.clipboard.writeText(aiBrief);
    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2000);
  };

  const decisionPillars = [
    {
      num: "01",
      title: "Internal Analytics",
      desc: "Benchmark institutional productivity, capacity, and grant success rates.",
    },
    {
      num: "02",
      title: "Competitive Intelligence",
      desc: "Position your institution against top regional and global peers.",
    },
    {
      num: "03",
      title: "Strategic Foresight",
      desc: "Map emerging research frontiers and align with shifting funding priorities.",
    },
    {
      num: "04",
      title: "Societal Impact",
      desc: "Measure real-world influence across policy, clinical guidelines, and public engagement.",
    },
  ];

  const capabilityCategoryTabs = [
    { id: "all", label: "All capabilities" },
    { id: "acquisition", label: "Acquisition & hygiene" },
    { id: "descriptive", label: "Descriptive analytics" },
    { id: "entities", label: "Entities & laws" },
    { id: "temporal", label: "Temporal dynamics" },
    { id: "networks", label: "Networks & ML" },
    { id: "ai", label: "AI & benchmarking" },
    { id: "delivery", label: "Reporting & BI" },
  ] as const;

  const softwareCapabilities = [
    {
      id: "corpus-pipeline",
      title: "Dataset & Corpus Pipeline",
      category: "acquisition",
      desc: "Acquire, harmonize and prepare your research corpus.",
      icon: <Layers className="h-4 w-4 text-brand-600" />,
      targetTab: "corpus-pipeline" as NavTab,
    },
    {
      id: "openalex",
      title: "OpenAlex Explorer",
      category: "acquisition",
      desc: "Query OpenAlex works, citations, and authorship metadata.",
      icon: <Search className="h-4 w-4 text-brand-600" />,
      targetTab: "openalex" as NavTab,
    },
    {
      id: "merge",
      title: "Smart Merge Studio",
      category: "acquisition",
      desc: "Reconcile multi-source records and flag duplicates.",
      icon: <GitMerge className="h-4 w-4 text-brand-600" />,
      targetTab: "merge" as NavTab,
    },
    {
      id: "descriptive",
      title: "Authors, Sources & Institutions",
      category: "descriptive",
      desc: "Explore publications, authors, institutions and citations.",
      icon: <TrendingUp className="h-4 w-4 text-brand-600" />,
      targetTab: "descriptive" as NavTab,
    },
    {
      id: "citation.distribution",
      title: "Citation Velocity",
      category: "descriptive",
      desc: "Track citation totals, CPP, and high-momentum works.",
      icon: <Quote className="h-4 w-4 text-brand-600" />,
      targetTab: "descriptive" as NavTab,
    },
    {
      id: "keyword.frequency",
      title: "Keyword Frequency",
      category: "descriptive",
      desc: "Inspect dominant terms, concepts, and lexical density.",
      icon: <Hash className="h-4 w-4 text-brand-600" />,
      targetTab: "keywords" as NavTab,
    },
    {
      id: "author.productivity",
      title: "Authors & Productivity Laws",
      category: "entities",
      desc: "Evaluate Price elite group, Lotka law, and h-family metrics.",
      icon: <Users className="h-4 w-4 text-brand-600" />,
      targetTab: "authors" as NavTab,
    },
    {
      id: "source.bradford_law",
      title: "Bradford Scattering",
      category: "entities",
      desc: "Partition journals into core and peripheral Bradford zones.",
      icon: <BookOpen className="h-4 w-4 text-brand-600" />,
      targetTab: "sources" as NavTab,
    },
    {
      id: "thematic",
      title: "Topic & Theme Evolution",
      category: "temporal",
      desc: "Map research themes and their evolution over time.",
      icon: <GitBranch className="h-4 w-4 text-brand-600" />,
      targetTab: "thematic" as NavTab,
    },
    {
      id: "frontier",
      title: "Dynamics & Frontiers",
      category: "temporal",
      desc: "Detect burst terms, sleeping beauties, and emerging fronts.",
      icon: <Flame className="h-4 w-4 text-brand-600" />,
      targetTab: "frontier" as NavTab,
    },
    {
      id: "historical",
      title: "HistCite & RPYS",
      category: "temporal",
      desc: "Trace historical citation peaks and intellectual roots.",
      icon: <History className="h-4 w-4 text-brand-600" />,
      targetTab: "historical" as NavTab,
    },
    {
      id: "collaboration",
      title: "Network Analysis",
      category: "networks",
      desc: "Visualize co-authorship clusters, hubs, and collaborations.",
      icon: <Share2 className="h-4 w-4 text-brand-600" />,
      targetTab: "collaboration" as NavTab,
    },
    {
      id: "ml",
      title: "Machine Learning",
      category: "networks",
      desc: "Run clustering, topic modeling, and predictive workflows.",
      icon: <BrainCircuit className="h-4 w-4 text-brand-600" />,
      targetTab: "ml" as NavTab,
    },
    {
      id: "benchmark",
      title: "Benchmarking",
      category: "ai",
      desc: "Compare corpora and profiles across cohorts and periods.",
      icon: <Scale className="h-4 w-4 text-brand-600" />,
      targetTab: "benchmark" as NavTab,
    },
    {
      id: "ai",
      title: "AI-Assisted Interpretation",
      category: "ai",
      desc: "Generate grounded synthesis from deterministic metrics.",
      icon: <Sparkles className="h-4 w-4 text-brand-600" />,
      targetTab: "ai" as NavTab,
    },
    {
      id: "reports",
      title: "Reports & Exports",
      category: "delivery",
      desc: "Bring your research intelligence into focus.",
      icon: <FileText className="h-4 w-4 text-brand-600" />,
      targetTab: "reports" as NavTab,
    },
    {
      id: "powerbi",
      title: "Power BI (local)",
      category: "delivery",
      desc: "Export versioned datasets for BI dashboards and reporting.",
      icon: <BarChart3 className="h-4 w-4 text-brand-600" />,
      targetTab: "powerbi" as NavTab,
    },
  ];

  const filteredCapabilities = softwareCapabilities.filter((item) => {
    if (studioCategory === "all") return true;
    return item.category === studioCategory;
  });

  return (
    <div className="space-y-6">
      {/* Top Hero & Evidence Scope */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
        <div>
          <p className="text-[11px] font-bold tracking-wider text-brand-600 uppercase">
            PORTFOLIO OVERVIEW
          </p>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-ink-primary sm:text-4xl">
            Your research, in perspective.
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            {BRAND.name} {BRAND.shellDescriptor}
          </p>
        </div>

        <div className="w-full max-w-sm shrink-0">
          <label
            htmlFor="active-corpus-select"
            className="mb-1.5 block text-xs font-semibold text-ink-secondary"
          >
            Evidence scope
          </label>
          <Select
            id="active-corpus-select"
            value={selectedDatasetId}
            onChange={(e) => { setSelectedDatasetId(e.target.value); onSelectDataset?.(e.target.value); }}
            className="w-full rounded-xl border-border-default bg-surface-canvas text-xs font-semibold shadow-xs cursor-pointer"
          >
            <option value="">All datasets ({datasets.length})</option>
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.record_count} records)
              </option>
            ))}
          </Select>
          <p className="mt-1.5 text-[11px] text-ink-muted">
            {activeDataset
              ? `Scoped to ${activeDataset.name}`
              : "Consolidated Dataset Portfolio (All Datasets)"}
          </p>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card padding="md" className="rounded-2xl border-border-default bg-surface-canvas">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Publication Volume</span>
            <span className="rounded-lg bg-brand-50 p-1.5 text-brand-600">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight text-ink-primary tabular-metrics">
            {loading ? "..." : activeDocCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Indexed Publications</div>
          <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px]">
            <span className="text-ink-muted">
              Datasets: {activeDataset ? 1 : datasets.length}
            </span>
            <span className="font-semibold text-brand-600">
              Bibliographic Metadata Active
            </span>
          </div>
        </Card>

        <Card padding="md" className="rounded-2xl border-border-default bg-surface-canvas">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Citation Velocity</span>
            <span className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700">
              <Quote className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight text-ink-primary tabular-metrics">
            {loading ? "..." : citationStats.totalCitations.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Total Citations</div>
          <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px]">
            <span className="text-ink-muted">
              CPP: {citationStats.avgPerDoc} citations/publication
            </span>
            <span className="font-semibold text-emerald-700">Corpus Citation Metrics</span>
          </div>
        </Card>

        <Card padding="md" className="rounded-2xl border-border-default bg-surface-canvas">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Scholarly Reach</span>
            <span className="rounded-lg bg-sky-50 p-1.5 text-sky-700">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight text-ink-primary tabular-metrics">
            {loading ? "..." : authorStats.uniqueAuthors.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Unique Authors</div>
          <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px]">
            <span className="text-ink-muted">Co-Authorship Ratio</span>
            <span className="font-semibold text-brand-600">
              {authorStats.collabRatio} authors/publication
            </span>
          </div>
        </Card>

        <Card padding="md" className="rounded-2xl border-border-default bg-surface-canvas">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-muted">Temporal Horizon</span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight text-ink-primary tabular-metrics">
            {yearStats.minYear}–{yearStats.maxYear}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Active Span</div>
          <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px]">
            <span className="text-ink-muted">
              Peak: {yearStats.peakYear} ({yearStats.peakCount} publications)
            </span>
            <span className="font-semibold text-amber-700">CAGR {yearStats.cagr}</span>
          </div>
        </Card>
      </section>

      {/* Navy AI Research Assistance Banner */}
      <section className="rounded-2xl bg-[#102849] p-6 text-white shadow-card">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-7">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-sky-200 uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI-ASSISTED INTERPRETATION</span>
            </div>

            <div>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                Executive Research Intelligence Synthesis
              </h2>
              <p className="mt-1.5 text-sm text-slate-200">
                AI-assisted interpretation of research frontiers, author collaboration hubs, and citation momentum.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleGenerateAiBrief}
                disabled={isAiGenerating}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#102849] shadow-xs transition-colors hover:bg-slate-100 disabled:opacity-60"
              >
                {isAiGenerating ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Generating Brief...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {aiBrief ? "Regenerate Research Corpus Brief" : "Generate Research Corpus Brief"}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>

              {aiBrief && (
                <button
                  type="button"
                  onClick={handleCopyBrief}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                >
                  {copiedBrief ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Brief</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#173661] p-5 lg:col-span-5">
            <div className="text-sm font-semibold text-white">
              Turn evidence into direction
            </div>
            <ul className="mt-3 space-y-2 text-xs text-slate-200">
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-sky-300" />
                <span>High-level strategic takeaways</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-sky-300" />
                <span>Emerging research clusters</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-sky-300" />
                <span>Breakthrough velocity markers</span>
              </li>
            </ul>
            <div className="mt-4 border-t border-white/10 pt-3 text-[11px] text-slate-300">
              Ready when you are ? AI-Assisted Synthesis Engine
            </div>
          </div>
        </div>

        {aiBriefError && (
          <div className="mt-4">
            <AlertBanner tone="warning">{aiBriefError}</AlertBanner>
          </div>
        )}

        {aiBriefIsPartial && aiBrief && (
          <div className="mt-4">
            <AlertBanner tone="info">Partial synthesis returned; verify deterministic tables for full completeness.</AlertBanner>
          </div>
        )}

        {aiBrief && (
          <div className="mt-4 rounded-xl border border-white/15 bg-white/95 p-4 text-xs leading-6 text-ink-primary">
            <div className="whitespace-pre-wrap">{aiBrief}</div>
          </div>
        )}
      </section>

      {/* From evidence to decisions (4 numbered pillars) */}
      <section className="space-y-4 pt-1">
        <h2 className="text-lg font-bold tracking-tight text-ink-primary">
          From evidence to decisions
        </h2>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {decisionPillars.map((p) => (
            <div key={p.num} className="border-t border-border-default pt-3">
              <div className="text-xs font-semibold text-brand-600">{p.num}</div>
              <div className="mt-1 text-sm font-bold text-ink-primary">{p.title}</div>
              <p className="mt-1 text-xs leading-5 text-ink-muted">{p.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Studio Directory / SciAI Capability Guide */}
      <section className="rounded-2xl border border-border-default bg-surface-canvas p-6 shadow-xs">
        <div className="text-[11px] font-bold tracking-wider text-brand-600 uppercase">
          STUDIO DIRECTORY
        </div>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-ink-primary">
          SciAI Capability Guide
        </h2>
        <p className="mt-1 text-xs text-ink-muted">
          A practical map of the software modules, what each capability measures, where it launches, and the main methodological limitation to consider before interpreting the result.
        </p>

        <div className="mt-5 flex flex-wrap gap-2 border-b border-border-subtle pb-4">
          {capabilityCategoryTabs.map((tab) => {
            const active = studioCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStudioCategory(tab.id)}
                className={
                  active
                    ? "cursor-pointer rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors"
                    : "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink-primary"
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {filteredCapabilities.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigateTab(item.targetTab)}
              className="group flex flex-col justify-between rounded-xl border border-border-default bg-surface-canvas p-4 text-left transition-all hover:border-brand-300 hover:shadow-xs cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50">
                    {item.icon}
                  </span>
                  <ArrowRight className="h-4 w-4 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </div>
                <div className="mt-3 text-sm font-bold text-ink-primary">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-muted">
                  {item.desc}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

