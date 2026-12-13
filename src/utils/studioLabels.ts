import type { NavTab } from "../components/Sidebar.js";

export interface StudioLabelMeta {
  label: string;
  description: string;
  section: string;
}

const CORPUS_PIPELINE: StudioLabelMeta = {
  label: "Dataset & Corpus Pipeline",
  description: "Multi-source ingestion, normalization, deduplication & PRISMA 2020 flow",
  section: "Workspace & Data",
};

const ENTITIES_META: StudioLabelMeta = {
  label: "Authors, Sources & Institutions",
  description: "Productivity metrics, Lotka/Bradford laws & entity profiles",
  section: "Research Structure",
};

export const STUDIO_LABELS: Record<NavTab, StudioLabelMeta> = {
  overview: {
    label: "Overview",
    description: "Active corpus status, key indicators & workspace summary",
    section: "Workspace & Data",
  },
  "corpus-pipeline": CORPUS_PIPELINE,
  "data-hygiene": CORPUS_PIPELINE,
  datasets: CORPUS_PIPELINE,
  openalex: CORPUS_PIPELINE,
  merge: CORPUS_PIPELINE,
  descriptive: ENTITIES_META,
  analyses: ENTITIES_META,
  entities: ENTITIES_META,
  authors: ENTITIES_META,
  sources: ENTITIES_META,
  keywords: ENTITIES_META,
  collaboration: {
    label: "Collaboration & Knowledge Networks",
    description: "Co-authorship, co-occurrence, bibliographic coupling & co-citation",
    section: "Research Structure",
  },
  historical: {
    label: "Knowledge Lineage",
    description: "HistCite direct citation DAG & RPYS historical spectroscopy",
    section: "Research Structure",
  },
  thematic: {
    label: "Topic & Theme Evolution",
    description: "Time-sliced strategic diagrams & longitudinal thematic flows",
    section: "Dynamics & Benchmarking",
  },
  frontier: {
    label: "Emerging Topics & Dynamics",
    description: "Kleinberg burst detection & Sleeping Beauties analysis",
    section: "Dynamics & Benchmarking",
  },
  benchmark: {
    label: "Strategic Benchmarking",
    description: "Non-parametric, Welch & permutation corpus comparison",
    section: "Dynamics & Benchmarking",
  },
  ml: {
    label: "Text Mining & Modeling",
    description: "TF-IDF, K-Means, LDA topic modeling, text classification & GNN",
    section: "Dynamics & Benchmarking",
  },
  ai: {
    label: "AI-Assisted Interpretation",
    description: "Grounded RAG Q&A, cluster labeling & research gap suggestions",
    section: "Interpretation & Outputs",
  },
  reports: {
    label: "Reports & Exports",
    description: "Auditable DOCX, XLSX, PPTX, LaTeX & CSV snapshots",
    section: "Interpretation & Outputs",
  },
  powerbi: {
    label: "Power BI (local)",
    description: "Local loopback aggregate feeds & v2/v3 evidence snapshots",
    section: "Interpretation & Outputs",
  },
  admin: {
    label: "Workspace Administration",
    description: "Organization accounts, roles & password resets",
    section: "Administration",
  },
};

export function getStudioLabel(tab: NavTab): string {
  return (STUDIO_LABELS[tab] || STUDIO_LABELS.overview).label;
}