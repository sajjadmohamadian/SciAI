import { BibliometricDocument } from "../src/types.js";
import { splitAuthors, splitKeywords, extractCountry } from "./scientometrics.js";

export interface CorpusProfile {
  name: string;
  totalDocs: number;
  totalCitations: number;
  meanCitations: number;
  medianCitations: number;
  hIndex: number;
  gIndex: number;
  uncitedRate: number; // percentage of papers with 0 citations
  top10PctCitations: number; // citations threshold for top 10%
  meanAuthorsPerPaper: number;
  mcpRatio: number; // multi-country publication percentage
  uniqueVenues: number;
  bradfordCoreCount: number;
  bradfordK: number;
  uniqueKeywords: number;
  timespan: string;
  cagr: number; // Compound Annual Growth Rate
}

export interface DistributionMetrics {
  min: number;
  q25: number;
  median: number;
  q75: number;
  iqr: number;
  max: number;
  mean: number;
  stdDev: number;
  variance: number;
  standardError: number;
  skewness: number;
}

export interface EcdfPoint {
  value: number;
  cdfA: number;
  cdfB: number;
  difference: number;
  isMaxD: boolean;
}

export interface Contingency2x2 {
  name: string;
  table: {
    row1Label: string;
    row2Label: string;
    col1Label: string;
    col2Label: string;
    a11: number; // e.g. MCP A
    a12: number; // e.g. SCP A
    a21: number; // e.g. MCP B
    a22: number; // e.g. SCP B
  };
  chi2: number;
  chi2Yates: number;
  pValue: number;
  significant: boolean;
  oddsRatio: number;
  oddsRatioCi95: [number, number];
  interpretation: string;
}

export interface StatisticalComparison {
  mannWhitneyU: {
    uStatistic: number;
    uA: number;
    uB: number;
    zScore: number;
    pValue: number;
    significant: boolean;
    cliffsDelta: number;
    rankBiserial: number;
    effectSize: "Negligible" | "Small" | "Medium" | "Large";
    interpretation: string;
    interpretationFa: string;
  };
  kolmogorovSmirnov: {
    dStatistic: number;
    criticalValue: number;
    pValue: number;
    significant: boolean;
    maxDLocation: number; // citation value where max D occurs
    interpretation: string;
    interpretationFa: string;
  };
  welchTTest: {
    tStatistic: number;
    degreesOfFreedom: number;
    pValue: number;
    significant: boolean;
    meanDiff: number;
    meanDiffCi95: [number, number];
    cohensD: number;
    effectSize: "Negligible" | "Small" | "Medium" | "Large";
    interpretation: string;
    interpretationFa: string;
  };
  permutationTest: {
    observedDiff: number;
    resamples: number;
    pValue: number;
    significant: boolean;
    bootstrapCi95: [number, number];
    interpretation: string;
    interpretationFa: string;
  };
  chiSquareCollaboration: Contingency2x2;
  chiSquareElitePapers: Contingency2x2;
  distributionA: DistributionMetrics;
  distributionB: DistributionMetrics;
  ecdfPoints: EcdfPoint[];
}

export interface ThematicBenchmarking {
  jaccardSimilarity: number;
  cosineSimilarity: number;
  sharedKeywordsCount: number;
  distinctiveKeywordsA: Array<{ keyword: string; freqA: number; freqB: number; specificity: number; pearsonResidual: number }>;
  distinctiveKeywordsB: Array<{ keyword: string; freqA: number; freqB: number; specificity: number; pearsonResidual: number }>;
  cramersV: number;
  entityChiSquare: number;
  sharedBridgeKeywords: Array<{ keyword: string; freqA: number; freqB: number; balance: number }>;
}

export interface RadarDimension {
  dimension: string;
  scoreA: number; // 0 - 100
  scoreB: number; // 0 - 100
  metricLabelA: string;
  metricLabelB: string;
}

export interface GroupOverlapMetrics {
  isOverlapping: boolean;
  sharedDocsCount: number;
  unionDocsCount: number;
  jaccardOverlapPct: number;
  methodologicalNote: string;
}

export interface BenchmarkReport {
  corpusA: CorpusProfile;
  corpusB: CorpusProfile;
  statistics: StatisticalComparison;
  overlap: GroupOverlapMetrics;
  thematics: ThematicBenchmarking;
  radarScores: RadarDimension[];
  yearlyTrends: Array<{
    year: number;
    docsA: number;
    docsB: number;
    citesA: number;
    citesB: number;
  }>;
  executiveSummary: string;
}

// -------------------------------------------------------------
// Biblium Comparative Benchmarking Engine
// -------------------------------------------------------------

// --- Rigorous Statistical Helpers (Seeded PRNG, Exact t/Beta, Fisher Exact, Missing Data) ---
function createSeededRng(seed: number = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseValidCitations(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseValidYear(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1900 && n <= 2030 ? n : null;
}

function normalizeDoi(value: unknown): string {
  if (!value) return "";
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "")
    .replace(/[.,;)\]]+$/, "")
    .trim();
}

