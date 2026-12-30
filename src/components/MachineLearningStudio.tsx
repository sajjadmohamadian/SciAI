import { useState, useEffect, useRef } from "react";
import {
  BrainCircuit,
  Sliders,
  Layers,
  Sparkles,
  TrendingUp,
  Cpu,
  Target,
  RefreshCw,
  Search,
  Network,
  Share2,
  Compass,
  GitPullRequest,
  CheckCircle2,
  Info,
  Zap,
  Database,
} from "lucide-react";
import { Dataset, Analysis, ResultRecord } from "../types.js";
import { StatisticalTextClassifierStudio } from "./StatisticalTextClassifierStudio.js";
import {
  validateGnnResponse,
  validatePredictSimulatorResponse,
} from "../utils/responseValidation.js";
import { AlertBanner, Button, Card } from "./CommonUI.js";
import { apiJson, getApiErrorMessage } from "../utils/apiClient.js";

interface Props {
  dataset?: Dataset;
  datasets?: Dataset[];
  selectedDatasetId?: string;
  onSelectDataset?: (datasetId: string) => void;
  analyses: Analysis[];
  onTriggerAnalysis: (capabilityId: string, name: string) => Promise<void>;
}

function computePartitionMetrics(
  nodes: Array<{ id?: string; communityGNN?: number; communityLouvain?: number }>
): { nmi: number; ari: number } {
  const n = nodes.length;
  if (n < 2) return { nmi: 0, ari: 0 };

  const countA = new Map<number, number>();
  const countB = new Map<number, number>();
  const joint = new Map<string, number>();

  for (const node of nodes) {
    const a = Number(node.communityGNN ?? 0);
    const b = Number(node.communityLouvain ?? 0);
    countA.set(a, (countA.get(a) || 0) + 1);
    countB.set(b, (countB.get(b) || 0) + 1);
    const key = `${a}::${b}`;
    joint.set(key, (joint.get(key) || 0) + 1);
  }

  let hA = 0;
  for (const c of countA.values()) {
    const pA = c / n;
    if (pA > 0) hA -= pA * Math.log2(pA);
  }
  let hB = 0;
  for (const c of countB.values()) {
    const pB = c / n;
    if (pB > 0) hB -= pB * Math.log2(pB);
  }
  let mi = 0;
  for (const [key, nij] of joint.entries()) {
    const [aStr, bStr] = key.split("::");
    const pAB = nij / n;
    const pA = (countA.get(Number(aStr)) || 1) / n;
    const pB = (countB.get(Number(bStr)) || 1) / n;
    if (pAB > 0) mi += pAB * Math.log2(pAB / (pA * pB));
  }
  const nmi = hA + hB > 0 ? Math.max(0, Math.min(1, (2 * mi) / (hA + hB))) : 1;

  const comb2 = (k: number) => (k * (k - 1)) / 2;
  let sumCombJoint = 0;
  for (const nij of joint.values()) sumCombJoint += comb2(nij);
  let sumCombA = 0;
  for (const ai of countA.values()) sumCombA += comb2(ai);
  let sumCombB = 0;
  for (const bj of countB.values()) sumCombB += comb2(bj);

  const totalPairs = comb2(n);
  const expectedIndex = totalPairs > 0 ? (sumCombA * sumCombB) / totalPairs : 0;
  const maxIndex = 0.5 * (sumCombA + sumCombB);
  const denom = maxIndex - expectedIndex;
  const ari = denom > 0 ? Math.max(-1, Math.min(1, (sumCombJoint - expectedIndex) / denom)) : 1;

  return { nmi, ari };
}

function computeNodePartitionJaccard(
  nodes: Array<{ id?: string; communityGNN?: number; communityLouvain?: number }>,
  target: { communityGNN?: number; communityLouvain?: number }
): number {
  const gnnId = Number(target.communityGNN ?? 0);
  const louvainId = Number(target.communityLouvain ?? 0);
  let inter = 0;
  let union = 0;
  for (const n of nodes) {
    const inG = Number(n.communityGNN ?? 0) === gnnId;
    const inL = Number(n.communityLouvain ?? 0) === louvainId;
    if (inG && inL) inter += 1;
    if (inG || inL) union += 1;
  }
  return union > 0 ? inter / union : 0;
}

