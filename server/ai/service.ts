import {
  BibliometricDocument,
  ResearchGapMatrixOutput,
  MultiCorpusDiscrepancyOutput,
  PrismaReportInput,
  PrismaAIReport,
} from "../../src/types.js";
import { callAiJson, callAiText, normalizeProviderPreference } from "./router.js";
import { AiCallRequest, AiProvenance } from "./types.js";
import { createUnavailableProvenance, withGroundingPolicy } from "./prompts.js";
import {
  asUnavailableString,
  validateCitationContext,
  validateClusterLabels,
  validatePrismaReport,
  validateResearchGapMatrix,
  validateResearchGaps,
} from "./schemas.js";

import { extractCleanTokens } from "../text_classifier.js";

export interface AiRequestOptions {
  provider?: unknown;
  fallback?: unknown;
}

export interface AiServiceResult<T> {
  content: T;
  ai_provenance: AiProvenance;
  status: "available" | "unavailable";
  warnings: string[];
}

export interface ClusterLabelRequest {
  cluster_id: number;
  top_members: string[];
  sample_titles?: string[];
  sample_keywords?: string[];
  network_type: string;
}

export interface SemanticClusterResult {
  cluster_id: number;
  label: string;
  tagline: string;
  discipline: string;
  thematic_summary: string;
}

const parseOptions = (options?: AiRequestOptions): Pick<AiCallRequest, "preferredProvider" | "allowFallback"> => ({
  preferredProvider: normalizeProviderPreference(options?.provider),
  allowFallback: typeof options?.fallback === "boolean" ? options.fallback : undefined,
});

const unavailable = <T>(content: T, provenance = createUnavailableProvenance(), warnings: string[] = []): AiServiceResult<T> => ({
  content,
  ai_provenance: provenance,
  status: "unavailable",
  warnings,
});

const available = <T>(content: T, provenance: AiProvenance, warnings: string[] = []): AiServiceResult<T> => ({
  content,
  ai_provenance: provenance,
  status: "available",
  warnings,
});

const summarizeValue = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "unavailable";
  if (Array.isArray(value)) return value.length > 0 ? value.map(String).slice(0, 8).join(", ") : "unavailable";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString() : "unavailable";
  return String(value);
};

const buildDeterministicScientometricInsight = (
  analysisType: string,
  records: Array<Record<string, unknown>>,
  metadata: Record<string, unknown>
): string => {
  const datasetName = summarizeValue(metadata.dataset_name || metadata.dataset || metadata.name || "Active research corpus");
  const totalDocuments = summarizeValue(metadata.total_documents || metadata.documents || metadata.records_processed || records.length);
  const yearsSpan = summarizeValue(metadata.years_span || metadata.timespan || metadata.year_range);
  const totalCitations = summarizeValue(metadata.total_citations || metadata.citations);
  const topKeywords = summarizeValue(metadata.top_keywords || metadata.keywords);

  const annualRecords = records
    .map((r) => ({
      year: Number(r.year || r.name),
      documents: Number(r.documents || r.count || 0),
    }))
    .filter((r) => r.year > 1900 && r.documents > 0)
    .sort((a, b) => a.year - b.year);

  const peak = annualRecords.reduce(
    (best, item) => (item.documents > best.documents ? item : best),
    { year: 0, documents: 0 }
  );
  const computedSpan = annualRecords.length > 0
    ? `${annualRecords[0].year}-${annualRecords[annualRecords.length - 1].year}`
    : yearsSpan;
  const peakSentence = peak.year
    ? `The strongest supplied annual point is ${peak.year} with ${peak.documents.toLocaleString()} publications.`
    : "A peak publication year is unavailable from the supplied annual records.";

  return [
    "Executive Research Summary",
    `SciAI analyzed the supplied deterministic ${analysisType} context for ${datasetName}. The available corpus context contains ${totalDocuments} indexed publications across ${computedSpan}. Total citations are ${totalCitations}. Key supplied terms include ${topKeywords}.`,
    "",
    "Scientometric Significance",
    `${peakSentence} This synthesis is grounded only in the records and metadata already computed by SciAI; unavailable metrics are not inferred or estimated.`,
    "",
    "Strategic Implications",
    "Use this brief as a deterministic overview of the current evidence scope. For richer narrative interpretation, configure or select an available AI provider; until then, SciAI preserves computed values and marks unsupported interpretation as unavailable rather than inventing findings.",
  ].join("\n");
};

export async function generateScientometricInsight(
  analysisType: string,
  records: Array<Record<string, unknown>>,
  metadata: Record<string, unknown>,
  options?: AiRequestOptions
): Promise<AiServiceResult<string>> {
  const previewRecords = records.slice(0, 20);
  const prompt = withGroundingPolicy(`Analyze these deterministic scientometric results and produce a concise scholarly synthesis.

Analysis Domain / Capability: ${analysisType}
Sample Records:
${JSON.stringify(previewRecords, null, 2)}
Metadata & Parameters:
${JSON.stringify(metadata, null, 2)}

Structure the response with: Executive Research Summary, Scientometric Significance, and Strategic Implications. Use only supplied values; unsupported metrics must be unavailable.`, "Interpret only the supplied records and metadata; do not infer missing coefficients or rates.");

  const result = await callAiText({ task: "interpretation", prompt, responseFormat: "text", temperature: 0.2, ...parseOptions(options) });
  if (result.status === "available" && result.content) return available(result.content, result.provenance, result.warnings);

  const deterministicInsight = buildDeterministicScientometricInsight(analysisType, records, metadata);
  return unavailable(deterministicInsight, result.provenance, [
    ...result.warnings,
    "AI provider output was unavailable; returned deterministic SciAI synthesis from supplied metrics.",
  ]);
}