function normalizeUnicodeTitle(value: unknown): string {
  if (!value) return "";
  return String(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

function logGamma(z: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function logFactorial(n: number): number {
  return n <= 1 ? 0 : logGamma(n + 1);
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (bt * betaContinuedFraction(1 - x, b, a)) / b;
}

function studentTTwoTailedP(tAbs: number, df: number): number {
  if (!Number.isFinite(tAbs) || df <= 0) return 1;
  const x = df / (df + tAbs * tAbs);
  return Math.min(1, Math.max(0, regularizedBeta(x, df / 2, 0.5)));
}

function studentTCritical95(df: number): number {
  if (df <= 0) return 1.96;
  let lo = 0;
  let hi = 20;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const p = studentTTwoTailedP(mid, df);
    if (p > 0.05) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function hypergeometricProb(a: number, r1: number, r2: number, c1: number, n: number): number {
  return Math.exp(
    logFactorial(r1) + logFactorial(r2) + logFactorial(c1) + logFactorial(n - c1) -
    (logFactorial(n) + logFactorial(a) + logFactorial(r1 - a) + logFactorial(c1 - a) + logFactorial(r2 - (c1 - a)))
  );
}

function fisherExactTwoTailed(a11: number, a12: number, a21: number, a22: number): number {
  const r1 = a11 + a12;
  const r2 = a21 + a22;
  const c1 = a11 + a21;
  const n = r1 + r2;
  if (n <= 0) return 1;
  const minA = Math.max(0, c1 - r2);
  const maxA = Math.min(r1, c1);
  const pObs = hypergeometricProb(a11, r1, r2, c1, n);
  let pSum = 0;
  for (let a = minA; a <= maxA; a++) {
    const pa = hypergeometricProb(a, r1, r2, c1, n);
    if (pa <= pObs + 1e-12) pSum += pa;
  }
  return Math.min(1, Math.max(0, pSum));
}

function standardNormalCdf(z: number): number {
  const absZ = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * absZ);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const upper = (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * absZ * absZ) * poly;
  return z >= 0 ? 1 - upper : upper;
}

export class BibliumBenchmarkingEngine {
  docsA: BibliometricDocument[];
  docsB: BibliometricDocument[];
  nameA: string;
  nameB: string;

  constructor(
    docsA: BibliometricDocument[],
    docsB: BibliometricDocument[],
    nameA: string = "Corpus A",
    nameB: string = "Corpus B"
  ) {
    this.docsA = docsA;
    this.docsB = docsB;
    this.nameA = nameA;
    this.nameB = nameB;
  }

  // Generate complete comparative benchmark
  runBenchmark(): BenchmarkReport {
    const profileA = this.computeProfile(this.docsA, this.nameA);
    const profileB = this.computeProfile(this.docsB, this.nameB);

    const overlap = this.computeGroupOverlap();
    const stats = this.computeStatisticalTests();
    const thematics = this.computeThematicComparison();
    const radar = this.computeRadarDimensions(profileA, profileB);
    const trends = this.computeYearlyTrends();

    const executive = this.generateExecutiveSummary(profileA, profileB, stats);

    return {
      corpusA: profileA,
      corpusB: profileB,
      statistics: stats,
      overlap,
      thematics,
      radarScores: radar,
      yearlyTrends: trends,
      executiveSummary: executive,
    };
  }

    private isMultiCountryDoc(d: BibliometricDocument): boolean {
    if (Array.isArray(d.countries) && d.countries.length > 1) return true;
    const rawCountry = (d.country || "").trim();
    if (rawCountry) {
      const parts = rawCountry.split(/[;,|/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (new Set(parts).size > 1 || rawCountry.toLowerCase().includes("international")) return true;
    }
    return false;
  }

  // 1. Compute Individual Corpus Scientometric Profile
  private computeProfile(docs: BibliometricDocument[], name: string): CorpusProfile {
    const n = Math.max(1, docs.length);
    const citationsList = docs
      .map((d) => parseValidCitations(d.citations))
      .filter((c): c is number => c !== null)
      .sort((a, b) => b - a);
    const citDenom = Math.max(1, citationsList.length);
    const totalCitations = citationsList.reduce((a, b) => a + b, 0);
    const meanCitations = citationsList.length > 0 ? Number((totalCitations / citDenom).toFixed(2)) : 0;

    // Median citations
    const mid = Math.floor(citationsList.length / 2);
    const medianCitations = citationsList.length === 0
      ? 0
      : citationsList.length % 2 !== 0
        ? citationsList[mid] || 0
        : Number((((citationsList[mid - 1] || 0) + (citationsList[mid] || 0)) / 2).toFixed(1));

    // h-index
    let hIndex = 0;
    for (let i = 0; i < citationsList.length; i++) {
      if (citationsList[i] >= i + 1) {
        hIndex = i + 1;
      } else {
        break;
      }
    }

    // g-index: largest g such that sum of top g citations >= g^2
    let gIndex = 0;
    let cumCites = 0;
    for (let i = 0; i < citationsList.length; i++) {
      cumCites += citationsList[i];
      if (cumCites >= (i + 1) * (i + 1)) {
        gIndex = i + 1;
      }
    }

    // Uncited rate (papers with valid 0 citations, excluding missing/null citation records)
    const uncitedCount = citationsList.filter((c) => c === 0).length;
    const uncitedRate = citationsList.length > 0 ? Number(((uncitedCount / citDenom) * 100).toFixed(1)) : 0;

    // Top 10% threshold (no fallback invention when 90th percentile is 0)
    const top10Idx = Math.max(0, Math.ceil(citDenom * 0.1) - 1);
    const top10PctCitations = citationsList.length > 0 ? (citationsList[top10Idx] ?? 0) : 0;

    // Authors per paper
    let totalAuthors = 0;
    let internationalDocs = 0;
    docs.forEach((d) => {
      const authors = d.authors && d.authors.length > 0 ? d.authors : [];
      totalAuthors += authors.length || 1;

      if (this.isMultiCountryDoc(d)) {
        internationalDocs++;
      }
    });
    const meanAuthorsPerPaper = Number((totalAuthors / n).toFixed(2));
    const mcpRatio = Number(((internationalDocs / n) * 100).toFixed(1));

    // Venues & Bradford
    const venueCounts: Record<string, number> = {};
    docs.forEach((d) => {
      const v = (d.source || d.SO || "Unknown").trim();
      venueCounts[v] = (venueCounts[v] || 0) + 1;
    });
    const sortedVenues = Object.entries(venueCounts).sort((a, b) => b[1] - a[1]);
    const uniqueVenues = sortedVenues.length;

    // Bradford 3-zone partition (~1/3 of docs per zone) and geometric multiplier k = sqrt((z2/z1)*(z3/z2))
    const oneThird = n / 3;
    const twoThirds = (2 * n) / 3;
    let z1 = 0, z2 = 0, z3 = 0;
    let runningDocs = 0;
    for (const [, cnt] of sortedVenues) {
      runningDocs += cnt;
      if (z1 === 0 || runningDocs - cnt < oneThird) z1++;
      else if (runningDocs - cnt < twoThirds) z2++;
      else z3++;
    }
    const bradfordCoreCount = z1;
    let bradfordK = 1;
    if (z1 > 0 && z2 > 0 && z3 > 0) {
      bradfordK = Number(Math.sqrt((z2 / z1) * (z3 / z2)).toFixed(2));
    } else if (z1 > 0 && z2 > 0) {
      bradfordK = Number((z2 / z1).toFixed(2));
    }

    // Keywords
    const keywordSet = new Set<string>();
    docs.forEach((d) => {
      const kws: string[] = d.keywords && d.keywords.length > 0
        ? d.keywords
        : (Array.isArray(d.DE) ? d.DE : (typeof d.DE === "string" ? splitKeywords(d.DE) : []));
      kws.forEach((k) => keywordSet.add(k.toLowerCase().trim()));
    });

    // Timespan & CAGR strictly from valid publication years (no fabricated default years)
    const years = docs.map((d) => parseValidYear(d.year)).filter((y): y is number => y !== null);
    const minYear = years.length ? Math.min(...years) : null;
    const maxYear = years.length ? Math.max(...years) : null;
    const timespan = minYear !== null && maxYear !== null ? `${minYear}?${maxYear}` : "Unavailable";

    const startDocs = minYear !== null ? years.filter((y) => y === minYear).length : 0;
    const endDocs = maxYear !== null ? years.filter((y) => y === maxYear).length : 0;
    const yearSpan = minYear !== null && maxYear !== null ? maxYear - minYear : 0;
    const cagr = startDocs > 0 && endDocs > 0 && yearSpan > 0
      ? Number(((Math.pow(endDocs / startDocs, 1 / yearSpan) - 1) * 100).toFixed(1))
      : 0;

    return {
      name,
      totalDocs: docs.length,
      totalCitations,
      meanCitations,
      medianCitations,
      hIndex,
      gIndex,
      uncitedRate,
      top10PctCitations,
      meanAuthorsPerPaper,
      mcpRatio,
      uniqueVenues,
      bradfordCoreCount,
      bradfordK,
      uniqueKeywords: keywordSet.size,
      timespan,
      cagr: isNaN(cagr) ? 0 : cagr,
    };
  }

  // Helper to compute five-number summary and moment-based distribution metrics
  private computeDistribution(vals: number[]): DistributionMetrics {
    const n = Math.max(1, vals.length);
    const sorted = [...vals].sort((a, b) => a - b);
    const min = sorted[0] || 0;
    const max = sorted[sorted.length - 1] || 0;

    const getPercentile = (p: number) => {
      const idx = (sorted.length - 1) * p;
      const lower = Math.floor(idx);
      const upper = Math.ceil(idx);
      const weight = idx - lower;
      return Number(((sorted[lower] || 0) * (1 - weight) + (sorted[upper] || 0) * weight).toFixed(1));
    };

    const q25 = getPercentile(0.25);
    const median = getPercentile(0.5);
    const q75 = getPercentile(0.75);
    const iqr = Number((q75 - q25).toFixed(1));

    const sum = sorted.reduce((a, b) => a + b, 0);
    const mean = Number((sum / n).toFixed(2));

    const sumSqDiff = sorted.reduce((a, b) => a + Math.pow(b - mean, 2), 0);
    const variance = n > 1 ? Number((sumSqDiff / (n - 1)).toFixed(2)) : 0;
    const stdDev = Number(Math.sqrt(variance).toFixed(2));
    const standardError = Number((stdDev / Math.sqrt(n)).toFixed(2));

    // Fisher-Pearson coefficient of skewness
    let skewness = 0;
    if (n > 2 && stdDev > 0) {
      const m3 = sorted.reduce((a, b) => a + Math.pow(b - mean, 3), 0) / n;
      skewness = Number((m3 / Math.pow(stdDev, 3)).toFixed(3));
    }

    return {
      min,
      q25,
      median,
      q75,
      iqr,
      max,
      mean,
      stdDev,
      variance,
      standardError,
      skewness,
    };
  }

    // Compute Umek (2026) BiblioGroup Overlap Diagnostics (Cover vs Partition)
  private getCanonicalDocKey(d: BibliometricDocument): string {
    const doi = normalizeDoi(d.doi || (d as any).DOI);
    if (doi) return `doi:${doi}`;
    const ut = String((d as any).UT || "").trim().toLowerCase();
    if (ut) return `ut:${ut}`;
    const title = normalizeUnicodeTitle(d.title || (d as any).TI);
    const yr = parseValidYear(d.year);
    if (title && yr !== null) return `ty:${title.slice(0, 120)}:${yr}`;
    if (title) return `title:${title.slice(0, 120)}`;
    return `id:${String(d.id || "")}`;
  }

  private cachedOverlap?: GroupOverlapMetrics;
  private computeGroupOverlap(): GroupOverlapMetrics {
    if (!this.cachedOverlap) {
      this.cachedOverlap = this.computeGroupOverlapUncached();
    }
    return this.cachedOverlap;
  }

  private computeGroupOverlapUncached(): GroupOverlapMetrics {
    const keysA = new Set(this.docsA.map((d) => this.getCanonicalDocKey(d)));
    const keysB = new Set(this.docsB.map((d) => this.getCanonicalDocKey(d)));
    let shared = 0;
    for (const k of keysA) {
      if (keysB.has(k)) shared++;
    }
    const union = new Set([...keysA, ...keysB]).size || 1;
    const jaccardPct = Number(((shared / union) * 100).toFixed(1));
    const isOverlapping = shared > 0;
    return {
      isOverlapping,
      sharedDocsCount: shared,
      unionDocsCount: union,
      jaccardOverlapPct: jaccardPct,
      methodologicalNote: isOverlapping
        ? `Overlapping datasets detected (${shared} shared records, Jaccard = ${jaccardPct}%). Independent-sample tests are Not estimable because records violate independence; use disjoint subsets for valid hypothesis testing.`
        : "Disjoint partition verified (0 overlapping records). Standard independent-sample tests satisfy independence assumptions.",
    };
  }

  // 2. Compute Non-Parametric, Parametric & Resampling Statistical Tests
  private computeStatisticalTests(): StatisticalComparison {
    const overlap = this.computeGroupOverlap();
    const isDep = overlap.isOverlapping;

    // Strictly separate missing/invalid citations from genuine zeroes
    const citesA = this.docsA.map((d) => parseValidCitations(d.citations)).filter((v): v is number => v !== null);
    const citesB = this.docsB.map((d) => parseValidCitations(d.citations)).filter((v): v is number => v !== null);
    const nA = citesA.length;
    const nB = citesB.length;
    const safeNA = Math.max(1, nA);
    const safeNB = Math.max(1, nB);

    const distA = this.computeDistribution(citesA);
    const distB = this.computeDistribution(citesB);

    // --- 1. Mann-Whitney U Test (Consistent A vs B Direction + Tie Correction) ---
    const combined: Array<{ val: number; group: "A" | "B" }> = [
      ...citesA.map((v) => ({ val: v, group: "A" as const })),
      ...citesB.map((v) => ({ val: v, group: "B" as const })),
    ].sort((a, b) => a.val - b.val);

    let rankSumA = 0;
    let tieCorrectionSum = 0;
    let idxRank = 0;
    while (idxRank < combined.length) {
      let endIdx = idxRank;
      while (endIdx + 1 < combined.length && combined[endIdx + 1].val === combined[idxRank].val) endIdx++;
      const tieCount = endIdx - idxRank + 1;
      if (tieCount > 1) tieCorrectionSum += Math.pow(tieCount, 3) - tieCount;
      const midRank = (idxRank + 1 + (endIdx + 1)) / 2;
      for (let k = idxRank; k <= endIdx; k++) {
        if (combined[k].group === "A") rankSumA += midRank;
      }
      idxRank = endIdx + 1;
    }

    const uA = Math.max(0, rankSumA - (nA * (nA + 1)) / 2);
    const uB = Math.max(0, nA * nB - uA);
    const uStat = Math.min(uA, uB);
    const nTotal = nA + nB;
    const meanU = (nA * nB) / 2;
    const tieFactor = nTotal > 1 ? tieCorrectionSum / (nTotal * (nTotal - 1)) : 0;
    const varU = (nA * nB * Math.max(0, nTotal + 1 - tieFactor)) / 12;
    const sigmaU = varU > 0 ? Math.sqrt(varU) : 0;
    const zScore = !isDep && sigmaU > 0 ? Number(((uA - meanU) / sigmaU).toFixed(3)) : 0;
    const pValU = !isDep && nA > 0 && nB > 0 && sigmaU > 0
      ? Number(Math.min(1, Math.max(0, 2 * (1 - standardNormalCdf(Math.abs(zScore))))).toFixed(4))
      : 1;

    // Consistent direction: positive Cliff's delta & rank-biserial mean Group A > Group B
    const cliffsDelta = nA > 0 && nB > 0 ? Number(((2 * uA) / (nA * nB) - 1).toFixed(3)) : 0;
    const rankBiserial = cliffsDelta;
    let effectSize: "Negligible" | "Small" | "Medium" | "Large" = "Negligible";
    const absDelta = Math.abs(cliffsDelta);
    if (absDelta >= 0.474) effectSize = "Large";
    else if (absDelta >= 0.33) effectSize = "Medium";
    else if (absDelta >= 0.147) effectSize = "Small";

    // --- 2. Two-Sample Kolmogorov-Smirnov Test (Discrete-Ties Noted) ---
    const allValues = Array.from(new Set([...citesA, ...citesB])).sort((a, b) => a - b);
    let maxD = 0;
    let maxDVal = 0;
    const ecdfPoints: EcdfPoint[] = [];
    const stepInterval = Math.max(1, Math.floor(allValues.length / 50));
    for (let i = 0; i < allValues.length; i++) {
      const val = allValues[i];
      const cdfA = Number((citesA.filter((v) => v <= val).length / safeNA).toFixed(3));
      const cdfB = Number((citesB.filter((v) => v <= val).length / safeNB).toFixed(3));
      const diff = Number(Math.abs(cdfA - cdfB).toFixed(3));
      if (diff > maxD) {
        maxD = diff;
        maxDVal = val;
      }
      if (i % stepInterval === 0 || i === allValues.length - 1) {
        ecdfPoints.push({ value: val, cdfA, cdfB, difference: diff, isMaxD: false });
      }
    }
    ecdfPoints.forEach((pt) => { if (pt.value === maxDVal) pt.isMaxD = true; });

    const dStat = Number(maxD.toFixed(3));
    const ksCrit = nA > 0 && nB > 0 ? Number((1.36 * Math.sqrt((nA + nB) / (nA * nB))).toFixed(3)) : 1;
    const nEff = nA > 0 && nB > 0 ? (nA * nB) / (nA + nB) : 0;
    const lambdaKS = nEff > 0 ? (Math.sqrt(nEff) + 0.12 + 0.11 / Math.sqrt(nEff)) * dStat : 0;
    let ksPVal = 1.0;
    if (!isDep && lambdaKS > 0) {
      let sumKS = 0;
      for (let k = 1; k <= 5; k++) {
        sumKS += Math.pow(-1, k - 1) * Math.exp(-2 * k * k * lambdaKS * lambdaKS);
      }
      ksPVal = Math.min(1, Math.max(0, Number((2 * sumKS).toFixed(4))));
    }
    const ksSignificant = !isDep && nA > 0 && nB > 0 && ksPVal < 0.05;

    // --- 3. Welch's Two-Sample t-Test (Exact Incomplete Beta p-value & CI) ---
    const meanDiff = Number((distA.mean - distB.mean).toFixed(2));
    const varA = nA > 1 ? distA.variance : 0;
    const varB = nB > 1 ? distB.variance : 0;
    const seA = nA > 0 ? varA / nA : 0;
    const seB = nB > 0 ? varB / nB : 0;
    const seDiff = Math.sqrt(seA + seB);
    const tStat = !isDep && seDiff > 0 ? Number((meanDiff / seDiff).toFixed(3)) : 0;

    const numDf = Math.pow(seA + seB, 2);
    const denDf = (nA > 1 ? Math.pow(seA, 2) / (nA - 1) : 0) + (nB > 1 ? Math.pow(seB, 2) / (nB - 1) : 0);
    const dfWelch = denDf > 0 ? Math.max(1, Math.round(numDf / denDf)) : Math.max(1, nA + nB - 2);
    const pValT = !isDep && nA > 1 && nB > 1 && seDiff > 0
      ? Number(studentTTwoTailedP(Math.abs(tStat), dfWelch).toFixed(4))
      : 1;

    const pooledVar = nA + nB > 2 ? ((nA - 1) * varA + (nB - 1) * varB) / (nA + nB - 2) : 0;
    const pooledStd = Math.sqrt(Math.max(0, pooledVar));
    const cohensD = pooledStd > 0 ? Number((meanDiff / pooledStd).toFixed(3)) : 0;
    let tEffectSize: "Negligible" | "Small" | "Medium" | "Large" = "Negligible";
    const absD = Math.abs(cohensD);
    if (absD >= 0.8) tEffectSize = "Large";
    else if (absD >= 0.5) tEffectSize = "Medium";
    else if (absD >= 0.2) tEffectSize = "Small";

    const tCrit95 = studentTCritical95(dfWelch);
    const ciLow = Number((meanDiff - tCrit95 * seDiff).toFixed(2));
    const ciHigh = Number((meanDiff + tCrit95 * seDiff).toFixed(2));

    // --- 4. Monte Carlo Permutation WITHOUT Replacement + (extremeCount + 1) / (B + 1) ---
    const permReps = 1000;
    const rng = createSeededRng(42);
    let permPVal = 1;
    let permSignificant = false;
    let bootCiLow = ciLow;
    let bootCiHigh = ciHigh;
    let permNoteEn = "";
    let permNoteFa = "";

    const keysA = new Set(this.docsA.map((d) => this.getCanonicalDocKey(d)));
    const keysB = new Set(this.docsB.map((d) => this.getCanonicalDocKey(d)));
    const disjointA = isDep
      ? this.docsA.filter((d) => !keysB.has(this.getCanonicalDocKey(d))).map((d) => parseValidCitations(d.citations)).filter((v): v is number => v !== null)
      : citesA;
    const disjointB = isDep
      ? this.docsB.filter((d) => !keysA.has(this.getCanonicalDocKey(d))).map((d) => parseValidCitations(d.citations)).filter((v): v is number => v !== null)
      : citesB;

    if (disjointA.length >= 2 && disjointB.length >= 2) {
      const pNA = disjointA.length;
      const pNB = disjointB.length;
      const obsDiffPerm = disjointA.reduce((a, b) => a + b, 0) / pNA - disjointB.reduce((a, b) => a + b, 0) / pNB;
      const pool = [...disjointA, ...disjointB];
      const totalPool = pool.length;
      let extremeCount = 0;
      const bootDiffs: number[] = [];

      for (let r = 0; r < permReps; r++) {
        // Proper Fisher-Yates permutation WITHOUT replacement
        for (let i = totalPool - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = pool[i];
          pool[i] = pool[j];
          pool[j] = tmp;
        }
        let sumA = 0;
        let sumB = 0;
        for (let i = 0; i < pNA; i++) sumA += pool[i];
        for (let i = pNA; i < totalPool; i++) sumB += pool[i];
        const permDiff = sumA / pNA - sumB / pNB;
        if (Math.abs(permDiff) >= Math.abs(obsDiffPerm) - 1e-12) extremeCount++;

        // Bootstrap CI with replacement
        let bSumA = 0, bSumB = 0;
        for (let i = 0; i < pNA; i++) bSumA += disjointA[Math.floor(rng() * pNA)];
        for (let i = 0; i < pNB; i++) bSumB += disjointB[Math.floor(rng() * pNB)];
        bootDiffs.push(bSumA / pNA - bSumB / pNB);
      }

      permPVal = Number(((extremeCount + 1) / (permReps + 1)).toFixed(4));
      permSignificant = permPVal < 0.05;
      bootDiffs.sort((a, b) => a - b);
      bootCiLow = Number((bootDiffs[Math.floor(permReps * 0.025)] ?? ciLow).toFixed(2));
      bootCiHigh = Number((bootDiffs[Math.floor(permReps * 0.975)] ?? ciHigh).toFixed(2));
      const scope = isDep ? `disjoint subsets (nA=${pNA}, nB=${pNB}; ${overlap.sharedDocsCount} shared excluded)` : `nA=${pNA}, nB=${pNB}`;
      permNoteEn = permSignificant
        ? `Permutation test without replacement (${permReps} shuffles, ${scope}) yields p = ${permPVal} (95% Bootstrap CI: [${bootCiLow}, ${bootCiHigh}]).`
        : `Permutation test without replacement (${permReps} shuffles, ${scope}) shows no significant difference (p = ${permPVal}, 95% Bootstrap CI: [${bootCiLow}, ${bootCiHigh}]).`;
      permNoteFa = permNoteEn;
    } else {
      permNoteEn = "Not estimable (insufficient non-overlapping observations in one or both groups).";
      permNoteFa = permNoteEn;
    }

    // --- 5. Contingency Tables (Fisher's Exact when min expected < 5, else Yates Chi-Square) ---
    const analyzeContingency2x2 = (
      name: string, r1: string, r2: string, c1: string, c2: string,
      a11: number, a12: number, a21: number, a22: number
    ): Contingency2x2 => {
      const r1T = a11 + a12;
      const r2T = a21 + a22;
      const c1T = a11 + a21;
      const c2T = a12 + a22;
      const total = r1T + r2T;

      const exp11 = total > 0 ? (r1T * c1T) / total : 0;
      const exp12 = total > 0 ? (r1T * c2T) / total : 0;
      const exp21 = total > 0 ? (r2T * c1T) / total : 0;
      const exp22 = total > 0 ? (r2T * c2T) / total : 0;
      const minExpected = Math.min(exp11, exp12, exp21, exp22);

      const chi2 = total > 0 ? Number((
        (exp11 > 0 ? Math.pow(a11 - exp11, 2) / exp11 : 0) +
        (exp12 > 0 ? Math.pow(a12 - exp12, 2) / exp12 : 0) +
        (exp21 > 0 ? Math.pow(a21 - exp21, 2) / exp21 : 0) +
        (exp22 > 0 ? Math.pow(a22 - exp22, 2) / exp22 : 0)
      ).toFixed(3)) : 0;

      const chi2Yates = total > 0 ? Number((
        (exp11 > 0 ? Math.pow(Math.max(0, Math.abs(a11 - exp11) - 0.5), 2) / exp11 : 0) +
        (exp12 > 0 ? Math.pow(Math.max(0, Math.abs(a12 - exp12) - 0.5), 2) / exp12 : 0) +
        (exp21 > 0 ? Math.pow(Math.max(0, Math.abs(a21 - exp21) - 0.5), 2) / exp21 : 0) +
        (exp22 > 0 ? Math.pow(Math.max(0, Math.abs(a22 - exp22) - 0.5), 2) / exp22 : 0)
      ).toFixed(3)) : 0;

      const useFisher = minExpected < 5;
      const pVal = isDep || total === 0
        ? 1
        : useFisher
          ? Number(fisherExactTwoTailed(a11, a12, a21, a22).toFixed(4))
          : Number(Math.min(1, Math.max(0, 2 * (1 - standardNormalCdf(Math.sqrt(chi2Yates))))).toFixed(4));

      const significant = !isDep && total > 0 && pVal < 0.05;

      // Haldane-Anscombe correction (+0.5) when any cell is 0
      const hasZero = a11 === 0 || a12 === 0 || a21 === 0 || a22 === 0;
      const oa11 = a11 + (hasZero ? 0.5 : 0);
      const oa12 = a12 + (hasZero ? 0.5 : 0);
      const oa21 = a21 + (hasZero ? 0.5 : 0);
      const oa22 = a22 + (hasZero ? 0.5 : 0);
      const oddsRatio = Number(((oa11 * oa22) / (oa12 * oa21)).toFixed(2));
      const seLnOr = Math.sqrt(1 / oa11 + 1 / oa12 + 1 / oa21 + 1 / oa22);
      const lnOr = Math.log(oddsRatio);
      const orCiLow = Number(Math.exp(lnOr - 1.96 * seLnOr).toFixed(2));
      const orCiHigh = Number(Math.exp(lnOr + 1.96 * seLnOr).toFixed(2));

      const methodLabel = useFisher ? "Fisher's exact test (min expected < 5)" : "Yates-corrected Chi-square";
      const interpretation = isDep
        ? "Not estimable (overlapping/dependent groups violate independence assumptions)."
        : significant
          ? `${methodLabel} indicates significant association (p = ${pVal}, OR = ${oddsRatio} [95% CI: ${orCiLow}?${orCiHigh}]).`
          : `${methodLabel} shows no statistically significant association (p = ${pVal}, OR = ${oddsRatio} [95% CI: ${orCiLow}?${orCiHigh}]).`;

      return {
        name,
        table: { row1Label: r1, row2Label: r2, col1Label: c1, col2Label: c2, a11, a12, a21, a22 },
        chi2,
        chi2Yates,
        pValue: pVal,
        significant,
        oddsRatio,
        oddsRatioCi95: [orCiLow, orCiHigh],
        interpretation,
      };
    };

    const mcpA = this.docsA.filter((d) => this.isMultiCountryDoc(d)).length;
    const scpA = this.docsA.length - mcpA;
    const mcpB = this.docsB.filter((d) => this.isMultiCountryDoc(d)).length;
    const scpB = this.docsB.length - mcpB;

    const chiCollab = analyzeContingency2x2(
      "International Collaboration (MCP vs SCP)",
      this.nameA, this.nameB, "Multi-Country (MCP)", "Single-Country (SCP)",
      mcpA, scpA, mcpB, scpB
    );

    const combinedSorted = [...citesA, ...citesB].sort((a, b) => b - a);
    const eliteCutoffIdx = Math.max(0, Math.ceil(combinedSorted.length * 0.1) - 1);
    const eliteCutoff = combinedSorted.length > 0 ? (combinedSorted[eliteCutoffIdx] ?? 0) : 0;

    const eliteA = citesA.filter((c) => c >= eliteCutoff).length;
    const standardA = nA - eliteA;
    const eliteB = citesB.filter((c) => c >= eliteCutoff).length;
    const standardB = nB - eliteB;

    const chiElite = analyzeContingency2x2(
      "High-Citation Representation (Top 10% Combined Valid Citations)",
      this.nameA, this.nameB, `Top 10% (?${eliteCutoff} cites)`, `Below cutoff (<${eliteCutoff} cites)`,
      eliteA, standardA, eliteB, standardB
    );

    const mwSig = !isDep && nA > 0 && nB > 0 && pValU < 0.05;
    const mwInterp = isDep
      ? "Not estimable (overlapping/dependent groups violate Mann?Whitney independence)."
      : mwSig
        ? `Statistically significant difference in citation distributions (nA=${nA}, nB=${nB}, z = ${zScore}, p = ${pValU}, Cliff's ? = ${cliffsDelta} [${effectSize}]).`
        : `No statistically significant difference in citation distributions (nA=${nA}, nB=${nB}, z = ${zScore}, p = ${pValU}, Cliff's ? = ${cliffsDelta}).`;

    const ksInterp = isDep
      ? "Not estimable (overlapping/dependent groups violate K-S independence)."
      : ksSignificant
        ? `K-S test (approximate for discrete/tied citation counts) indicates distinct cumulative distributions (D = ${dStat}, p = ${ksPVal}, max divergence at ${maxDVal} cites).`
        : `K-S test (approximate for discrete/tied citation counts) shows no significant divergence (D = ${dStat}, p = ${ksPVal}).`;

    const welchSig = !isDep && nA > 1 && nB > 1 && pValT < 0.05;
    const welchInterp = isDep
      ? "Not estimable (overlapping/dependent groups violate Welch t-test independence)."
      : welchSig
        ? `Welch's t-test confirms difference in mean citations (t(${dfWelch}) = ${tStat}, p = ${pValT}, 95% CI: [${ciLow}, ${ciHigh}], Cohen's d = ${cohensD} [${tEffectSize}]).`
        : `Welch's t-test shows no statistically significant difference in mean citations (t(${dfWelch}) = ${tStat}, p = ${pValT}, 95% CI: [${ciLow}, ${ciHigh}]).`;

    return {
      mannWhitneyU: {
        uStatistic: Math.round(uStat),
        uA: Math.round(uA),
        uB: Math.round(uB),
        zScore,
        pValue: pValU,
        significant: mwSig,
        cliffsDelta,
        rankBiserial,
        effectSize,
        interpretation: mwInterp,
        interpretationFa: mwInterp,
      },
      kolmogorovSmirnov: {
        dStatistic: dStat,
        criticalValue: ksCrit,
        pValue: ksPVal,
        significant: ksSignificant,
        maxDLocation: maxDVal,
        interpretation: ksInterp,
        interpretationFa: ksInterp,
      },
      welchTTest: {
        tStatistic: tStat,
        degreesOfFreedom: dfWelch,
        pValue: pValT,
        significant: welchSig,
        meanDiff,
        meanDiffCi95: [ciLow, ciHigh],
        cohensD,
        effectSize: tEffectSize,
        interpretation: welchInterp,
        interpretationFa: welchInterp,
      },
      permutationTest: {
        observedDiff: meanDiff,
        resamples: permReps,
        pValue: permPVal,
        significant: permSignificant,
        bootstrapCi95: [bootCiLow, bootCiHigh],
        interpretation: permNoteEn,
        interpretationFa: permNoteFa,
      },
      chiSquareCollaboration: chiCollab,
      chiSquareElitePapers: chiElite,
      distributionA: distA,
      distributionB: distB,
      ecdfPoints,
    };
  }

  // 3. Thematic Overlap & Distinctive Signature Keywords (Biblium Log-Odds Specificity)
  private computeThematicComparison(): ThematicBenchmarking {
    const kwFreqA: Record<string, number> = {};
    const kwFreqB: Record<string, number> = {};

    this.docsA.forEach((d) => {
      const kws: string[] = d.keywords && d.keywords.length > 0
        ? d.keywords
        : (Array.isArray(d.DE) ? d.DE : (typeof d.DE === "string" ? splitKeywords(d.DE) : []));
      kws.forEach((k) => {
        const norm = k.toLowerCase().trim();
        if (norm.length > 2) kwFreqA[norm] = (kwFreqA[norm] || 0) + 1;
      });
    });

    this.docsB.forEach((d) => {
      const kws: string[] = d.keywords && d.keywords.length > 0
        ? d.keywords
        : (Array.isArray(d.DE) ? d.DE : (typeof d.DE === "string" ? splitKeywords(d.DE) : []));
      kws.forEach((k) => {
        const norm = k.toLowerCase().trim();
        if (norm.length > 2) kwFreqB[norm] = (kwFreqB[norm] || 0) + 1;
      });
    });

    const setA = new Set(Object.keys(kwFreqA));
    const setB = new Set(Object.keys(kwFreqB));
    const allKeywords = new Set([...setA, ...setB]);

    // Jaccard similarity: |A ∩ B| / |A ∪ B|
    let intersectionCount = 0;
    for (const k of setA) {
      if (setB.has(k)) intersectionCount++;
    }
    const unionCount = allKeywords.size || 1;
    const jaccard = Number(((intersectionCount / unionCount) * 100).toFixed(1));

    // Salton Cosine similarity
    let dot = 0;
    let normASq = 0;
    let normBSq = 0;
    for (const k of allKeywords) {
      const fA = kwFreqA[k] || 0;
      const fB = kwFreqB[k] || 0;
      dot += fA * fB;
      normASq += fA * fA;
      normBSq += fB * fB;
    }
    const cosine = Number(((dot / (Math.sqrt(normASq) * Math.sqrt(normBSq) || 1)) * 100).toFixed(1));

    // Specificity score (Log-Odds Ratio with Laplace smoothing)
    const totalTokensA = Object.values(kwFreqA).reduce((a, b) => a + b, 0) || 1;
    const totalTokensB = Object.values(kwFreqB).reduce((a, b) => a + b, 0) || 1;

    const grandTotalTokens = totalTokensA + totalTokensB;
    let entityChiSquare = 0;

    const scoredKeywords = Array.from(allKeywords).map((k) => {
      const fA = kwFreqA[k] || 0;
      const fB = kwFreqB[k] || 0;
      const rowSum = fA + fB;
      const expA = (rowSum * totalTokensA) / grandTotalTokens;
      const expB = (rowSum * totalTokensB) / grandTotalTokens;
      const resA = expA > 0 ? (fA - expA) / Math.sqrt(expA) : 0;
      const resB = expB > 0 ? (fB - expB) / Math.sqrt(expB) : 0;
      if (expA > 0) entityChiSquare += Math.pow(fA - expA, 2) / expA;
      if (expB > 0) entityChiSquare += Math.pow(fB - expB, 2) / expB;

      const probA = (fA + 0.5) / (totalTokensA + 1);
      const probB = (fB + 0.5) / (totalTokensB + 1);
      const logOdds = Math.log(probA / probB);
      return {
        keyword: k,
        freqA: fA,
        freqB: fB,
        logOdds,
        resA: Number(resA.toFixed(2)),
        resB: Number(resB.toFixed(2)),
      };
    });

    const cramersV = Number(Math.sqrt(entityChiSquare / Math.max(1, grandTotalTokens)).toFixed(3));

    // Top distinctive keywords for Corpus A
    const distinctiveA = scoredKeywords
      .filter((k) => k.freqA >= 2)
      .sort((a, b) => b.logOdds - a.logOdds)
      .slice(0, 6)
      .map((k) => ({
        keyword: k.keyword,
        freqA: k.freqA,
        freqB: k.freqB,
        specificity: Number(Math.exp(k.logOdds).toFixed(2)),
        pearsonResidual: k.resA,
      }));

    // Top distinctive keywords for Corpus B
    const distinctiveB = scoredKeywords
      .filter((k) => k.freqB >= 2)
      .sort((a, b) => a.logOdds - b.logOdds)
      .slice(0, 6)
      .map((k) => ({
        keyword: k.keyword,
        freqA: k.freqA,
        freqB: k.freqB,
        specificity: Number(Math.exp(-k.logOdds).toFixed(2)),
        pearsonResidual: k.resB,
      }));

    // Shared Bridge Keywords
    const sharedBridge = scoredKeywords
      .filter((k) => k.freqA >= 2 && k.freqB >= 2)
      .sort((a, b) => (b.freqA + b.freqB) - (a.freqA + a.freqB))
      .slice(0, 6)
      .map((k) => ({
        keyword: k.keyword,
        freqA: k.freqA,
        freqB: k.freqB,
        balance: Number((Math.min(k.freqA, k.freqB) / Math.max(k.freqA, k.freqB)).toFixed(2)),
      }));

    return {
      jaccardSimilarity: jaccard,
      cosineSimilarity: cosine,
      sharedKeywordsCount: intersectionCount,
      distinctiveKeywordsA: distinctiveA,
      distinctiveKeywordsB: distinctiveB,
      sharedBridgeKeywords: sharedBridge,
      cramersV,
      entityChiSquare: Number(entityChiSquare.toFixed(2)),
    };
  }

  // 4. Multi-dimensional Radar Scores (Normalized 0 to 100)
  private computeRadarDimensions(pA: CorpusProfile, pB: CorpusProfile): RadarDimension[] {
    function scale(vA: number, vB: number, higherIsBetter: boolean = true): [number, number] {
      const maxVal = Math.max(0.01, vA, vB);
      if (higherIsBetter) {
        return [
          Math.min(100, Math.round((vA / maxVal) * 95)),
          Math.min(100, Math.round((vB / maxVal) * 95)),
        ];
      } else {
        // Lower is better (e.g. uncitedness rate)
        return [
          Math.min(100, Math.round((1 - vA / maxVal) * 95 + 5)),
          Math.min(100, Math.round((1 - vB / maxVal) * 95 + 5)),
        ];
      }
    }

    const [citesA, citesB] = scale(pA.meanCitations, pB.meanCitations);
    const [hA, hB] = scale(pA.hIndex, pB.hIndex);
    const [mcpA, mcpB] = scale(pA.mcpRatio, pB.mcpRatio);
    const [growthA, growthB] = scale(Math.max(0, pA.cagr), Math.max(0, pB.cagr));
    const [collabA, collabB] = scale(pA.meanAuthorsPerPaper, pB.meanAuthorsPerPaper);
    const [citedA, citedB] = scale(pA.uncitedRate, pB.uncitedRate, false);

    return [
      {
        dimension: "Mean Citations per Doc",
        scoreA: citesA,
        scoreB: citesB,
        metricLabelA: `${pA.meanCitations} cites/doc`,
        metricLabelB: `${pB.meanCitations} cites/doc`,
      },
      {
        dimension: "Corpus H-Index",
        scoreA: hA,
        scoreB: hB,
        metricLabelA: `h = ${pA.hIndex}`,
        metricLabelB: `h = ${pB.hIndex}`,
      },
      {
        dimension: "Internationalization (MCP)",
        scoreA: mcpA,
        scoreB: mcpB,
        metricLabelA: `${pA.mcpRatio}% multi-country`,
        metricLabelB: `${pB.mcpRatio}% multi-country`,
      },
      {
        dimension: "Growth Momentum (CAGR)",
        scoreA: growthA,
        scoreB: growthB,
        metricLabelA: `${pA.cagr}% CAGR`,
        metricLabelB: `${pB.cagr}% CAGR`,
      },
      {
        dimension: "Mean Authors per Paper",
        scoreA: collabA,
        scoreB: collabB,
        metricLabelA: `${pA.meanAuthorsPerPaper} authors/paper`,
        metricLabelB: `${pB.meanAuthorsPerPaper} authors/paper`,
      },
      {
        dimension: "Citation Coverage (Low Zeroes)",
        scoreA: citedA,
        scoreB: citedB,
        metricLabelA: `${100 - pA.uncitedRate}% cited`,
        metricLabelB: `${100 - pB.uncitedRate}% cited`,
      },
    ];
  }

  // 5. Yearly Trend Evolution Comparison
  private computeYearlyTrends(): Array<{ year: number; docsA: number; docsB: number; citesA: number; citesB: number }> {
    const yearsSet = new Set<number>();
    const countA: Record<number, number> = {};
    const countB: Record<number, number> = {};
    const citesMapA: Record<number, number> = {};
    const citesMapB: Record<number, number> = {};

    this.docsA.forEach((d) => {
      const y = parseValidYear(d.year);
      if (y === null) return;
      yearsSet.add(y);
      countA[y] = (countA[y] || 0) + 1;
      const c = parseValidCitations(d.citations);
      if (c !== null) citesMapA[y] = (citesMapA[y] || 0) + c;
    });

    this.docsB.forEach((d) => {
      const y = parseValidYear(d.year);
      if (y === null) return;
      yearsSet.add(y);
      countB[y] = (countB[y] || 0) + 1;
      const c = parseValidCitations(d.citations);
      if (c !== null) citesMapB[y] = (citesMapB[y] || 0) + c;
    });

    const sortedYears = Array.from(yearsSet).sort((a, b) => a - b);
    return sortedYears.map((year) => ({
      year,
      docsA: countA[year] || 0,
      docsB: countB[year] || 0,
      citesA: countA[year] ? Math.round((citesMapA[year] || 0) / countA[year]) : 0,
      citesB: countB[year] ? Math.round((citesMapB[year] || 0) / countB[year]) : 0,
    }));
  }

  // 6. Generate Narrative Synthesis
  private generateExecutiveSummary(
    pA: CorpusProfile,
    pB: CorpusProfile,
    stats: StatisticalComparison
  ): string {
    const overlap = this.computeGroupOverlap();
    const higher = pA.meanCitations === pB.meanCitations
      ? "Both corpora have equal mean citations per document"
      : pA.meanCitations > pB.meanCitations
        ? `**${pA.name}** has higher observed mean citations per document (${pA.meanCitations} vs ${pB.meanCitations})`
        : `**${pB.name}** has higher observed mean citations per document (${pB.meanCitations} vs ${pA.meanCitations})`;

    const overlapNote = overlap.isOverlapping
      ? ` Note: ${overlap.sharedDocsCount} overlapping records were detected (Jaccard = ${overlap.jaccardOverlapPct}%); independent-sample significance tests are therefore Not estimable.`
      : "";

    return `Descriptive comparison of **${pA.name}** (N=${pA.totalDocs}) versus **${pB.name}** (N=${pB.totalDocs}): ${higher}.${overlapNote} Distribution test (Mann?Whitney U): ${stats.mannWhitneyU.interpretation} International collaboration (MCP ratio): ${pA.mcpRatio}% vs ${pB.mcpRatio}% (${stats.chiSquareCollaboration.interpretation}). Bradford 3-zone multiplier: k=${pA.bradfordK} vs k=${pB.bradfordK}.`;
  }
}