export function MachineLearningStudio({
  dataset,
  datasets = [],
  selectedDatasetId,
  onSelectDataset,
  analyses,
  onTriggerAnalysis,
}: Props) {
  const [activeDatasetId, setActiveDatasetId] = useState<string>(
    selectedDatasetId ||
      dataset?.id ||
      (datasets.length > 0 ? datasets[0].id : "")
  );

  useEffect(() => {
    if (selectedDatasetId && selectedDatasetId !== activeDatasetId) {
      setActiveDatasetId(selectedDatasetId);
    } else if (
      dataset?.id &&
      dataset.id !== activeDatasetId &&
      !selectedDatasetId
    ) {
      setActiveDatasetId(dataset.id);
    }
  }, [selectedDatasetId, dataset?.id]);

  const activeDatasetObj =
    datasets.find((d) => d.id === activeDatasetId) || dataset;

  const handleDatasetChange = (newDsId: string) => {
    setActiveDatasetId(newDsId);
    if (onSelectDataset) {
      onSelectDataset(newDsId);
    }
  };

  const [activeSubTab, setActiveSubTab] = useState<
    "kmeans" | "lda" | "simulator" | "gnn" | "classifiers"
  >("kmeans");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedClusterFilter, setSelectedClusterFilter] = useState<
    number | "all"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");

  // GNN Studio State
  const [gnnArch, setGnnArch] = useState<"gat" | "gcn" | "graphsage">(
    "gat"
  );
  const gnnEpochs = 50;
  const [gnnHiddenDim, setGnnHiddenDim] = useState(64);
  const [gnnRunning, setGnnRunning] = useState(false);
  const [gnnActiveView, setGnnActiveView] = useState<
    "links" | "manifold" | "attention"
  >("links");
  const [selectedGnnNode, setSelectedGnnNode] = useState<string | null>(null);
  const [gnnData, setGnnData] = useState<any>({
    architecture: "GAT",
    hyperparameters: {
      epochs: 50,
      hiddenDim: 64,
      learningRate: 0,
      dropout: 0,
      optimizer: "None (Deterministic Propagation)",
      activation: "LeakyReLU (negative slope=0.2)",
    },
    trainingMetrics: {
      finalLoss: 0,
      rocAuc: 0,
      averagePrecision: 0,
      meanReciprocalRank: 0,
      convergenceEpoch: 0,
    },
    nodeEmbeddings: [],
    predictedLinks: [],
    attentionPairs: [],
  });

  const [gnnError, setGnnError] = useState<string | null>(null);

  const handleTrainGNN = async () => {
    setGnnRunning(true);
    setGnnError(null);
    try {
      const data = await apiJson<unknown>("/api/ml/gnn-analysis", {
        datasetId: activeDatasetId,
        architecture: gnnArch,
        epochs: gnnEpochs,
        hiddenDim: gnnHiddenDim,
      });
      const validation = validateGnnResponse(data);
      if (validation.success && validation.data) {
        setGnnData(validation.data);
      } else {
        setGnnError(
          validation.error ||
            "GNN response contained malformed training metrics or node structures."
        );
      }
    } catch (err) {
      console.error("GNN training error:", err);
      setGnnError(getApiErrorMessage(err, "Failed to train GNN network"));
    } finally {
      setGnnRunning(false);
    }
  };



  useEffect(() => {
    if (activeSubTab === "gnn" && activeDatasetId && !gnnRunning) {
      handleTrainGNN();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDatasetId, activeSubTab]);

  // Simulator state
  const [simTeamSize, setSimTeamSize] = useState(4);
  const [simIsPrestigious, setSimIsPrestigious] = useState(true);
  const [simAbstractWords, setSimAbstractWords] = useState(190);
  const [simKeywordCount] = useState(6);
  const [simIsInternational, setSimIsInternational] = useState(true);
  const [simAuthorExp, setSimAuthorExp] = useState(4);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<{
    predicted_probability: number;
    percentile_rank: number;
    predicted_tier: string;
    is_high_impact: boolean;
    attributions: Array<{ feature: string; impactPct: number; rawScore: number }>;
  } | null>(null);

  useEffect(() => {
    setSimResult(null);
    setSimError(null);
  }, [activeDatasetId]);

  const activeVersionId =
    (activeDatasetObj as any)?.active_version_id ||
    (activeDatasetObj as any)?.current_version_id ||
    (activeDatasetObj as any)?.version_id ||
    null;

  const datasetAnalyses = activeDatasetId
    ? analyses.filter(
        (a) =>
          a.dataset_id === activeDatasetId ||
          (Boolean(activeVersionId) && a.dataset_version_id === activeVersionId)
      )
    : analyses;
  const analysisPool = activeDatasetId ? datasetAnalyses : analyses;

  const kmeansAnalysis = analysisPool.find(
    (a) =>
      a.capability_id === "ml.kmeans_clusters" || a.id.includes("ml-kmeans")
  );
  const ldaAnalysis = analysisPool.find(
    (a) => a.capability_id === "ml.lda_topics" || a.id.includes("ml-lda")
  );

  const kmeansRecords: ResultRecord[] = kmeansAnalysis?.result?.records || [];

  const dynamicClusters = (() => {
    const map = new Map<
      number,
      { id: number; fullName: string; shortName: string; terms: string; count: number }
    >();
    for (const r of kmeansRecords) {
      const cid = Number(r.cluster_id || 1);
      if (!map.has(cid)) {
        const rawName = String(r.cluster_name || `Cluster ${cid}`);
        const shortName = rawName.replace(/^Cluster\s*\d+\s*:\s*/i, "").trim() || rawName;
        map.set(cid, {
          id: cid,
          fullName: rawName,
          shortName,
          terms: String(r.top_cluster_terms || ""),
          count: 0,
        });
      }
      map.get(cid)!.count += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.id - b.id);
  })();

  const exportPcaAsJpg = () => {
    const el = document.getElementById("ml-pca-scatter-svg");
    if (!el) return;
    const svgStr = new XMLSerializer().serializeToString(el);
    const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 1200;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const a = document.createElement("a");
        a.download = "sciai_pca_clusters.jpg";
        a.href = canvas.toDataURL("image/jpeg", 0.95);
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const exportKMeansTable = (rowsToExport: ResultRecord[]) => {
    const rows = rowsToExport.map((doc) => ({
      Title: String(doc.title || ""),
      Authors: String(doc.authors || ""),
      Year: doc.year ?? "",
      Citations: doc.citations ?? 0,
      Cluster_ID: doc.cluster_id ?? "",
      Cluster_Name: String(doc.cluster_name || ""),
      Centroid_Terms: String(doc.top_cluster_terms || ""),
      PCA_X: doc.pca_x ?? "",
      PCA_Y: doc.pca_y ?? "",
    }));
    const headers = rows.length ? Object.keys(rows[0]) : ["Title", "Cluster_Name"];
    const csv = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => `"${String((r as any)[h] ?? "").replace(/"/g, '""')}"`).join(",")),
    ].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sciai_kmeans_pca_clusters.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const ldaRecords: ResultRecord[] = ldaAnalysis?.result?.records || [];

  const ldaAutoTriggeredRef = useRef<string>("");
  useEffect(() => {
    const key = `${activeDatasetId}_${activeSubTab}`;
    if (
      activeSubTab === "lda" &&
      activeDatasetId &&
      ldaRecords.length === 0 &&
      ldaAutoTriggeredRef.current !== key
    ) {
      ldaAutoTriggeredRef.current = key;
      onTriggerAnalysis("ml.lda_topics", "LDA Topic Modeling");
    }
  }, [activeDatasetId, activeSubTab, ldaRecords.length, onTriggerAnalysis]);


  // Design System categorical cluster colors
  const clusterColors: Record<
    number,
    { bg: string; text: string; fill: string; border: string }
  > = {
    1: {
      bg: "bg-brand-50",
      text: "text-brand-700",
      fill: "#315C7C",
      border: "border-brand-200",
    },
    2: {
      bg: "bg-status-success-bg",
      text: "text-status-success-text",
      fill: "#0D9488",
      border: "border-status-success-border",
    },
    3: {
      bg: "bg-status-info-bg",
      text: "text-status-info-text",
      fill: "#6366F1",
      border: "border-status-info-border",
    },
    4: {
      bg: "bg-status-warning-bg",
      text: "text-status-warning-text",
      fill: "#D97706",
      border: "border-status-warning-border",
    },
  };

  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setSimError(null);
    try {
      const data = await apiJson<unknown>("/api/ml/predict-simulator", {
        datasetId: activeDatasetId,
        teamSize: simTeamSize,
        isPrestigiousVenue: simIsPrestigious,
        abstractLength: simAbstractWords,
        keywordCount: simKeywordCount,
        isInternational: simIsInternational,
        authorExperience: simAuthorExp,
      });
      const validation = validatePredictSimulatorResponse(data);
      if (validation.success && validation.data) {
        setSimResult(validation.data);
      } else {
        setSimError(
          validation.error ||
            "Simulator returned an incomplete prediction object."
        );
      }
    } catch (err) {
      console.error("Simulation error:", err);
      setSimError(getApiErrorMessage(err, "Failed to run simulation"));
    } finally {
      setIsSimulating(false);
    }
  };

  const filteredKMeansDocs = kmeansRecords.filter((r) => {
    const matchesCluster =
      selectedClusterFilter === "all" ||
      Number(r.cluster_id) === selectedClusterFilter;
    const matchesQuery =
      !searchQuery ||
      String(r.title || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()) ||
      String(r.authors || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()) ||
      String(r.cluster_name || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
    return matchesCluster && matchesQuery;
  });

  const selectedDoc =
    kmeansRecords.find((r) => String(r.id) === selectedDocId) ||
    kmeansRecords[0];


  return (
    <div className="space-y-6">
      {/* Top Banner with Architecture Context */}
      <div className="sciai-studio-shell p-6">
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-xs">
              <BrainCircuit className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black tracking-tight text-ink-primary">
                  Text Mining & Modeling Studio
                </h2>
                <span className="whitespace-nowrap rounded-full border border-status-success-border bg-status-success-bg px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-status-success-text">
                  Native TS Engine
                </span>
              </div>
              <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-ink-muted">
                Empowering scientometric discovery with algorithmic Machine
                Learning: Unsupervised K-Means++ clustering over TF-IDF term
                spaces, Gibbs-sampled Latent Dirichlet Allocation (LDA) topic
                modeling, and Supervised Ridge-regularized citation trajectory
                classifiers with linear feature contributions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {datasets.length > 0 && (
              <div className="flex min-w-0 flex-col">
                <label
                  htmlFor="ml-dataset-select"
                  className="flex items-center gap-1 text-xs font-semibold text-ink-secondary"
                >
                  <Database className="h-3 w-3 shrink-0 text-brand-500" />
                  Target Dataset
                </label>
                <select
                  id="ml-dataset-select"
                  className="mt-1 block w-full min-w-0 max-w-full leading-snug rounded-xl border border-border-default bg-surface-canvas px-3 py-1.5 text-xs font-semibold text-ink-primary shadow-card focus:border-brand-500 focus:outline-none sm:w-80"
                  value={activeDatasetId}
                  onChange={(e) => handleDatasetChange(e.target.value)}
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || d.id} ({d.record_count || 0} docs)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {activeSubTab === "kmeans" && (
                <Button
                  type="button"
                  variant={activeSubTab === "kmeans" ? "primary" : "secondary"}
                  size="sm"
                  onClick={() =>
                    onTriggerAnalysis(
                      "ml.kmeans_clusters",
                      "K-Means Clustering & PCA"
                    )
                  }
                  icon={<RefreshCw className="h-3.5 w-3.5" />}
                >
                  Retrain K-Means
                </Button>
              )}
              {activeSubTab === "lda" && (
                <Button
                  type="button"
                  variant={activeSubTab === "lda" ? "primary" : "secondary"}
                  size="sm"
                  onClick={() =>
                    onTriggerAnalysis("ml.lda_topics", "LDA Topic Modeling")
                  }
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                >
                  Execute LDA Modeling
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Sub Navigation */}
        <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-border-default pt-4">
          <button
            type="button"
            onClick={() => setActiveSubTab("kmeans")}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
              activeSubTab === "kmeans"
                ? "bg-brand-500 text-white shadow-xs"
                : "text-ink-secondary hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            1. K-Means &amp; PCA
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("lda")}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
              activeSubTab === "lda"
                ? "bg-brand-500 text-white shadow-xs"
                : "text-ink-secondary hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            2. LDA Topic Modeling
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("simulator")}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
              activeSubTab === "simulator"
                ? "bg-brand-500 text-white shadow-xs"
                : "text-ink-secondary hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Target className="h-3.5 w-3.5" />
            3. Impact Simulator
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("gnn")}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
              activeSubTab === "gnn"
                ? "bg-brand-500 text-white shadow-xs"
                : "text-ink-secondary hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            4. Graph Neural Networks (GNN)
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("classifiers")}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
              activeSubTab === "classifiers"
                ? "bg-brand-500 text-white shadow-xs"
                : "text-ink-secondary hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <BrainCircuit className="h-3.5 w-3.5" />
            <span>5. Text Classifiers (K-Fold)</span>
          </button>
        </div>
      </div>

      {/* TAB 1: K-Means & PCA 2D Scatter Space */}
      {activeSubTab === "kmeans" && (
        <div className="space-y-6">
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Card padding="sm">
              <div className="sciai-kicker">Clusters Formed (k)</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">{String((kmeansAnalysis?.result?.metadata?.summary as any)?.clusters_formed ?? new Set(kmeansRecords.map((r) => r.cluster_id)).size ?? 0)} Clusters</div>
              <div className="mt-1 text-[11px] font-semibold text-status-success-text">
                K-Means++ Initialized
              </div>
            </Card>
            <Card padding="sm">
              <div className="sciai-kicker">Vector Space Dim</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">{(kmeansAnalysis?.result?.metadata?.summary as any)?.vocabulary_dimension != null ? `${String((kmeansAnalysis?.result?.metadata?.summary as any).vocabulary_dimension)} Terms` : "—"}</div>
              <div className="mt-1 text-[11px] font-medium text-ink-muted">
                TF-IDF L2 Normalized
              </div>
            </Card>
            <Card padding="sm">
              <div className="sciai-kicker">WCSS Inertia</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">{String((kmeansAnalysis?.result?.metadata?.summary as any)?.wcss_inertia ?? "N/A")}</div>
              <div className="mt-1 text-[11px] font-medium text-ink-muted">
                Within-Cluster Sum of Squares
              </div>
            </Card>
            <Card padding="sm">
              <div className="sciai-kicker">Dimensionality Reduction</div>
              <div className="mt-1 text-2xl font-black text-ink-primary">
                PCA (2D)
              </div>
              <div className="mt-1 text-[11px] font-medium text-ink-muted">
                Power Iteration Eigenvectors
              </div>
            </Card>
          </div>

          {/* Interactive 2D PCA Scatter View & Cluster Inspector */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* 2D PCA Visualization Map */}
            <Card padding="md" className="lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
                <div>
                  <h3 className="text-sm font-black text-ink-primary">
                    2D Principal Component Projection (PCA)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    High-dimensional TF-IDF vectors projected onto Principal
                    Components 1 &amp; 2
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedClusterFilter("all")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      selectedClusterFilter === "all"
                        ? "bg-brand-500 text-white"
                        : "bg-surface-subtle text-ink-secondary hover:bg-surface-muted"
                    }`}
                  >
                    All
                  </button>
                  {(dynamicClusters.length > 0 ? dynamicClusters.map((c) => c.id) : [1, 2, 3, 4]).map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setSelectedClusterFilter(c)}
                      className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                        selectedClusterFilter === c
                          ? "bg-brand-500 text-white"
                          : "bg-surface-subtle text-ink-secondary hover:bg-surface-muted"
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: clusterColors[c]?.fill || "#315C7C" }}
                      />
                      C{c}
                    </button>
                  ))}
                  <div className="mx-1 h-4 w-px bg-border-default" />
                  <button
                    type="button"
                    onClick={exportPcaAsJpg}
                    className="cursor-pointer rounded-md border border-border-default bg-surface-canvas px-2 py-1 text-[11px] font-bold text-ink-primary transition-colors hover:bg-surface-subtle"
                    title="Download 2D PCA Plot as JPG"
                  >
                    JPG
                  </button>
                  <button
                    type="button"
                    onClick={() => exportKMeansTable(filteredKMeansDocs)}
                    className="cursor-pointer rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 transition-colors hover:bg-brand-100"
                    title="Export PCA Clusters & Coordinates (CSV)"
                  >
                    CSV
                  </button>
                </div>
              </div>

              {/* Scatter SVG Plot */}
              <div className="relative mt-4 flex h-96 w-full items-center justify-center overflow-hidden rounded-xl border border-border-subtle bg-surface-subtle">
                <svg id="ml-pca-scatter-svg" xmlns="http://www.w3.org/2000/svg" viewBox="-90 -90 180 180" className="h-full w-full">
                  <line
                    x1="-90"
                    y1="0"
                    x2="90"
                    y2="0"
                    stroke="#d8ddd8"
                    strokeDasharray="3 3"
                    strokeWidth="0.8"
                  />
                  <line
                    x1="0"
                    y1="-90"
                    x2="0"
                    y2="90"
                    stroke="#d8ddd8"
                    strokeDasharray="3 3"
                    strokeWidth="0.8"
                  />
                  <circle
                    cx="0"
                    cy="0"
                    r="40"
                    fill="none"
                    stroke="#e5e8e4"
                    strokeWidth="1"
                  />
                  <circle
                    cx="0"
                    cy="0"
                    r="75"
                    fill="none"
                    stroke="#e5e8e4"
                    strokeWidth="1"
                  />

                  <text
                    x="80"
                    y="-3"
                    fontSize="5"
                    fill="#828d98"
                    textAnchor="end"
                    fontWeight="bold"
                  >
                    PC 1 →
                  </text>
                  <text
                    x="3"
                    y="-80"
                    fontSize="5"
                    fill="#828d98"
                    textAnchor="start"
                    fontWeight="bold"
                  >
                    ↑ PC 2
                  </text>

                  {filteredKMeansDocs.map((doc, idx) => {
                    const cId = Number(doc.cluster_id) || 1;
                    const color = clusterColors[cId]?.fill || "#315C7C";
                    const isSelected = String(doc.id) === selectedDoc?.id;
                    const x = Number(doc.pca_x) || 0;
                    const y = Number(doc.pca_y) || 0;
                    const citations = Number(doc.citations) || 10;
                    const radius = Math.max(
                      3.5,
                      Math.min(8.5, 3 + Math.sqrt(citations) * 0.35)
                    );

                    return (
                      <g
                        key={idx}
                        className="cursor-pointer transition-transform hover:scale-125"
                        onClick={() => setSelectedDocId(String(doc.id))}
                      >
                        {isSelected && (
                          <circle
                            cx={x}
                            cy={-y}
                            r={radius + 3}
                            fill="none"
                            stroke="#101820"
                            strokeWidth="1.2"
                            strokeDasharray="2 1"
                          />
                        )}
                        <circle
                          cx={x}
                          cy={-y}
                          r={radius}
                          fill={color}
                          opacity={isSelected ? 1.0 : 0.85}
                          stroke="#ffffff"
                          strokeWidth="1"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Dynamic Cluster Legend (Extracted from Active Dataset) */}
              {dynamicClusters.length > 0 && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {dynamicClusters.map((cl) => (
                    <button
                      key={cl.id}
                      type="button"
                      onClick={() =>
                        setSelectedClusterFilter(
                          selectedClusterFilter === cl.id ? "all" : cl.id
                        )
                      }
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                        selectedClusterFilter === cl.id
                          ? "border-brand-400 bg-brand-50/70"
                          : "border-border-subtle bg-surface-subtle/60 hover:bg-surface-subtle"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 font-bold text-ink-primary">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: clusterColors[cl.id]?.fill || "#315C7C" }}
                        />
                        <span className="truncate">
                          C{cl.id}: {cl.shortName}
                        </span>
                      </span>
                      <span className="tabular-metrics shrink-0 rounded-full bg-surface-canvas px-1.5 py-0.5 text-[10px] font-bold text-ink-muted">
                        {cl.count} docs
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {/* Selected Document & Cluster Inspector */}
            <div className="space-y-4 lg:col-span-4">
              <Card padding="md">
                <div className="flex items-center justify-between border-b border-border-subtle pb-3">
                  <span className="sciai-kicker">Document Vector Inspector</span>
                  {selectedDoc && (
                    <span
                      className={`tabular-metrics rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        clusterColors[Number(selectedDoc.cluster_id)]?.bg
                      } ${clusterColors[Number(selectedDoc.cluster_id)]?.text} ${
                        clusterColors[Number(selectedDoc.cluster_id)]?.border
                      }`}
                    >
                      Cluster {String(selectedDoc.cluster_id)}
                    </span>
                  )}
                </div>

                {selectedDoc ? (
                  <div className="mt-3.5 space-y-3">
                    <div>
                      <div className="sciai-kicker text-[10px]!">Title</div>
                      <div className="mt-0.5 text-xs font-black leading-snug text-ink-primary">
                        {String(selectedDoc.title)}
                      </div>
                    </div>

                    <div>
                      <div className="sciai-kicker text-[10px]!">Authors</div>
                      <div className="mt-0.5 text-xs font-medium text-ink-secondary">
                        {String(selectedDoc.authors || "N/A")}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2">
                        <div className="sciai-kicker text-[9px]!">
                          Citations
                        </div>
                        <div className="tabular-metrics text-sm font-black text-ink-primary">
                          {String(selectedDoc.citations)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2">
                        <div className="sciai-kicker text-[9px]!">Year</div>
                        <div className="tabular-metrics text-sm font-black text-ink-primary">
                          {String(selectedDoc.year)}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="sciai-kicker text-[10px]!">
                        Cluster Identity
                      </div>
                      <div className="mt-1 rounded-xl border border-border-default bg-surface-subtle p-2.5 text-xs">
                        <div className="font-bold text-ink-primary">
                          {String(selectedDoc.cluster_name)}
                        </div>
                        <div className="mt-1 text-[11px] text-ink-muted">
                          <span className="font-semibold text-ink-secondary">
                            Centroid Terms:{" "}
                          </span>
                          {String(selectedDoc.top_cluster_terms)}
                        </div>
                        <div className="tabular-metrics mt-1 font-mono text-[10px] text-ink-subtle">
                          PCA Coordinates: ({String(selectedDoc.pca_x)},{" "}
                          {String(selectedDoc.pca_y)})
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="sciai-kicker text-[10px]!">Abstract</div>
                      <div className="mt-1 max-h-36 overflow-y-auto rounded-xl border border-border-subtle bg-surface-subtle p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                        {String(selectedDoc.abstract || "").trim()
                          ? String(selectedDoc.abstract)
                          : "No abstract text stored for this record."}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs text-ink-subtle">
                    Click any point in the 2D PCA map to inspect its vector
                    metrics.
                  </div>
                )}
              </Card>

              {/* Cluster Overview Cards */}
              <Card padding="sm">
                <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-ink-primary">
                  <span>Centroid Keyword Signatures</span>
                  <span className="text-[10px] font-medium text-ink-muted">
                    {dynamicClusters.length} active clusters
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  {dynamicClusters.length > 0 ? (
                    dynamicClusters.map((cl) => {
                      const style = clusterColors[cl.id] || clusterColors[1];
                      return (
                        <button
                          key={cl.id}
                          type="button"
                          onClick={() =>
                            setSelectedClusterFilter(
                              selectedClusterFilter === cl.id ? "all" : cl.id
                            )
                          }
                          className={`w-full cursor-pointer rounded-xl border p-2.5 text-left transition-all hover:opacity-95 ${style?.bg || "bg-brand-50/70"} ${style?.border || "border-brand-200"}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className={`text-[11px] font-bold ${style?.text || "text-brand-800"}`}>
                              {cl.fullName}
                            </div>
                            <span className="tabular-metrics text-[10px] font-bold text-ink-muted">
                              {cl.count} docs
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-secondary">
                            {cl.terms || "Terms extracted from active corpus"}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3 text-center text-[11px] text-ink-muted">
                      Click Retrain K-Means to compute cluster keyword signatures.
                    </div>
                  )}
                </div>
              </Card>
            </div>
          </div>

          {/* Search & Document Membership Table */}
          <Card padding="md">
            <div className="flex flex-col justify-between gap-3 border-b border-border-subtle pb-3.5 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-black text-ink-primary">
                  Document Cluster Assignments
                </h3>
                <p className="text-xs text-ink-muted">
                  TF-IDF vector distances with K-Means++ clustering membership
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-subtle" />
                <input
                  type="text"
                  placeholder="Filter documents..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-xl border border-border-default bg-surface-subtle py-1.5 pl-8 pr-3 text-xs text-ink-primary placeholder:text-ink-subtle focus:border-brand-500 focus:bg-surface-canvas focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs text-ink-secondary">
                <thead className="border-b border-border-default bg-surface-subtle text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-3 py-2.5">Cluster</th>
                    <th className="px-3 py-2.5">Document Title</th>
                    <th className="px-3 py-2.5">Source Venue</th>
                    <th className="px-3 py-2.5 text-center">Year</th>
                    <th className="px-3 py-2.5 text-right">Citations</th>
                    <th className="px-3 py-2.5 text-center">PCA (x, y)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {filteredKMeansDocs.map((doc, idx) => {
                    const cId = Number(doc.cluster_id) || 1;
                    const isSelected = String(doc.id) === selectedDoc?.id;
                    return (
                      <tr
                        key={idx}
                        onClick={() => setSelectedDocId(String(doc.id))}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-brand-50/70 font-semibold"
                            : "hover:bg-surface-subtle/70"
                        }`}
                      >
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span
                            className={`tabular-metrics inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              clusterColors[cId]?.bg
                            } ${clusterColors[cId]?.text} ${
                              clusterColors[cId]?.border
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{
                                backgroundColor: clusterColors[cId]?.fill,
                              }}
                            />
                            Cluster {cId}
                          </span>
                        </td>
                        <td className="max-w-xs leading-snug px-3 py-2.5 font-medium text-ink-primary">
                          {String(doc.title)}
                        </td>
                        <td className="max-w-44 leading-snug px-3 py-2.5 text-ink-muted">
                          {String(doc.source)}
                        </td>
                        <td className="tabular-metrics px-3 py-2.5 text-center font-mono text-ink-muted">
                          {String(doc.year)}
                        </td>
                        <td className="tabular-metrics px-3 py-2.5 text-right font-bold text-ink-primary">
                          {String(doc.citations)}
                        </td>
                        <td className="tabular-metrics px-3 py-2.5 text-center font-mono text-[11px] text-ink-subtle">
                          {String(doc.pca_x)}, {String(doc.pca_y)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: LDA Topic Modeling */}
      {activeSubTab === "lda" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="sm">
              <div className="sciai-kicker">Topics Extracted (K)</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">
                {ldaRecords.length > 0 ? `${ldaRecords.length} Latent Topics` : "Computing Topics..."}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-status-success-text">
                Collapsed Gibbs Sampling
              </div>
            </Card>
            <Card padding="sm">
              <div className="sciai-kicker">Model Perplexity</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">
                {(ldaAnalysis?.result?.metadata?.summary as any)?.perplexity != null
                  ? Number((ldaAnalysis?.result?.metadata?.summary as any).perplexity).toFixed(2)
                  : "Not computed"}
              </div>
              <div className="mt-1 text-[11px] font-medium text-ink-muted">
                Reported only when computed by the LDA engine
              </div>
            </Card>
            <Card padding="sm">
              <div className="sciai-kicker">Dirichlet Hyperparameters</div>
              <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">
                {(ldaAnalysis?.result?.metadata?.summary as any)?.alpha != null &&
                (ldaAnalysis?.result?.metadata?.summary as any)?.beta != null
                  ? `α = ${(ldaAnalysis?.result?.metadata?.summary as any).alpha} • β = ${(ldaAnalysis?.result?.metadata?.summary as any).beta}`
                  : "Engine default"}
              </div>
              <div className="mt-1 text-[11px] font-medium text-ink-muted">
                Topic-document &amp; Word priors
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {ldaRecords.map((topic, idx) => {
              const weights =
                (topic.word_weights as Array<{
                  word: string;
                  weight: number;
                }>) || [];
              const parsedShare = Number(topic.corpus_share_pct);
              const share = Number.isFinite(parsedShare) ? parsedShare : 0;

              return (
                <Card
                  key={idx}
                  padding="md"
                  className="transition-colors hover:border-brand-300"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-border-subtle pb-3">
                    <div>
                      <span className="sciai-kicker text-[10px]! text-brand-500!">
                        Topic {String(topic.topic_id)}
                      </span>
                      <h4 className="mt-0.5 text-sm font-black text-ink-primary">
                        {String(topic.topic_name)}
                      </h4>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="tabular-metrics text-base font-black text-ink-primary">
                        {share}%
                      </div>
                      <div className="text-[10px] font-semibold text-ink-subtle">
                        Corpus Share
                      </div>
                    </div>
                  </div>

                  <div className="mt-3.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-brand-500 transition-all duration-500"
                        style={{ width: `${Math.min(100, share * 2)}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="sciai-kicker mb-2 text-[10px]!">
                      Dirichlet Keyword Probabilities β(w|k)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {weights.slice(0, 8).map((w, wIdx) => (
                        <span
                          key={wIdx}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink-secondary"
                        >
                          <span className="font-semibold text-ink-primary">
                            {w.word}
                          </span>
                          <span className="tabular-metrics rounded-sm border border-brand-200 bg-brand-50 px-1 font-mono text-[10px] font-bold text-brand-700">
                            {w.weight}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Supervised Impact Classifier & Live Simulator */}
      {activeSubTab === "simulator" && (
        <div className="space-y-6">
          {(() => {
            const sortedAttrs = [...(simResult?.attributions || [])].sort(
              (a, b) => b.impactPct - a.impactPct
            );
            const top1 = sortedAttrs[0];
            const top2 = sortedAttrs[1];
            return (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <Card padding="sm">
                  <div className="sciai-kicker">Classifier Architecture</div>
                  <div className="tabular-metrics mt-1 text-xl font-black text-status-success-text">
                    L2 Ridge Logistic
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-ink-muted">
                    Fitted per active dataset on demand
                  </div>
                </Card>
                <Card padding="sm">
                  <div className="sciai-kicker">Target Threshold</div>
                  <div className="tabular-metrics mt-1 text-2xl font-black text-ink-primary">
                    Top 30%
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-ink-muted">
                    Corpus-relative (≥ 70th citation percentile)
                  </div>
                </Card>
                <Card padding="sm">
                  <div className="sciai-kicker">Primary Feature Driver</div>
                  <div className="mt-1 truncate text-base font-black text-ink-primary">
                    {top1 ? top1.feature : "Run simulator"}
                  </div>
                  <div className="tabular-metrics mt-1 text-[11px] font-medium text-ink-muted">
                    {top1 ? `${top1.impactPct}% Linear Contribution` : "Computed from |w| × x"}
                  </div>
                </Card>
                <Card padding="sm">
                  <div className="sciai-kicker">Secondary Feature Driver</div>
                  <div className="mt-1 truncate text-base font-black text-ink-primary">
                    {top2 ? top2.feature : "Run simulator"}
                  </div>
                  <div className="tabular-metrics mt-1 text-[11px] font-medium text-ink-muted">
                    {top2 ? `${top2.impactPct}% Linear Contribution` : "Computed from |w| × x"}
                  </div>
                </Card>
              </div>
            );
          })()}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Interactive Simulator Controls */}
            <Card padding="md" className="lg:col-span-6">
              <div className="flex items-center gap-2 border-b border-border-subtle pb-3">
                <Sliders className="h-4 w-4 text-brand-500" />
                <h3 className="text-sm font-black text-ink-primary">
                  Paper Attributes Simulator
                </h3>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Adjust research paper characteristics to evaluate predicted
                citation velocity and breakthrough likelihood.
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-bold text-ink-primary">
                    <span>Co-authors Team Size:</span>
                    <span className="tabular-metrics font-black text-brand-600">
                      {simTeamSize} Authors
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="12"
                    value={simTeamSize}
                    onChange={(e) => setSimTeamSize(Number(e.target.value))}
                    className="mt-2 w-full cursor-pointer accent-brand-500"
                  />
                  <div className="flex justify-between text-[10px] font-medium text-ink-subtle">
                    <span>Single (1)</span>
                    <span>Consortium (12+)</span>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-ink-primary">
                    Target Publication Venue:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSimIsPrestigious(true)}
                      className={`cursor-pointer rounded-xl border p-2.5 text-left text-xs transition-colors ${
                        simIsPrestigious
                          ? "border-brand-500 bg-brand-50 font-bold text-brand-800"
                          : "border-border-default bg-surface-canvas text-ink-secondary hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="text-xs font-black">
                        Top Tier Flagship
                      </div>
                      <div className="text-[10px] opacity-80">
                        Nature, Lancet, IEEE, Science
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimIsPrestigious(false)}
                      className={`cursor-pointer rounded-xl border p-2.5 text-left text-xs transition-colors ${
                        !simIsPrestigious
                          ? "border-brand-500 bg-brand-50 font-bold text-brand-800"
                          : "border-border-default bg-surface-canvas text-ink-secondary hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="text-xs font-black">
                        Specialized Q2/Q3
                      </div>
                      <div className="text-[10px] opacity-80">
                        Domain-specific journal
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold text-ink-primary">
                    <span>Abstract Information Length:</span>
                    <span className="tabular-metrics font-black text-brand-600">
                      {simAbstractWords} Words
                    </span>
                  </div>
                  <input
                    type="range"
                    min="80"
                    max="320"
                    step="10"
                    value={simAbstractWords}
                    onChange={(e) =>
                      setSimAbstractWords(Number(e.target.value))
                    }
                    className="mt-2 w-full cursor-pointer accent-brand-500"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-ink-primary">
                    <span>Lead Author Research Trajectory:</span>
                    <span className="tabular-metrics text-brand-600">
                      Tier {simAuthorExp} / 10
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={simAuthorExp}
                    onChange={(e) => setSimAuthorExp(Number(e.target.value))}
                    className="w-full cursor-pointer accent-brand-500"
                  />
                  <div className="mt-1 flex justify-between text-[10px] text-ink-subtle">
                    <span>Early Career (1)</span>
                    <span>Established Leader (10)</span>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-ink-primary">
                    International Multi-country Collaboration:
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setSimIsInternational(true)}
                      className={`flex-1 cursor-pointer rounded-xl border py-2 text-xs font-bold transition-colors ${
                        simIsInternational
                          ? "border-brand-500 bg-brand-50 text-brand-800"
                          : "border-border-default bg-surface-canvas text-ink-secondary"
                      }`}
                    >
                      Multi-Country (MCP)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimIsInternational(false)}
                      className={`flex-1 cursor-pointer rounded-xl border py-2 text-xs font-bold transition-colors ${
                        !simIsInternational
                          ? "border-brand-500 bg-brand-50 text-brand-800"
                          : "border-border-default bg-surface-canvas text-ink-secondary"
                      }`}
                    >
                      Single Country (SCP)
                    </button>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  loading={isSimulating}
                  disabled={isSimulating}
                  onClick={handleRunSimulation}
                  icon={
                    !isSimulating ? <TrendingUp className="h-3.5 w-3.5" /> : undefined
                  }
                  className="mt-3 w-full"
                >
                  {isSimulating
                    ? "Evaluating Neural Gradient..."
                    : "Simulate Impact Prediction"}
                </Button>
              </div>
            </Card>

            {/* Model Output & Attribution Breakdown */}
            <div className="space-y-4 lg:col-span-6">
              {simError && (
                <AlertBanner
                  tone="danger"
                  title="Simulator Incomplete or Unavailable:"
                >
                  {simError}
                </AlertBanner>
              )}

              {!simResult && !isSimulating && (
                <div className="rounded-xl border border-dashed border-border-subtle bg-surface-subtle p-6 text-center text-sm text-text-secondary">
                  No prediction has been computed for the active dataset yet. Adjust the manuscript parameters and run the simulator to compute a corpus-grounded estimate.
                </div>
              )}
              {simResult && (
                <Card padding="md">
                  <div className="sciai-kicker">ML Prediction Output</div>

                  <div className="mt-3 rounded-xl border border-status-success-border bg-gradient-to-br from-status-success-bg/80 to-surface-canvas p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-status-success-text">
                        Predicted Citation Velocity
                      </span>
                      <span className="tabular-metrics rounded-full bg-status-success-text px-2.5 py-0.5 text-[11px] font-black text-white">
                        {simResult.percentile_rank ?? 0}th Percentile
                      </span>
                    </div>

                    <div className="mt-2 text-lg font-black text-ink-primary">
                      {simResult.predicted_tier || "Unclassified Tier"}
                    </div>

                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] font-semibold text-ink-secondary">
                        <span>High-Impact Probability:</span>
                        <span className="tabular-metrics font-bold text-status-success-text">
                          {Math.round(
                            (simResult.predicted_probability ?? 0) * 100
                          )}
                          %
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-status-success-border/50">
                        <div
                          className="h-full rounded-full bg-status-success-text transition-all duration-500"
                          style={{
                            width: `${Math.round((simResult.predicted_probability ?? 0) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Weighted Linear Feature Contributions Bar Chart */}
                  <div className="mt-5">
                    <div className="mb-3 flex items-center justify-between text-xs font-bold text-ink-primary">
                      <span>Weighted Linear Feature Contributions (|w| × x):</span>
                      <span className="text-[10px] font-normal text-ink-subtle">
                        Sum = 100%
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {(simResult.attributions || []).map((attr, aIdx) => (
                        <div key={aIdx} className="space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="font-medium text-ink-secondary">
                              {attr.feature}
                            </span>
                            <span className="tabular-metrics font-mono font-bold text-ink-primary">
                              +{attr.impactPct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{
                                width: `${Math.min(100, (attr.impactPct || 0) * 2.5)}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GRAPH REPRESENTATION & LINK PREDICTION */}
      {activeSubTab === "gnn" && (
        <div className="space-y-6">
          {/* Graph Propagation Header & Parameter Toolbar */}
          <div className="sciai-studio-shell p-6">
            <div className="flex flex-col justify-between gap-4 border-b border-border-default pb-5 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-brand-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                    Graph Propagation Lab
                  </span>
                  <span className="font-mono text-xs font-bold text-brand-600">
                    TF-IDF + 2-Hop Co-occurrence Propagation
                  </span>
                </div>
                <h2 className="mt-1.5 text-xl font-black tracking-tight text-ink-primary">
                  Graph Embedding &amp; Link Prediction Explorer
                </h2>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-muted">
                  Combines TF-IDF keyword/document features with deterministic
                  2-hop graph propagation (GCN, GAT, or GraphSAGE-style
                  aggregation, up to 64D) to score candidate links via cosine
                  similarity and shared-neighbor Jaccard overlap, and projects
                  node embeddings to 2D via PCA.
                </p>
              </div>

              <Button
                type="button"
                variant="primary"
                size="md"
                loading={gnnRunning}
                disabled={gnnRunning}
                onClick={handleTrainGNN}
                icon={
                  !gnnRunning ? <RefreshCw className="h-4 w-4" /> : undefined
                }
                className="shrink-0"
              >
                {gnnRunning
                  ? "Forward Pass Training..."
                  : "Train GNN & Predict Links"}
              </Button>
            </div>

            {/* Hyperparameter Settings */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-ink-secondary">
                  GNN Architecture
                </label>
                <select
                  value={gnnArch}
                  onChange={(e) => setGnnArch(e.target.value as any)}
                  className="w-full rounded-xl border border-border-default bg-surface-canvas px-3 py-1.5 text-xs font-bold text-ink-primary focus:border-brand-500 focus:outline-none"
                >
                  <option value="gat">
                    GAT (Graph Attention Network - Veličković)
                  </option>
                  <option value="gcn">
                    GCN (Graph Convolutional - Kipf &amp; Welling)
                  </option>
                  <option value="graphsage">
                    GraphSAGE (Inductive Aggregator - Hamilton)
                  </option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-ink-secondary">
                  Propagation Scheme
                </label>
                <div className="rounded-xl border border-border-default bg-surface-canvas px-3 py-1.5 font-mono text-xs text-ink-secondary">
                  Deterministic 2-Hop (No Backprop)
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-ink-secondary">
                  Embedding Dim (max 64D)
                </label>
                <select
                  value={Math.min(64, gnnHiddenDim)}
                  onChange={(e) => setGnnHiddenDim(Math.min(64, Number(e.target.value)))}
                  className="w-full rounded-xl border border-border-default bg-surface-canvas px-3 py-1.5 text-xs font-bold text-ink-primary focus:border-brand-500 focus:outline-none"
                >
                  <option value={32}>32 Dimensions (Fast)</option>
                  <option value={64}>64 Dimensions (Max Engine Cap)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-ink-secondary">
                  Message-Passing Aggregator
                </label>
                <div className="rounded-xl border border-border-default bg-surface-canvas px-3 py-1.5 font-mono text-xs text-ink-secondary">
                  {gnnArch === "gat" && "Attention-Weighted Neighbor Aggregation"}
                  {gnnArch === "gcn" && "Normalized Adjacency (D^-1/2 A D^-1/2)"}
                  {gnnArch === "graphsage" &&
                    "Mean Pooling with Skip-Connection"}
                </div>
              </div>
            </div>
          </div>

          {gnnError && (
            <AlertBanner tone="danger">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold">GNN Execution Issue: </span>
                  <span>{gnnError}</span>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={handleTrainGNN}
                >
                  Retry GNN
                </Button>
              </div>
            </AlertBanner>
          )}

          {/* Model Evaluation & Training Metrics Strip */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <Card padding="sm">
              <div className="sciai-kicker text-[10px]!">
                Link Prediction ROC-AUC
              </div>
              <div className="tabular-metrics mt-1 font-mono text-2xl font-black text-status-success-text">
                {gnnData?.trainingMetrics?.rocAuc != null
                  ? `${(gnnData.trainingMetrics.rocAuc * 100).toFixed(1)}%`
                  : "—"}
              </div>
              <div className="mt-0.5 text-[10px] text-ink-muted">
                True positive vs false alarm
              </div>
            </Card>

            <Card padding="sm">
              <div className="sciai-kicker text-[10px]!">
                Mean Reciprocal Rank (MRR)
              </div>
              <div className="tabular-metrics mt-1 font-mono text-2xl font-black text-brand-500">
                {gnnData?.trainingMetrics?.meanReciprocalRank != null
                  ? gnnData.trainingMetrics.meanReciprocalRank.toFixed(3)
                  : "—"}
              </div>
              <div className="mt-0.5 text-[10px] text-ink-muted">
                Precision of top citations
              </div>
            </Card>

            <Card padding="sm">
              <div className="sciai-kicker text-[10px]!">
                Cross-Entropy Loss
              </div>
              <div className="tabular-metrics mt-1 font-mono text-2xl font-black text-ink-primary">
                {gnnData?.trainingMetrics?.finalLoss != null
                  ? gnnData.trainingMetrics.finalLoss.toFixed(4)
                  : "—"}
              </div>
              <div className="tabular-metrics mt-0.5 text-[10px] font-bold text-status-success-text">
                Link-scorer binary cross-entropy
              </div>
            </Card>

            <Card padding="sm">
              <div className="sciai-kicker text-[10px]!">
                Node Representations
              </div>
              <div className="tabular-metrics mt-1 font-mono text-2xl font-black text-brand-600">
                {gnnData?.nodeEmbeddings?.length ?? 0} Nodes
              </div>
              <div className="tabular-metrics mt-0.5 text-[10px] text-ink-muted">
                {Math.min(64, gnnHiddenDim)}D TF-IDF / graph embedding space
              </div>
            </Card>
          </div>

          {/* Sub-view Navigation Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setGnnActiveView("links")}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  gnnActiveView === "links"
                    ? "bg-brand-500 text-white shadow-xs"
                    : "bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                }`}
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                <span>
                  1. Graph Link Prediction ({gnnData.predictedLinks.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setGnnActiveView("manifold")}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  gnnActiveView === "manifold"
                    ? "bg-brand-500 text-white shadow-xs"
                    : "bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span>2. 2D Node Embedding Projection (PCA)</span>
              </button>

              <button
                type="button"
                onClick={() => setGnnActiveView("attention")}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  gnnActiveView === "attention"
                    ? "bg-brand-500 text-white shadow-xs"
                    : "bg-surface-subtle text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                <span>3. Graph Attention Weights (α_ij)</span>
              </button>
            </div>

            <div className="hidden items-center gap-1 font-mono text-[11px] text-ink-subtle sm:flex">
              <span>Mode: Deterministic Graph Propagation (No Backprop)</span>
            </div>
          </div>

          {/* VIEW 1: INDUCTIVE LINK PREDICTION */}
          {gnnActiveView === "links" && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 text-xs leading-relaxed text-ink-secondary">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                <div>
                  <strong className="text-ink-primary">
                    How GNN Link Prediction Works in SciAI:
                  </strong>{" "}
                  Traditional bibliometrics only detects connections that have
                  already been explicitly established. Graph Neural Networks
                  model high-order structural and semantic compatibility,
                  predicting which emerging disciplines or author teams are on
                  the verge of cross-disciplinary convergence before direct
                  co-citations appear.
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {gnnData.predictedLinks.map((link: any) => (
                  <Card
                    key={link.id}
                    padding="md"
                    className="flex flex-col justify-between space-y-3 transition-colors hover:border-brand-300"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 text-[10px] font-black uppercase text-brand-700">
                          {link.epistemicNovelty}
                        </span>
                        <span className="tabular-metrics font-mono text-xs font-black text-status-success-text">
                          P = {(link.predictedProbability * 100).toFixed(1)}%
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2 text-xs font-black text-ink-primary">
                        <span className="leading-snug">{link.source}</span>
                        <Share2 className="h-3.5 w-3.5 shrink-0 text-brand-500" />
                        <span className="leading-snug">{link.target}</span>
                      </div>

                      <div className="tabular-metrics mt-1 font-mono text-[11px] text-ink-muted">
                        Topological Graph Distance: {link.topologicalDistance}{" "}
                        hops
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                        {link.mechanism}
                      </p>
                    </div>

                    <div className="border-t border-border-subtle pt-3">
                      <div className="sciai-kicker mb-1 text-[10px]!">
                        Latent Bridging Dimensions:
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {link.sharedLatentDim.map((dim: string) => (
                          <span
                            key={dim}
                            className="rounded border border-border-default bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
                          >
                            {dim}
                          </span>
                        ))}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* VIEW 2: 2D NODE EMBEDDING PROJECTION (PCA) */}
          {gnnActiveView === "manifold" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card
                padding="lg"
                className="space-y-4 rounded-3xl lg:col-span-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-ink-primary">
                      2D PCA Projection: Graph Embedding Clusters vs Partitioning
                    </h3>
                    <p className="text-xs text-ink-muted">
                      {Math.min(64, gnnHiddenDim)}D node embeddings projected to
                      2D via Principal Component Analysis (PCA).
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-ink-subtle">
                    Projection: 2D PCA (Deterministic)
                  </span>
                </div>

                {/* SVG Scatter Canvas */}
                <div className="relative flex h-88 w-full items-center justify-center overflow-hidden rounded-2xl border border-border-subtle bg-surface-subtle p-4">
                  <svg className="h-full w-full" viewBox="-50 -40 100 80">
                    <line
                      x1="-50"
                      y1="0"
                      x2="50"
                      y2="0"
                      stroke="#d8ddd8"
                      strokeDasharray="2,2"
                      strokeWidth="0.5"
                    />
                    <line
                      x1="0"
                      y1="-40"
                      x2="0"
                      y2="40"
                      stroke="#d8ddd8"
                      strokeDasharray="2,2"
                      strokeWidth="0.5"
                    />

                    {gnnData.nodeEmbeddings.map((node: any) => {
                      const isSelected = selectedGnnNode === node.id;
                      const colors = [
                        "#315C7C",
                        "#0D9488",
                        "#D97706",
                        "#E11D48",
                      ];
                      const fill =
                        colors[(node.communityGNN - 1) % colors.length];
                      return (
                        <g
                          key={node.id}
                          className="cursor-pointer transition-transform"
                          onClick={() => setSelectedGnnNode(node.id)}
                        >
                          <circle
                            cx={node.x}
                            cy={node.y}
                            r={isSelected ? 4 : 2.5}
                            fill={fill}
                            stroke={isSelected ? "#101820" : "#ffffff"}
                            strokeWidth={isSelected ? 1 : 0.4}
                            opacity={0.9}
                          />
                          <text
                            x={node.x + 3}
                            y={node.y + 1}
                            fontSize={2.6}
                            fontWeight={isSelected ? "bold" : "normal"}
                            fill="#101820"
                          >
                            {node.name}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-bold text-ink-subtle">
                      Embedding Clusters:
                    </span>
                    {(() => {
                      const palette = ["#315C7C", "#0D9488", "#D97706", "#7C3AED", "#DC2626"];
                      const clusterMap = new Map<number, { count: number; sample: string }>();
                      for (const n of (gnnData?.nodeEmbeddings || []) as Array<any>) {
                        const cid = Number(n.communityGNN ?? 0);
                        if (!clusterMap.has(cid)) {
                          clusterMap.set(cid, {
                            count: 0,
                            sample: String(n.label || n.id || `Cluster ${cid}`),
                          });
                        }
                        clusterMap.get(cid)!.count += 1;
                      }
                      const entries = [...clusterMap.entries()].sort((a, b) => a[0] - b[0]);
                      if (entries.length === 0) {
                        return <span className="text-ink-subtle">No clusters computed</span>;
                      }
                      return entries.map(([cid, info], idx) => (
                        <span
                          key={cid}
                          className="inline-flex items-center gap-1 font-semibold text-ink-secondary"
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: palette[idx % palette.length] }}
                          />
                          Cluster #{cid}: {info.sample} ({info.count})
                        </span>
                      ));
                    })()}
                  </div>
                  <span className="text-[10px] text-ink-subtle">
                    Click a node to inspect
                  </span>
                </div>
              </Card>

              {/* Node Inspector Panel */}
              <Card
                padding="lg"
                className="space-y-4 rounded-3xl lg:col-span-1"
              >
                <div className="sciai-kicker text-[10px]! text-brand-500!">
                  Manifold Node Inspector
                </div>
                {selectedGnnNode ? (
                  (() => {
                    const node = gnnData.nodeEmbeddings.find(
                      (n: any) => n.id === selectedGnnNode
                    );
                    if (!node) return null;
                    return (
                      <div className="space-y-3">
                        <h4 className="text-base font-black text-ink-primary">
                          {node.name}
                        </h4>

                        <div className="grid grid-cols-2 gap-2 text-center">
                          <div className="rounded-xl border border-border-subtle bg-surface-subtle p-2">
                            <div className="sciai-kicker text-[9px]!">
                              GNN Cluster
                            </div>
                            <div className="tabular-metrics text-base font-black text-brand-600">
                              #{node.communityGNN}
                            </div>
                          </div>
                          <div className="rounded-xl border border-border-subtle bg-surface-subtle p-2">
                            <div className="sciai-kicker text-[9px]!">
                              Louvain Cluster
                            </div>
                            <div className="tabular-metrics text-base font-black text-ink-secondary">
                              #{node.communityLouvain}
                            </div>
                          </div>
                          <div className="rounded-xl border border-border-subtle bg-surface-subtle p-2">
                            <div className="sciai-kicker text-[9px]!">
                              Citations
                            </div>
                            <div className="tabular-metrics text-base font-black text-ink-primary">
                              {node.citations}
                            </div>
                          </div>
                          <div className="rounded-xl border border-border-subtle bg-surface-subtle p-2">
                            <div className="sciai-kicker text-[9px]!">
                              Disruption Index
                            </div>
                            <div className="tabular-metrics font-mono text-base font-bold text-status-success-text">
                              {node.disruptionScore}
                            </div>
                          </div>
                        </div>

                        {(() => {
                          const { nmi, ari } = computePartitionMetrics(gnnData.nodeEmbeddings || []);
                          const jaccard = computeNodePartitionJaccard(gnnData.nodeEmbeddings || [], node);
                          const aligned = jaccard >= 0.5;
                          return (
                            <div className="space-y-1.5 border-t border-border-subtle pt-2 text-xs leading-relaxed text-ink-secondary">
                              <div className="flex flex-wrap gap-2 font-mono text-[11px] text-ink-muted">
                                <span>Global NMI: <strong className="text-ink-primary">{nmi.toFixed(3)}</strong></span>
                                <span>ARI: <strong className="text-ink-primary">{ari.toFixed(3)}</strong></span>
                                <span>Cluster Overlap (Jaccard): <strong className="text-ink-primary">{(jaccard * 100).toFixed(0)}%</strong></span>
                              </div>
                              <p className={aligned ? "font-medium text-status-success-text" : "font-medium text-status-warning-text"}>
                                {aligned
                                  ? "High partition alignment: Cluster IDs are label-invariant; this node's embedding cluster and topology partition share at least half of their members."
                                  : "Low partition overlap: Cluster IDs are independent across algorithms, and this node's embedding cluster shares fewer than 50% of its members with its topology community."}
                              </p>
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()
                ) : (
                  <div className="rounded-2xl border border-dashed border-border-default bg-surface-subtle p-6 text-center text-xs text-ink-muted">
                    Click any point in the scatter manifold to inspect its
                    neural representation metrics and community consensus.
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* VIEW 3: GRAPH ATTENTION WEIGHTS (alpha_ij) */}
          {gnnActiveView === "attention" && (
            <Card padding="lg" className="space-y-4 rounded-3xl">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-black text-ink-primary">
                    Symmetric Attention Weights (α_ij) vs Keyword Co-occurrence Counts
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Undirected keyword co-occurrence pairs with symmetric
                    attention-style weights (averaged across both directions)
                    alongside raw co-occurrence frequencies in the corpus.
                  </p>
                </div>
                <span className="rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-700">
                  Symmetric Neighbor Normalization
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border-default bg-surface-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Keyword / Concept A</th>
                      <th className="px-4 py-3">Keyword / Concept B</th>
                      <th className="px-4 py-3">Symmetric Weight (α_ij)</th>
                      <th className="px-4 py-3">Co-occurrence Count</th>
                      <th className="px-4 py-3">Relation Category</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {gnnData.attentionPairs.map((pair: any, idx: number) => (
                      <tr
                        key={idx}
                        className="transition-colors hover:bg-brand-50/40"
                      >
                        <td className="px-4 py-3 font-bold text-ink-primary">
                          {pair.source}
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">
                          {pair.target}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="tabular-metrics font-mono text-xs font-black text-brand-600">
                              {pair.alpha.toFixed(3)}
                            </span>
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-muted">
                              <div
                                className="h-full rounded-full bg-brand-500"
                                style={{ width: `${Math.min(100, Math.max(0, pair.alpha * 200))}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="tabular-metrics px-4 py-3 font-mono text-ink-muted">
                          {pair.citationCount}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-md border border-border-default bg-surface-subtle px-2 py-0.5 text-[10px] font-bold text-ink-primary">
                            {pair.type}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Methodological Scope & Comparison */}
          <div className="space-y-4 rounded-3xl border border-brand-200 bg-brand-50/50 p-6">
            <div className="flex items-center gap-2 text-sm font-bold text-ink-primary">
              <CheckCircle2 className="h-4 w-4 text-brand-500" />
              <span>
                Methodological Scope: Adjacency-Only Heuristics vs. SciAI Graph
                Propagation
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
              <Card padding="sm" className="space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-ink-primary">
                  <span>Adjacency-Only Graph Methods</span>
                </div>
                <ul className="list-inside list-disc space-y-1.5 leading-relaxed text-ink-muted">
                  <li>
                    <strong className="text-ink-primary">
                      Topology-only view:
                    </strong>{" "}
                    Relies strictly on direct edge weights and shared-neighbor
                    structure without incorporating term-frequency profiles.
                  </li>
                  <li>
                    <strong className="text-ink-primary">
                      Separate text &amp; graph analysis:
                    </strong>{" "}
                    Term similarity and network clustering are typically run as
                    independent steps.
                  </li>
                  <li>
                    <strong className="text-ink-primary">
                      Uniform neighbor weighting:
                    </strong>{" "}
                    Treats co-occurring edges strictly by raw frequency counts.
                  </li>
                </ul>
              </Card>

              <Card padding="sm" className="space-y-2 border-brand-200">
                <div className="flex items-center gap-1.5 font-bold text-brand-700">
                  <span>SciAI Graph Propagation (Implemented Engine)</span>
                </div>
                <ul className="list-inside list-disc space-y-1.5 leading-relaxed text-ink-secondary">
                  <li>
                    <strong className="text-ink-primary">
                      TF-IDF + 2-Hop Propagation (up to 64D):
                    </strong>{" "}
                    Blends node TF-IDF feature vectors with 2-hop neighborhood
                    aggregation (no backpropagation training loop).
                  </li>
                  <li>
                    <strong className="text-ink-primary">
                      Hybrid Link Scoring:
                    </strong>{" "}
                    Ranks candidate keyword links using both propagated cosine
                    similarity and shared-neighbor Jaccard overlap.
                  </li>
                  <li>
                    <strong className="text-ink-primary">
                      Deterministic PCA &amp; Partition Metrics:
                    </strong>{" "}
                    Projects embeddings to 2D via PCA and compares partitions
                    with label-invariant NMI and ARI.
                  </li>
                </ul>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Statistical Text Classifiers & Stratified K-Fold CV [761] */}
      {activeSubTab === "classifiers" && (
        <StatisticalTextClassifierStudio
          dataset={activeDatasetObj || dataset}
        />
      )}
    </div>
  );
}