export async function generateSemanticClusterLabels(
  clusters: ClusterLabelRequest[],
  options?: AiRequestOptions
): Promise<AiServiceResult<SemanticClusterResult[]>> {
  const deterministicLabels = clusters.map((c) => {
    const mainMember = c.top_members[0] || `Cluster ${c.cluster_id}`;
    const secondMember = c.top_members[1] || "";
    const label = secondMember ? `${mainMember} & ${secondMember}` : mainMember;
    return {
      cluster_id: c.cluster_id,
      label,
      tagline: `Cluster anchored by ${c.top_members.slice(0, 3).join(", ") || "unavailable"}`,
      discipline: "unavailable",
      thematic_summary: `This label is derived from supplied cluster members only; broader disciplinary interpretation is unavailable without a configured AI provider.`,
    };
  });

  const prompt = withGroundingPolicy(`For each supplied topological network cluster, provide a concise academic label, tagline, primary discipline, and 1-2 sentence thematic summary.

Input Clusters:
${JSON.stringify(clusters, null, 2)}

Return a strict JSON array with cluster_id, label, tagline, discipline, and thematic_summary.`, "Label from supplied members, sample titles, and keywords only.");

  const result = await callAiJson<unknown>({ task: "cluster_labeling", prompt, responseFormat: "json", temperature: 0.2, ...parseOptions(options) });
  const parsed = result.status === "available" ? validateClusterLabels(result.content) : null;
  if (parsed) return available(parsed, result.provenance, result.warnings);
  return unavailable(deterministicLabels, result.provenance, result.warnings);
}

export async function detectResearchGapsAndWhiteSpaces(
  datasetName: string,
  clusters: Array<{ name: string; top_members: string[]; size: number }>,
  motorThemes: string[],
  nicheThemes: string[],
  recentKeywords: string[],
  options?: AiRequestOptions
): Promise<AiServiceResult<{
  white_spaces: Array<{ title: string; rationale: string; bridging_topics: string[]; potential_impact: string }>;
  unexplored_intersections: Array<{ topic_a: string; topic_b: string; hypothesis: string }>;
  future_trend_forecasts: Array<{ concept: string; projected_growth: string; trajectory_rationale: string }>;
}>> {
  const fallback = {
    white_spaces: [],
    unexplored_intersections: [],
    future_trend_forecasts: [],
  };

  const cleanClusters = (clusters || [])
    .filter((c) => c && (c.name || (c.top_members && c.top_members.length > 0)))
    .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
    .slice(0, 15)
    .map((c) => ({
      name: String(c.name || "Unnamed Cluster").slice(0, 120),
      size: Number(c.size) || 0,
      top_members: (c.top_members || []).slice(0, 12).map((m) => String(m).slice(0, 80)),
    }));
  const cleanMotor = (motorThemes || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
  const cleanNiche = (nicheThemes || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
  const cleanRecent = (recentKeywords || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 25);

  if (
    cleanClusters.length === 0 &&
    cleanMotor.length === 0 &&
    cleanNiche.length === 0 &&
    cleanRecent.length === 0
  ) {
    const msg = "No thematic clusters, motor/niche themes, or recent keywords are available yet. Run clustering or thematic analysis first.";
    return unavailable(fallback, createUnavailableProvenance([], [msg]), [msg]);
  }

  const prompt = withGroundingPolicy(`Identify possible research gaps and hypotheses for dataset "${datasetName}" using only supplied context.

Active Clusters (Top ${cleanClusters.length}):
${JSON.stringify(cleanClusters, null, 2)}
Motor Themes: ${cleanMotor.join(", ") || "unavailable"}
Niche Themes: ${cleanNiche.join(", ") || "unavailable"}
Recent Keywords: ${cleanRecent.join(", ") || "unavailable"}

Return JSON with exactly these top-level keys: white_spaces, unexplored_intersections, and future_trend_forecasts. Each white_spaces item must contain title (string), rationale (string), bridging_topics (string array), and potential_impact (string). Each unexplored_intersections item must contain topic_a (string), topic_b (string), and hypothesis (string). Each future_trend_forecasts item must contain concept (string), projected_growth (string), and trajectory_rationale (string). Return only valid JSON; do not rename white_spaces to research_gaps. The white_spaces key is a compatibility field whose values should be research gaps.`, "Research gaps are hypotheses/suggestions, not measured discoveries. Avoid unsupported growth rates.");

  const result = await callAiJson<unknown>({ task: "research_gaps", prompt, responseFormat: "json", temperature: 0.3, ...parseOptions(options) });
  const parsed = result.status === "available" ? validateResearchGaps(result.content) : null;
  if (parsed) return available(parsed as typeof fallback, result.provenance, result.warnings);
  return unavailable(fallback, result.provenance, result.warnings);
}

export async function generateManuscriptSection(
  section: "abstract" | "discussion" | "limitations" | "hypotheses",
  datasetName: string,
  summaryMetrics: Record<string, unknown>,
  options?: AiRequestOptions
): Promise<AiServiceResult<string>> {
  const validMetricEntries = Object.entries(summaryMetrics || {}).filter(
    ([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)
  );
  if (validMetricEntries.length === 0) {
    const msg = "Cannot draft manuscript section without computed empirical corpus metrics. Run at least one bibliometric analysis first.";
    return unavailable("unavailable", createUnavailableProvenance([], [msg]), [msg]);
  }
  const cleanMetrics = Object.fromEntries(validMetricEntries);

  const sectionDirective =
    section === "hypotheses"
      ? "Generate 3 to 4 formal, testable scientometric research hypotheses (H1, H2, H3...) grounded directly in the supplied corpus metrics (e.g., Lotka's beta skew, Bradford core concentration, collaboration index, annual growth rate). Do NOT write an Abstract; output only structured Hypotheses with brief empirical rationale for each."
      : section === "discussion"
      ? "Draft an academic Discussion section interpreting the empirical bibliometric laws (Lotka, Bradford, collaboration dynamics, and growth rate) observed in the corpus without inventing external findings."
      : section === "limitations"
      ? "Draft a rigorous Methodological Limitations section discussing database coverage constraints, metadata completeness, and deterministic metric scope based solely on the supplied parameters."
      : "Draft a structured academic Abstract (Background, Methods, Empirical Results, Conclusions) grounded strictly in the supplied metrics.";

  const prompt = withGroundingPolicy(`Draft a publication-style ${section.toUpperCase()} section for a scientometric manuscript about "${datasetName}".

Section Requirement:
${sectionDirective}

Empirical Corpus Metrics:
${JSON.stringify(cleanMetrics, null, 2)}

Use only supplied metrics. Do NOT substitute another section type. If a specific detail is not present in the metrics, explicitly note its scope limitation rather than inventing numbers.`, "Do not add unsupported study details, coefficients, databases, or findings.");

  const result = await callAiText({ task: "manuscript_section", prompt, responseFormat: "text", temperature: 0.2, ...parseOptions(options) });
  if (result.status === "available" && result.content) return available(result.content, result.provenance, result.warnings);
  return unavailable("unavailable", result.provenance, result.warnings);
}

export async function analyzeCitationContexts(
  samplePapers: Array<{ title: string; abstract?: string; citations?: number }>,
  options?: AiRequestOptions
): Promise<AiServiceResult<{
  affirmative_adoption: number | "unavailable";
  methodological_application: number | "unavailable";
  conceptual_background: number | "unavailable";
  critical_comparative: number | "unavailable";
  sentiment_summary: string;
  exemplar_analyses: Array<{ title: string; primary_intent: string; rhetorical_role: string }>;
}>> {
  const fallback = {
    affirmative_adoption: "unavailable" as const,
    methodological_application: "unavailable" as const,
    conceptual_background: "unavailable" as const,
    critical_comparative: "unavailable" as const,
    sentiment_summary: "unavailable",
    exemplar_analyses: [],
  };

  const validSamples = (samplePapers || [])
    .filter((p) => p && typeof p.title === "string" && p.title.trim().length > 0)
    .slice(0, 10)
    .map((p) => ({
      title: p.title.trim().slice(0, 240),
      abstract: typeof p.abstract === "string" && p.abstract.trim().length >= 30 ? p.abstract.trim().slice(0, 700) : undefined,
      citations: typeof p.citations === "number" && Number.isFinite(p.citations) ? p.citations : undefined,
    }));

  const withAbstractCount = validSamples.filter((p) => Boolean(p.abstract)).length;
  if (validSamples.length === 0 || withAbstractCount === 0) {
    const msg = "Citation context analysis is unavailable: no sample papers with abstracts or full-text citing sentences were supplied.";
    return unavailable(fallback, createUnavailableProvenance([], [msg]), [msg]);
  }

  const scopeWarning = "Scope limitation: only titles and abstracts (not full-text citing sentences) are available; rhetorical intent percentages remain unavailable unless explicitly supported by citing context.";

  const prompt = withGroundingPolicy(`Analyze potential rhetorical framing from these supplied representative works only. Note that only titles and abstracts (not full-text citing sentences from downstream papers) are provided.

Representative Publications (${validSamples.length} works, ${withAbstractCount} with abstracts):
${JSON.stringify(validSamples, null, 2)}

Return JSON with affirmative_adoption, methodological_application, conceptual_background, critical_comparative, sentiment_summary, and exemplar_analyses. Because full-text citing sentences are not supplied, set affirmative_adoption, methodological_application, conceptual_background, and critical_comparative to "unavailable" rather than inventing citation-intent percentages. In sentiment_summary and exemplar_analyses, summarize only what is observable in the supplied abstracts.`, "Do not estimate citation-intent percentages without full-text citing sentences; missing values must be unavailable.");

  const result = await callAiJson<unknown>({ task: "citation_context", prompt, responseFormat: "json", temperature: 0.1, ...parseOptions(options) });
  const parsed = result.status === "available" ? validateCitationContext(result.content) : null;
  if (parsed) {
    return available(parsed as typeof fallback, result.provenance, [scopeWarning, ...result.warnings]);
  }
  return unavailable(fallback, result.provenance, [scopeWarning, ...result.warnings]);
}

interface RagYearFilter {
  minYear?: number;
  maxYear?: number;
  label: string;
}

const RAG_META_STOPWORDS = new Set([
  "most", "cited", "citations", "citation", "top", "highest", "influential",
  "documents", "document", "papers", "paper", "articles", "article", "publications", "publication",
  "published", "after", "before", "since", "until", "between", "from", "year", "years",
  "latest", "newest", "recent", "recently", "oldest", "earliest", "first",
  "list", "show", "give", "find", "what", "which", "who", "summarize", "summary",
]);

function extractRagTokens(text: string): string[] {
  const clean = extractCleanTokens(text, false);
  const years = text.match(/\b(?:19|20)\d{2}\b/g) || [];
  const unicodeWords = (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(
    (w) => !/^[a-z0-9]+$/.test(w)
  );
  return [...clean, ...years, ...unicodeWords];
}

function parseDocYear(doc: BibliometricDocument): number | null {
  const rawYear = Number(doc.year ?? (doc as any).PY);
  const maxValid = new Date().getFullYear() + 1;
  return Number.isFinite(rawYear) && rawYear > 1900 && rawYear <= maxValid
    ? Math.floor(rawYear)
    : null;
}

function parseQueryYearFilter(query: string): RagYearFilter | null {
  const q = query.trim();

  const rangeMatch = q.match(
    /(?:between|from|\u0627\u0632)\s+((?:19|20)\d{2})\s*(?:and|to|\u062a\u0627|-|\u2013)\s*((?:19|20)\d{2})/i
  );
  if (rangeMatch) {
    const y1 = Number(rangeMatch[1]);
    const y2 = Number(rangeMatch[2]);
    const minYear = Math.min(y1, y2);
    const maxYear = Math.max(y1, y2);
    return { minYear, maxYear, label: `${minYear}-${maxYear}` };
  }

  const afterMatch = q.match(/(?:after|post[-\s]|>|\u0628\u0639\u062f\s*\u0627\u0632)\s*((?:19|20)\d{2})/i);
  if (afterMatch) {
    const y = Number(afterMatch[1]);
    return { minYear: y + 1, label: `> ${y}` };
  }

  const sinceMatch = q.match(/(?:since|>=|\u0627\u0632\s*\u0633\u0627\u0644)\s*((?:19|20)\d{2})/i);
  if (sinceMatch) {
    const y = Number(sinceMatch[1]);
    return { minYear: y, label: `>= ${y}` };
  }

  const beforeMatch = q.match(/(?:before|pre[-\s]|<|\u0642\u0628\u0644\s*\u0627\u0632)\s*((?:19|20)\d{2})/i);
  if (beforeMatch) {
    const y = Number(beforeMatch[1]);
    return { maxYear: y - 1, label: `< ${y}` };
  }

  const untilMatch = q.match(/(?:until|<=|\u062a\u0627\s*\u0633\u0627\u0644)\s*((?:19|20)\d{2})/i);
  if (untilMatch) {
    const y = Number(untilMatch[1]);
    return { maxYear: y, label: `<= ${y}` };
  }

  const exactMatch = q.match(/(?:in|year|\u0633\u0627\u0644)\s+((?:19|20)\d{2})/i);
  if (exactMatch) {
    const y = Number(exactMatch[1]);
    return { minYear: y, maxYear: y, label: `= ${y}` };
  }

  return null;
}

export async function executeScientometricRAG(
  query: string,
  history: Array<{ role: "user" | "ai"; text: string }>,
  corpusDocuments: BibliometricDocument[],
  analysesSummary: Array<Record<string, unknown>>,
  options?: AiRequestOptions
): Promise<AiServiceResult<string>> {
  const yearFilter = parseQueryYearFilter(query);
  const filteredDocs = yearFilter
    ? corpusDocuments.filter((doc) => {
        const y = parseDocYear(doc);
        if (y === null) return false;
        if (yearFilter.minYear !== undefined && y < yearFilter.minYear) return false;
        if (yearFilter.maxYear !== undefined && y > yearFilter.maxYear) return false;
        return true;
      })
    : corpusDocuments;

  const wantsMostCited =
    /\b(most[-\s]?cited|top[-\s]?cited|highest[-\s]?cited|most influential|highest citations|top papers)\b|\u067e\u0631\u0627\u0633\u062a\u0646\u0627\u062f/i.test(
      query
    );
  const wantsNewest =
    /\b(latest|newest|most recent|recently published)\b|\u062c\u062f\u06cc\u062f\u062a\u0631\u06cc\u0646/i.test(
      query
    );
  const wantsOldest =
    /\b(oldest|earliest|first published)\b|\u0642\u062f\u06cc\u0645\u06cc[\u200c\s]?\u062a\u0631\u06cc\u0646/i.test(
      query
    );

  const allQueryTerms = extractRagTokens(query);
  const contentQueryTerms = allQueryTerms.filter(
    (t) => !RAG_META_STOPWORDS.has(t) && !/^(?:19|20)\d{2}$/.test(t)
  );
  const scoringTerms = contentQueryTerms.length > 0 ? contentQueryTerms : allQueryTerms;

  // Compute deterministic aggregate statistics on the active (filtered) subset
  const validYears = filteredDocs
    .map(parseDocYear)
    .filter((y): y is number => y !== null)
    .sort((a, b) => a - b);
  const citationsArr = filteredDocs
    .map((d) => Math.max(0, Number(d.citations ?? (d as any).TC ?? 0) || 0))
    .sort((a, b) => a - b);
  const totalCitations = citationsArr.reduce((acc, c) => acc + c, 0);
  const medianCitations =
    citationsArr.length > 0 ? citationsArr[Math.floor(citationsArr.length / 2)] : 0;

  const sourceCounts = new Map<string, number>();
  const authorCounts = new Map<string, number>();
  for (const doc of filteredDocs) {
    const src = (doc.source || "").trim();
    if (src) sourceCounts.set(src, (sourceCounts.get(src) || 0) + 1);
    for (const a of doc.authors || []) {
      const name = String(a || "").trim();
      if (name) authorCounts.set(name, (authorCounts.get(name) || 0) + 1);
    }
  }
  const topSources = [...sourceCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([source, count]) => ({ source, count }));
  const topAuthors = [...authorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([author, count]) => ({ author, count }));

  // Index title, keywords, abstract, authors, source, year, and country
  const docTermLists = filteredDocs.map((doc) => {
    const yearVal = parseDocYear(doc);
    const countryVal = String((doc as any).country || "");
    const rawText = [
      doc.title || "",
      (doc.keywords || []).join(" "),
      doc.abstract || "",
      (doc.authors || []).join(" "),
      doc.source || "",
      countryVal,
      yearVal !== null ? String(yearVal) : "",
    ].join(" ");
    return extractRagTokens(rawText);
  });

  const docCount = Math.max(1, docTermLists.length);
  const dfMap = new Map<string, number>();
  for (const terms of docTermLists) {
    for (const term of new Set(terms)) {
      dfMap.set(term, (dfMap.get(term) || 0) + 1);
    }
  }

  let lexicalMatchCount = 0;
  const scoredDocs = filteredDocs.map((doc, idx) => {
    const terms = docTermLists[idx] || [];
    const len = Math.max(1, terms.length);
    const tfMap = new Map<string, number>();
    for (const t of terms) {
      tfMap.set(t, (tfMap.get(t) || 0) + 1);
    }
    let tfidfScore = 0;
    for (const qt of scoringTerms) {
      const tf = (tfMap.get(qt) || 0) / len;
      const df = dfMap.get(qt) || 0;
      const idf = df > 0 ? Math.log((1 + docCount) / (1 + df)) + 1 : 0;
      tfidfScore += tf * idf * 100;
    }
    if (tfidfScore > 0) lexicalMatchCount += 1;

    const citations = Math.max(0, Number(doc.citations ?? (doc as any).TC ?? 0) || 0);
    const yearVal = parseDocYear(doc) ?? 0;
    // Apply citation boost only when there is an actual lexical match
    const citationBoost = tfidfScore > 0 ? Math.log1p(citations) * 0.25 : 0;
    return { doc, tfidfScore, score: tfidfScore + citationBoost, citations, yearVal };
  });

  const isPureRankingQuery = contentQueryTerms.length === 0 && (wantsMostCited || wantsNewest || wantsOldest);

  if (isPureRankingQuery && wantsMostCited) {
    scoredDocs.sort((a, b) => b.citations - a.citations || b.yearVal - a.yearVal);
  } else if (isPureRankingQuery && wantsNewest) {
    scoredDocs.sort((a, b) => b.yearVal - a.yearVal || b.citations - a.citations);
  } else if (isPureRankingQuery && wantsOldest) {
    scoredDocs.sort((a, b) => (a.yearVal || 9999) - (b.yearVal || 9999) || b.citations - a.citations);
  } else if (wantsMostCited && lexicalMatchCount > 0) {
    scoredDocs.sort((a, b) => {
      const aHas = a.tfidfScore > 0 ? 1 : 0;
      const bHas = b.tfidfScore > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return b.citations - a.citations || b.score - a.score;
    });
  } else if (lexicalMatchCount > 0) {
    scoredDocs.sort((a, b) => b.score - a.score || b.citations - a.citations);
  } else {
    scoredDocs.sort((a, b) => b.citations - a.citations || b.yearVal - a.yearVal);
  }

  const topContextDocs = scoredDocs.slice(0, 15).map((s) => ({
    title: s.doc.title,
    authors: (s.doc.authors || []).slice(0, 4).join(", "),
    year: parseDocYear(s.doc) ?? "unavailable",
    journal: s.doc.source || "unavailable",
    citations: s.citations,
    doi: s.doc.doi || "unavailable",
    keywords: (s.doc.keywords || []).slice(0, 6),
    abstract: s.doc.abstract
      ? s.doc.abstract.length > 500
        ? `${s.doc.abstract.slice(0, 500)}...`
        : s.doc.abstract
      : "unavailable",
  }));

  const corpusSummary = {
    totalCorpusDocuments: corpusDocuments.length,
    filteredDocumentsCount: filteredDocs.length,
    appliedYearFilter: yearFilter ? yearFilter.label : "none",
    rankingMode: isPureRankingQuery
      ? wantsMostCited
        ? "most_cited"
        : wantsNewest
        ? "newest"
        : "oldest"
      : lexicalMatchCount > 0
      ? "tfidf_metadata_relevance"
      : "fallback_top_cited_no_lexical_match",
    lexicalMatchedDocumentsCount: lexicalMatchCount,
    yearRange:
      validYears.length > 0 ? `${validYears[0]}-${validYears[validYears.length - 1]}` : "unavailable",
    citations: {
      total: totalCitations,
      mean: filteredDocs.length > 0 ? Number((totalCitations / filteredDocs.length).toFixed(2)) : 0,
      median: medianCitations,
      max: citationsArr.length > 0 ? citationsArr[citationsArr.length - 1] : 0,
    },
    topSources,
    topAuthors,
  };

  const prompt = withGroundingPolicy(`Answer the researcher's inquiry using only the supplied corpus summary, retrieved records, and analytical summaries.

Researcher Query: "${query}"

Recent Conversation:
${history.slice(-4).map((h) => `${h.role.toUpperCase()}: ${h.text}`).join("\n")}

Deterministic Corpus Summary:
${JSON.stringify(corpusSummary, null, 2)}

Retrieved Corpus Records (Top ${topContextDocs.length}):
${JSON.stringify(topContextDocs, null, 2)}

Completed Analytical Modules:
${JSON.stringify(analysesSummary.slice(0, 8), null, 2)}

Respond in the same language as the researcher's query. Cite only supplied records, DOIs, or metrics. If filteredDocumentsCount is 0 or required analytical modules are missing, state that explicitly rather than guessing.`, "RAG answers must be grounded in supplied records/analysis summaries only.");

  const result = await callAiText({ task: "rag_chat", prompt, responseFormat: "text", temperature: 0.2, ...parseOptions(options) });
  if (result.status === "available" && result.content) return available(result.content, result.provenance, result.warnings);
  return unavailable("unavailable", result.provenance, result.warnings);
}

export async function generateResearchGapMatrix(
  datasetId: string,
  datasetName: string,
  corpusDocs: BibliometricDocument[],
  thematicClusters?: string[],
  options?: AiRequestOptions
): Promise<AiServiceResult<ResearchGapMatrixOutput>> {
  const fallback: ResearchGapMatrixOutput = {
    dataset_id: datasetId,
    dataset_name: datasetName,
    proposals: [],
    matrixSummary: {
      totalIdentifiedGaps: 0,
      goldStandardCount: 0,
      moonshotCount: 0,
      incrementalCount: 0,
      recommendedTopGrantProposal: "unavailable",
      recommendedTopThesisTopic: "unavailable",
    },
  };

  if (corpusDocs.length === 0) {
    const msg = "Cannot generate research gap matrix from an empty corpus.";
    return unavailable(fallback, createUnavailableProvenance([], [msg]), [msg]);
  }

  // 1. Compute real keyword frequencies, recent/emerging keywords, and sparse co-occurrence pairs
  const validYears = corpusDocs
    .map(parseDocYear)
    .filter((y): y is number => y !== null);
  const maxYear = validYears.length > 0 ? Math.max(...validYears) : null;
  const minYear = validYears.length > 0 ? Math.min(...validYears) : null;
  const recentCutoff = maxYear !== null ? maxYear - 2 : null;

  const kwCounts = new Map<string, { label: string; total: number; recent: number }>();
  const docKwSets: Set<string>[] = [];

  for (const doc of corpusDocs) {
    const y = parseDocYear(doc);
    const isRecent = recentCutoff !== null && y !== null && y >= recentCutoff;
    const seenInDoc = new Set<string>();

    for (const rawKw of doc.keywords || []) {
      const cleaned = String(rawKw || "").trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seenInDoc.has(key)) continue;
      seenInDoc.add(key);

      const entry = kwCounts.get(key) || { label: cleaned, total: 0, recent: 0 };
      entry.total += 1;
      if (isRecent) entry.recent += 1;
      kwCounts.set(key, entry);
    }
    docKwSets.push(seenInDoc);
  }

  const rankedCoreKw = [...kwCounts.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 25);

  const coreKeywordsFormatted = rankedCoreKw.map(
    ([, v]) => `${v.label} (${v.total})`
  );

  const coreKeySet = new Set(rankedCoreKw.slice(0, 12).map(([k]) => k));
  const emergingKeywordsFormatted = [...kwCounts.entries()]
    .filter(([k, v]) => v.recent >= 2 && !coreKeySet.has(k))
    .sort((a, b) => b[1].recent / b[1].total - a[1].recent / a[1].total || b[1].recent - a[1].recent)
    .slice(0, 15)
    .map(([, v]) => `${v.label} (${v.recent}/${v.total} recent)`);

  // Find top-keyword pairs with zero co-occurrence in the corpus (structural white-space hints)
  const topForPairs = rankedCoreKw.slice(0, 15);
  const sparsePairs: string[] = [];
  for (let i = 0; i < topForPairs.length && sparsePairs.length < 10; i++) {
    for (let j = i + 1; j < topForPairs.length && sparsePairs.length < 10; j++) {
      const [kA, vA] = topForPairs[i];
      const [kB, vB] = topForPairs[j];
      let coOccur = 0;
      for (const s of docKwSets) {
        if (s.has(kA) && s.has(kB)) {
          coOccur += 1;
          if (coOccur > 0) break;
        }
      }
      if (coOccur === 0) {
        sparsePairs.push(`"${vA.label}" x "${vB.label}" (0 co-occurrences)`);
      }
    }
  }

  // 2. Select representative foundational (most-cited) and frontier (most-recent) references
  const formatRef = (doc: BibliometricDocument): string => {
    const firstAuthor = (doc.authors && doc.authors[0]) ? String(doc.authors[0]).trim() : "Unknown";
    const year = parseDocYear(doc) ?? "n.d.";
    const cites = Math.max(0, Number(doc.citations ?? (doc as any).TC ?? 0) || 0);
    const title = (doc.title || "Untitled").trim();
    const doiPart = doc.doi ? `, DOI: ${doc.doi}` : "";
    return `${firstAuthor} (${year}). ${title} [Citations: ${cites}${doiPart}]`;
  };

  const docsWithMeta = corpusDocs.map((doc, idx) => ({
    doc,
    idx,
    cites: Math.max(0, Number(doc.citations ?? (doc as any).TC ?? 0) || 0),
    year: parseDocYear(doc) ?? 0,
  }));

  const foundationalDocs = [...docsWithMeta]
    .sort((a, b) => b.cites - a.cites || b.year - a.year)
    .slice(0, 10);
  const foundationalIdx = new Set(foundationalDocs.map((d) => d.idx));

  const frontierDocs = [...docsWithMeta]
    .filter((d) => !foundationalIdx.has(d.idx) && d.year > 0)
    .sort((a, b) => b.year - a.year || b.cites - a.cites)
    .slice(0, 8);

  const foundationalRefs = foundationalDocs.map((d) => formatRef(d.doc));
  const frontierRefs = frontierDocs.map((d) => formatRef(d.doc));

  const timespan = minYear !== null && maxYear !== null ? `${minYear}-${maxYear}` : "unavailable";

  const prompt = withGroundingPolicy(`Synthesize an AI-assisted research opportunity matrix from the supplied corpus statistics, vocabulary, and representative references. Treat proposals and scores as heuristic suggestions, not computed discoveries.

Research Corpus: "${datasetName}" (${corpusDocs.length} publications, timespan: ${timespan})
Top Core Keywords (doc count): ${coreKeywordsFormatted.join(", ") || "unavailable"}
Emerging Recent Keywords: ${emergingKeywordsFormatted.join(", ") || "unavailable"}
Unconnected Top Keyword Pairs (0 co-occurrences): ${sparsePairs.join("; ") || "unavailable"}
Thematic Clusters: ${(thematicClusters || []).slice(0, 20).join(", ") || "unavailable"}

Foundational Corpus References (Most Cited):
${foundationalRefs.join("\n") || "unavailable"}

Recent Frontier References:
${frontierRefs.join("\n") || "unavailable"}

Return JSON with exactly two top-level keys: proposals and matrixSummary. Each proposals item must include id, title, subField, gapDescription, methodologicalApproach, noveltyScore (number 0-100), feasibilityScore (number 0-100), competitivenessDegree, quadrant, targetDegreeLevel, estimatedCompletionHorizon, keyFoundationalReferences (string array containing ONLY references selected from the Foundational or Recent Frontier lists above - never invent external citations), suggestedPrimaryKeywords (string array), and expectedDeliverables (string array). Use one of these exact quadrant values: "High Novelty / High Feasibility (Gold Standard Grant)", "High Novelty / Low Feasibility (High-Risk Moonshot Thesis)", "Low Novelty / High Feasibility (Low-Hanging Fruit / Incremental)", or "Low Novelty / Low Feasibility (Deprioritized)". matrixSummary must include totalIdentifiedGaps, goldStandardCount, moonshotCount, incrementalCount, recommendedTopGrantProposal, and recommendedTopThesisTopic. Return only valid JSON; do not omit required fields.`, "Scores are heuristic suggestions only; cite ONLY references explicitly provided in the prompt.");

  const result = await callAiJson<unknown>({ task: "research_gap_matrix", prompt, responseFormat: "json", temperature: 0.3, ...parseOptions(options) });
  const parsed = result.status === "available" ? validateResearchGapMatrix(result.content, datasetId, datasetName) : null;
  if (parsed) return available(parsed, result.provenance, result.warnings);
  return unavailable(fallback, result.provenance, result.warnings);
}

export async function generateMultiCorpusDiscrepancyAnalysis(
  datasetId: string,
  datasetName: string,
  corpusDocs: BibliometricDocument[]
): Promise<AiServiceResult<MultiCorpusDiscrepancyOutput>> {
  const total = corpusDocs.length;
  const buckets: Record<"WoS" | "Scopus" | "PubMed", BibliometricDocument[]> = { WoS: [], Scopus: [], PubMed: [] };
  corpusDocs.forEach((d) => {
    const src = String(d.DB || d.source || "WoS").toLowerCase();
    if (src.includes("scopus")) buckets.Scopus.push(d);
    else if (src.includes("pubmed") || src.includes("medline")) buckets.PubMed.push(d);
    else buckets.WoS.push(d);
  });

  const buildDbMetric = (database: "WoS" | "Scopus" | "PubMed") => {
    const docs = buckets[database];
    const n = docs.length;
    const totalCites = docs.reduce((acc, d) => acc + (Number(d.citations) || 0), 0);
    const oaCount = docs.filter((d: any) => Boolean(d.is_oa || d.open_access || d.oa_status)).length;
    const fundingCount = docs.filter((d: any) => Boolean(d.funding || d.FU || d.FX || (Array.isArray(d.funders) && d.funders.length > 0))).length;
    const abstractCount = docs.filter((d: any) => String(d.abstract || d.AB || "").trim().length > 20).length;
    const structuredAuthorCount = docs.filter((d: any) => Array.isArray(d.authors) && d.authors.length > 0).length;
    const disambiguation =
      n === 0 ? "Unavailable"
      : structuredAuthorCount / n >= 0.8 ? "Structured Authors"
      : "Low (Raw Text)";

    return {
      database,
      docCount: n,
      exclusiveDocCount: n,
      exclusiveRatio: total ? Number(((n / total) * 100).toFixed(1)) : 0,
      coverageRatio: total ? Number(((n / total) * 100).toFixed(1)) : 0,
      avgCitationsRecorded: n ? Number((totalCites / n).toFixed(2)) : 0,
      openAccessCoveragePct: n ? Number(((oaCount / n) * 100).toFixed(1)) : 0,
      authorDisambiguationQuality: disambiguation,
      fundingInformationCoveragePct: n ? Number(((fundingCount / n) * 100).toFixed(1)) : 0,
      abstractCompletenessPct: n ? Number(((abstractCount / n) * 100).toFixed(1)) : 0,
    };
  };

  const databaseMetrics = [buildDbMetric("WoS"), buildDbMetric("Scopus"), buildDbMetric("PubMed")];
  const nonEmptyMetrics = databaseMetrics.filter((m) => m.docCount > 0);
  const citationLeader = nonEmptyMetrics.length > 0
    ? [...nonEmptyMetrics].sort((a, b) => b.avgCitationsRecorded - a.avgCitationsRecorded)[0].database
    : "unavailable";

  return available({
    dataset_id: datasetId,
    dataset_name: datasetName,
    totalUniqueUnionDocs: total,
    databasesCompared: ["WoS", "Scopus", "PubMed"],
    databaseMetrics,
    vennIntersections: { wosOnly: buckets.WoS.length, scopusOnly: buckets.Scopus.length, pubmedOnly: buckets.PubMed.length, wosScopusOverlap: 0, wosPubmedOverlap: 0, scopusPubmedOverlap: 0, tripleUnionOverlap: 0 },
    fieldBiases: [],
    synthesizedReport: {
      citationInflationLeader: citationLeader,
      clinicalDepthLeader: "unavailable",
      eliteSelectivityLeader: "unavailable",
      recommendedIndexingStrategy: "Computed source counts are available from imported bibliographic records; cross-database overlap quality is unavailable without canonical source identifiers.",
      systematicReviewWarning: "unavailable",
    },
  }, createUnavailableProvenance([], ["This endpoint uses deterministic imported-source counts only; unsupported cross-database coverage metrics are unavailable."]));
}

export async function generatePrismaSynthesisReport(
  input: PrismaReportInput,
  options?: AiRequestOptions
): Promise<AiServiceResult<PrismaAIReport>> {
  const flow = input.flow;
  const value = (value: number | null): number | null => value !== null && Number.isFinite(value) ? value : null;
  const databaseIdentified = value(flow ? flow.identified_databases.value : input.identifiedDatabases);
  const registerIdentified = flow ? value(flow.identified_registers.value) : null;
  const identified = flow
    ? databaseIdentified !== null && registerIdentified !== null && Number.isSafeInteger(databaseIdentified + registerIdentified)
      ? databaseIdentified + registerIdentified : null
    : databaseIdentified;
  const duplicates = value(flow ? flow.removed_duplicates.value : input.removedDuplicates);
  const screened = value(flow ? flow.screened.value : input.screened);
  const excluded = value(flow ? flow.excluded_screening.value : input.excludedScreening);
  const sought = value(flow ? flow.sought_retrieval.value : input.soughtRetrieval);
  const notRetrieved = value(flow ? flow.not_retrieved.value : input.notRetrieved);
  const percent = (numerator: number | null, denominator: number | null): string =>
    numerator === null || denominator === null || denominator === 0
      ? "Not recorded" : `${((numerator / denominator) * 100).toFixed(1)}%`;
  const yieldMetrics: PrismaAIReport["yieldMetrics"] = {
    totalIdentified: identified,
    duplicateAttritionRate: percent(duplicates, identified),
    screeningAttritionRate: percent(excluded, screened),
    retrievalSuccessRate: percent(sought !== null && notRetrieved !== null ? sought - notRetrieved : null, sought),
    // Studies and reports/records are different units; no linkage is recorded here.
    eligibilityRetentionRate: "Not recorded",
    finalInclusionYield: "Not recorded",
  };
  const missing = flow?.consistency.warnings || [];
  const fallback: PrismaAIReport = {
    datasetName: input.datasetName || "Bibliometric Dataset",
    generatedAt: new Date().toISOString(),
    executiveSummary: "This version-scoped PRISMA workflow is incomplete. Unrecorded selection decisions are not estimates or zero counts.",
    methodologyNarrative: `The PRISMA flow for this dataset version uses persisted ingestion and deduplication provenance plus explicitly entered review decisions. ${missing.join(" ")}`,
    yieldMetrics,
    exclusionReasonsSynthesis: input.excludedEligibilityReasons.map((r) => ({ reason: r.reason, count: r.count, impactAssessment: "Not assessed" })),
    prismaComplianceChecklist: [],
    methodologicalStrengths: [],
    limitationsAndBiases: missing,
    recommendationsForAuthors: [],
  };

  const prompt = withGroundingPolicy(`Synthesize a cautious PRISMA 2020 methodology narrative from this version-scoped workflow.\n\n${JSON.stringify(input, null, 2)}\n\nReturn ONLY valid JSON with these exact keys: executiveSummary (string), methodologyNarrative (string), extractionOutcomesAssessment ({ overallVerdict, fieldCompletenessNarrative, extractionIntegrityScore, potentialExtractionBiases, recommendedCleaningActions }), prismaComplianceChecklist ([{ itemNumber, topic, status, notes }]), methodologicalStrengths (string[]), limitationsAndBiases (string[]), recommendationsForAuthors (string[]). Preserve null as "Not recorded"; never infer missing counts, decisions, or studies from records/reports. Do not claim PRISMA verification or compliance merely because counts exist. Explain provenance and incomplete steps.`, "PRISMA report must use persisted counts only; missing values remain not recorded.");
  const result = await callAiJson<unknown>({ task: "prisma_report", prompt, responseFormat: "json", temperature: 0.2, ...parseOptions(options) });
  const parsed = result.status === "available" ? validatePrismaReport(result.content, fallback) : null;
  if (parsed) return available({ ...parsed, yieldMetrics, limitationsAndBiases: [...missing, ...(parsed.limitationsAndBiases || [])] }, result.provenance, [...missing, ...result.warnings]);
  return unavailable(fallback, result.provenance, [...missing, ...result.warnings]);
}

