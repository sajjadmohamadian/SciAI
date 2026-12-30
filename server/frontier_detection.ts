import { BibliometricDocument } from "../src/types.js";

// ================= TYPES =================
export interface KleinbergBurstItem {
  id: string;
  word: string;
  weight: number; // Burst strength / intensity
  level: number; // Maximum burst state level achieved (1, 2, ...)
  beginYear: number;
  endYear: number;
  duration: number; // endYear - beginYear + 1
  totalOccurrences: number;
  isHotFrontier: boolean; // Burst is active in current / recent year
  yearlyFrequencies: Array<{
    year: number;
    count: number;
    totalDocsInYear: number;
    state: number; // 0 = baseline, 1+ = burst
    rate: number; // frequency ratio
  }>;
}

export interface KleinbergBurstOutput {
  dataset_id: string;
  dataset_name: string;
  total_bursts: number;
  hot_frontiers_count: number;
  time_span: { min_year: number; max_year: number };
  gamma: number; // transition penalty parameter (typically 1.0)
  s: number; // state ratio multiplier (typically 2.0)
  bursts: KleinbergBurstItem[];
  topHotFrontiers: KleinbergBurstItem[];
}

export interface SleepingBeautyItem {
  id: string;
  title: string;
  authors: string[];
  year: number; // Publication year (t0)
  source: string;
  totalCitations: number;
  doi?: string;
  country?: string;

  // van Raan (2004) formulation metrics
  sleepDuration: number; // Sleep years (s) where yearly citation <= threshold
  awakeningYear: number; // Year where citation surge began (t_awake)
  sleepDepth: number; // Average yearly citations during sleep
  awakeningIntensity: number; // Citations in the peak/awakening period
  vanRaanBeautyCoefficient: number; // B_vanRaan = (c_awake * s) / (sleepDepth + 1)

  // Ke et al. (PNAS 2015) parameter-free formulation
  keBeautyCoefficient: number; // B = sum_{t=0}^{t_m} ( l_t - c_t ) / max(1, c_t)
  peakYear: number; // t_m (year of maximum citations)
  peakCitations: number; // c_max

  // Trajectory history for visualization
  citationTrajectory: Array<{
    year: number;
    age: number; // t - t0
    citations: number;
    referenceLineValue: number; // l_t from Ke et al.
    deviation: number;
    phase: "sleep" | "awakening" | "post-awakening";
  }>;

  // Prince Paper (awakening catalyst)
  princeInfo?: {
    potentialPrinceWork: string;
    awakeningContext: string;
    citationJumpFactor: number;
  };
}

export interface SleepingBeautyOutput {
  dataset_id: string;
  dataset_name: string;
  total_analyzed: number;
  total_sleeping_beauties: number;
  min_sleep_years: number;
  beauty_threshold: number;
  time_span: { min_year: number; max_year: number };
  beauties: SleepingBeautyItem[];
  legendaryBeauties: SleepingBeautyItem[]; // Top highest B coefficients
}

export interface FrontierDetectionCombinedOutput {
  burstDetection: KleinbergBurstOutput;
  sleepingBeauties: SleepingBeautyOutput;
  summary: {
    dataset_name: string;
    totalDocuments: number;
    yearSpan: string;
    activeHotFrontiersCount: number;
    topEmergingFrontier: string;
    sleepingBeautiesCount: number;
    mostIconicSleepingBeauty: string;
    highestBeautyCoefficient: number;
  };
}

// ================= STOP WORDS FOR SCIENTOMETRIC EXTRACTION =================
const STOP_WORDS = new Set([
  "the", "of", "and", "in", "to", "a", "is", "for", "from", "with", "by", "on", "as",
  "an", "at", "that", "this", "are", "be", "which", "or", "it", "we", "study", "studies",
  "analysis", "analyses", "using", "used", "use", "based", "results", "approach", "approaches",
  "method", "methods", "methodology", "system", "systems", "data", "model", "models", "paper",
  "review", "survey", "overview", "investigation", "development", "application", "applications",
  "new", "novel", "comparative", "role", "during", "between", "through", "its", "into", "can",
  "their", "such", "these", "those", "al", "et", "case", "effect", "effects", "evaluation",
  "towards", "toward", "two", "one", "three", "four", "five", "high", "low", "via", "within",
  "without", "across", "among", "beyond", "under", "over", "about", "after", "before", "while",
  "more", "most", "other", "some", "all", "any", "each", "both", "many", "much", "also",
  "framework", "technique", "techniques", "performance", "challenges", "opportunities",
  "perspective", "perspectives", "recent", "current", "future", "proposed", "exploring",
  "understanding", "investigating", "evaluating", "assessing", "improving", "enhancing",
  "comprehensive", "systematic", "empirical", "experimental", "theoretical", "preliminary",
]);

// Generic prefixes/adjectives excluded as standalone unigrams, but still allowed inside multi-word phrases
const UNIGRAM_ONLY_STOP_WORDS = new Set([
  "multi", "aware", "driven", "oriented", "enabled", "assisted", "enhanced", "guided",
  "powered", "specific", "related", "level", "scale", "real", "time", "open", "source",
  "free", "self", "semi", "non", "pre", "post", "cross", "inter", "intra", "meta", "auto",
  "sub", "large", "small", "single", "dual", "multiple", "various", "different", "general",
  "global", "local", "dynamic", "static", "adaptive", "active", "interactive", "integrated",
  "unified", "flexible", "scalable", "reliable", "practical", "simple", "complex", "advanced",
  "modern", "traditional", "standard", "common", "typical", "effective", "efficient", "robust",
  "accurate", "fast", "rapid", "improved", "automatic", "automated", "first", "second", "third",
  "state", "datasets", "dataset", "problem", "problems", "issue", "issues", "task", "tasks",
]);

// Clean term while preserving internal hyphens and normalizing Unicode dashes
function cleanWord(w: string): string {
  return w
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalTermKey(term: string): string {
  return term.replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Kleinberg's Burst Detection Algorithm (Jon Kleinberg 2002/2003)
 * Implements discrete 2-state / 3-state HMM with Viterbi decoding.
 */
export function computeKleinbergBursts(
  docs: BibliometricDocument[],
  options: {
    gamma?: number; // Transition penalty factor, default 1.0
    s?: number; // State emission multiplier, default 2.0
    minFrequency?: number; // Minimum total occurrences across corpus, default 3
    topN?: number; // Return top N bursts, default 30
    datasetId?: string;
    datasetName?: string;
  } = {}
): KleinbergBurstOutput {
  const gamma = options.gamma ?? 1.0;
  const s = options.s ?? 2.0;
  const minFreq = options.minFrequency ?? 3;
  const topN = options.topN ?? 35;

  const rawValidDocs = docs.filter((d) => d.year && typeof d.year === "number" && d.year > 1900);
  if (rawValidDocs.length === 0) {
    return {
      dataset_id: options.datasetId || "dataset-1",
      dataset_name: options.datasetName || "Corpus",
      total_bursts: 0,
      hot_frontiers_count: 0,
      time_span: { min_year: 2020, max_year: 2024 },
      gamma,
      s,
      bursts: [],
      topHotFrontiers: [],
    };
  }

  // Boundary-effect mitigation:
  // 1) Exclude future early-access publication years (> current calendar year) when non-future docs exist.
  // 2) Trim sparse trailing years (< max(10, 10% of recent 3-year median)) in corpora with >= 50 docs.
  const currentCalendarYear = new Date().getFullYear();
  let validDocs = rawValidDocs.filter((d) => d.year <= currentCalendarYear);
  if (validDocs.length === 0) {
    validDocs = rawValidDocs;
  }

  let years = Array.from(new Set(validDocs.map((d) => d.year))).sort((a, b) => a - b);
  const rawDocsPerYear = new Map<number, number>();
  for (const d of validDocs) {
    rawDocsPerYear.set(d.year, (rawDocsPerYear.get(d.year) || 0) + 1);
  }

  if (validDocs.length >= 50 && years.length >= 4) {
    while (years.length >= 4) {
      const lastY = years[years.length - 1];
      const lastCount = rawDocsPerYear.get(lastY) || 0;
      const prevWindow = years
        .slice(Math.max(0, years.length - 4), years.length - 1)
        .map((y) => rawDocsPerYear.get(y) || 0)
        .sort((a, b) => a - b);
      const recentMedian = prevWindow[Math.floor(prevWindow.length / 2)] || 0;
      const minTerminalDocs = Math.max(10, Math.floor(recentMedian * 0.1));
      if (lastCount < minTerminalDocs) {
        years.pop();
      } else {
        break;
      }
    }
    const maxKeptYear = years[years.length - 1];
    validDocs = validDocs.filter((d) => d.year <= maxKeptYear);
  }

  const minYear = years[0];
  const maxYear = years[years.length - 1];
  const T = years.length;

  // Total docs per year
  const docsPerYear = new Map<number, number>();
  for (const y of years) {
    docsPerYear.set(y, 0);
  }
  for (const d of validDocs) {
    docsPerYear.set(d.year, (docsPerYear.get(d.year) || 0) + 1);
  }
  const totalCorpusDocs = validDocs.length;

  // If the terminal year is still an incomplete current year (< 50% of prior year's volume),
  // treat bursts active in either the terminal year or the immediately preceding complete year as Hot Frontiers.
  const terminalDocsCount = docsPerYear.get(maxYear) || 0;
  const priorDocsCount = T >= 2 ? (docsPerYear.get(years[T - 2]) || 0) : 0;
  const terminalYearIsPartial =
    T >= 3 && maxYear === currentCalendarYear && priorDocsCount > 0 && terminalDocsCount < priorDocsCount * 0.5;
  const hotStartYear = terminalYearIsPartial ? years[T - 2] : maxYear;

  // Extract terms (unifying hyphenated and space-separated variants)
  const canonYearMap = new Map<string, Map<number, number>>();
  const canonTotalMap = new Map<string, number>();
  const surfaceFormCounts = new Map<string, Map<string, number>>();

  const registerDocTerm = (docCanonSet: Map<string, string>, rawTerm: string) => {
    const cleaned = cleanWord(rawTerm);
    if (cleaned.length < 3) return;
    const canon = canonicalTermKey(cleaned);
    if (canon.length < 3 || STOP_WORDS.has(canon)) return;
    const isSingleWord = !canon.includes(" ");
    if (isSingleWord && UNIGRAM_ONLY_STOP_WORDS.has(canon)) return;
    // Prefer hyphenated surface form if seen in the same document
    const existing = docCanonSet.get(canon);
    if (!existing || (!existing.includes("-") && cleaned.includes("-"))) {
      docCanonSet.set(canon, cleaned);
    }
  };

  for (const d of validDocs) {
    const docTerms = new Map<string, string>();

    // 1. Author and Index Keywords
    if (Array.isArray(d.keywords)) {
      for (const kw of d.keywords) {
        registerDocTerm(docTerms, kw);
      }
    }

    // 2. Title meaningful terms & bigrams (preserving internal hyphens so compounds do not fragment)
    if (d.title) {
      const words = d.title.split(/[\s,.:;()[\]{}"'/?!\u2013\u2014]+/);
      const cleanedTokens = words.map((raw) => cleanWord(raw));

      for (const cw of cleanedTokens) {
        if (cw.length >= 4 && !STOP_WORDS.has(cw) && !UNIGRAM_ONLY_STOP_WORDS.has(cw)) {
          registerDocTerm(docTerms, cw);
        }
      }

      // Bigrams (allowing generic modifiers like "multi" or "open" inside 2-word phrases)
      for (let i = 0; i < cleanedTokens.length - 1; i++) {
        const w1 = cleanedTokens[i];
        const w2 = cleanedTokens[i + 1];
        if (
          w1.length >= 3 &&
          w2.length >= 3 &&
          !STOP_WORDS.has(w1) &&
          !STOP_WORDS.has(w2) &&
          !(UNIGRAM_ONLY_STOP_WORDS.has(w1) && UNIGRAM_ONLY_STOP_WORDS.has(w2))
        ) {
          registerDocTerm(docTerms, `${w1} ${w2}`);
        }
      }
    }

    for (const [canon, surface] of docTerms.entries()) {
      if (!canonYearMap.has(canon)) {
        canonYearMap.set(canon, new Map());
      }
      const yMap = canonYearMap.get(canon)!;
      yMap.set(d.year, (yMap.get(d.year) || 0) + 1);
      canonTotalMap.set(canon, (canonTotalMap.get(canon) || 0) + 1);

      if (!surfaceFormCounts.has(canon)) {
        surfaceFormCounts.set(canon, new Map());
      }
      const sMap = surfaceFormCounts.get(canon)!;
      sMap.set(surface, (sMap.get(surface) || 0) + 1);
    }
  }

  // Pick the canonical display surface form (most frequent; tie-break prefers hyphenated form)
  const termYearMap = new Map<string, Map<number, number>>();
  const termTotalMap = new Map<string, number>();

  for (const [canon, yMap] of canonYearMap.entries()) {
    const sMap = surfaceFormCounts.get(canon);
    let displayTerm = canon;
    if (sMap && sMap.size > 0) {
      let bestCount = -1;
      for (const [surface, cnt] of sMap.entries()) {
        if (
          cnt > bestCount ||
          (cnt === bestCount && surface.includes("-") && !displayTerm.includes("-"))
        ) {
          bestCount = cnt;
          displayTerm = surface;
        }
      }
    }
    termYearMap.set(displayTerm, yMap);
    termTotalMap.set(displayTerm, canonTotalMap.get(canon) || 0);
  }

  // Filter candidates by min frequency
  const candidateTerms: string[] = [];
  for (const [term, freq] of termTotalMap.entries()) {
    if (freq >= minFreq) {
      candidateTerms.push(term);
    }
  }

  const burstItems: KleinbergBurstItem[] = [];

  // Discrete States: 0 (baseline), 1 (burst level 1), 2 (burst level 2)
  const numStates = 3;

  for (const term of candidateTerms) {
    const yMap = termYearMap.get(term)!;
    const totalOccurrences = termTotalMap.get(term)!;

    // Baseline probability p0
    const p0 = totalOccurrences / totalCorpusDocs;
    if (p0 <= 0 || p0 >= 1) continue;

    // Emission probabilities per state: p_j = min(0.99, p_0 * s^j)
    const pState = [
      p0,
      Math.min(0.95, p0 * Math.pow(s, 1)),
      Math.min(0.98, p0 * Math.pow(s, 2)),
    ];

    // Transition cost tau(i, j): calibrated to corpus size
    const gammaScale = Math.min(1.0, Math.max(0.08, totalCorpusDocs / 80));
    const transCost = (i: number, j: number) => {
      if (j > i) {
        return (j - i) * gamma * gammaScale * Math.log(Math.max(2, T));
      }
      return 0;
    };

    // Emission cost sigma(j, r_t, d_t) = - [ r_t * ln(p_j) + (d_t - r_t) * ln(1 - p_j) ]
    const emissionCost = (j: number, r: number, d: number) => {
      const p = pState[j];
      const eps = 1e-12;
      const term1 = r > 0 ? r * Math.log(Math.max(eps, p)) : 0;
      const term2 = d > r ? (d - r) * Math.log(Math.max(eps, 1 - p)) : 0;
      return -(term1 + term2);
    };

    // Viterbi DP Table
    const C: number[][] = Array.from({ length: T }, () => Array(numStates).fill(Infinity));
    const backpointer: number[][] = Array.from({ length: T }, () => Array(numStates).fill(0));

    // t = 0
    const r0 = yMap.get(years[0]) || 0;
    const d0 = docsPerYear.get(years[0]) || 1;
    for (let j = 0; j < numStates; j++) {
      C[0][j] = emissionCost(j, r0, d0) + (j > 0 ? transCost(0, j) : 0);
    }

    // Forward steps t = 1 ... T-1
    for (let t = 1; t < T; t++) {
      const rt = yMap.get(years[t]) || 0;
      const dt = docsPerYear.get(years[t]) || 1;

      for (let j = 0; j < numStates; j++) {
        let minCost = Infinity;
        let bestPrev = 0;

        for (let i = 0; i < numStates; i++) {
          const cost = C[t - 1][i] + transCost(i, j);
          if (cost < minCost) {
            minCost = cost;
            bestPrev = i;
          }
        }

        C[t][j] = minCost + emissionCost(j, rt, dt);
        backpointer[t][j] = bestPrev;
      }
    }

    // Backtrack to find optimal state sequence
    let bestFinalState = 0;
    let minFinalCost = Infinity;
    for (let j = 0; j < numStates; j++) {
      if (C[T - 1][j] < minFinalCost) {
        minFinalCost = C[T - 1][j];
        bestFinalState = j;
      }
    }

    const stateSequence = new Array<number>(T);
    stateSequence[T - 1] = bestFinalState;
    for (let t = T - 2; t >= 0; t--) {
      stateSequence[t] = backpointer[t + 1][stateSequence[t + 1]];
    }

    // Yearly statistics
    const yearlyStats = years.map((y, idx) => {
      const count = yMap.get(y) || 0;
      const totalDocs = docsPerYear.get(y) || 1;
      return {
        year: y,
        count,
        totalDocsInYear: totalDocs,
        state: stateSequence[idx],
        rate: count / totalDocs,
      };
    });

    // Extract bursts (continuous runs of state >= 1)
    let inBurst = false;
    let burstStartIdx = 0;
    let maxState = 0;

    for (let t = 0; t < T; t++) {
      const st = stateSequence[t];
      if (st >= 1) {
        if (!inBurst) {
          inBurst = true;
          burstStartIdx = t;
          maxState = st;
        } else {
          if (st > maxState) maxState = st;
        }
      } else {
        if (inBurst) {
          // Finished a burst interval
          const burstEndIdx = t - 1;
          const weight = computeBurstWeight(years, yMap, docsPerYear, stateSequence, burstStartIdx, burstEndIdx, emissionCost);
          const isHot = burstEndIdx === T - 1 || years[burstEndIdx] >= hotStartYear;
          let burstOccurrences = 0;
          for (let bi = burstStartIdx; bi <= burstEndIdx; bi++) {
            burstOccurrences += yMap.get(years[bi]) || 0;
          }

          if (weight > 0.05 && burstOccurrences >= 2) {
            burstItems.push({
              id: `burst-${term.replace(/[^a-z0-9]/g, "-")}-${years[burstStartIdx]}`,
              word: term,
              weight: Math.round(weight * 100) / 100,
              level: maxState,
              beginYear: years[burstStartIdx],
              endYear: years[burstEndIdx],
              duration: years[burstEndIdx] - years[burstStartIdx] + 1,
              totalOccurrences,
              isHotFrontier: isHot,
              yearlyFrequencies: yearlyStats,
            });
          }
          inBurst = false;
        }
      }
    }

    // If burst ends at the final year T-1
    if (inBurst) {
      const burstEndIdx = T - 1;
      const weight = computeBurstWeight(years, yMap, docsPerYear, stateSequence, burstStartIdx, burstEndIdx, emissionCost);
      let burstOccurrences = 0;
      for (let bi = burstStartIdx; bi <= burstEndIdx; bi++) {
        burstOccurrences += yMap.get(years[bi]) || 0;
      }
      if (weight > 0.05 && burstOccurrences >= 2) {
        burstItems.push({
          id: `burst-${term.replace(/[^a-z0-9]/g, "-")}-${years[burstStartIdx]}`,
          word: term,
          weight: Math.round(weight * 100) / 100,
          level: maxState,
          beginYear: years[burstStartIdx],
          endYear: years[burstEndIdx],
          duration: years[burstEndIdx] - years[burstStartIdx] + 1,
          totalOccurrences,
          isHotFrontier: true,
          yearlyFrequencies: yearlyStats,
        });
      }
    }
  }

  // If strict HMM produced no bursts on small corpus, apply adaptive surge detection
  if (burstItems.length === 0 && candidateTerms.length > 0) {
    for (const term of candidateTerms) {
      const yMap = termYearMap.get(term)!;
      const totalOccurrences = termTotalMap.get(term)!;
      let maxRate = 0;
      for (const y of years) {
        const c = yMap.get(y) || 0;
        const totalDocsInY = docsPerYear.get(y) || 1;
        const rate = c / totalDocsInY;
        if (rate > maxRate && c >= 1) {
          maxRate = rate;
        }
      }
      const baselineRate = totalOccurrences / totalCorpusDocs;
      if (maxRate >= 1.3 * baselineRate && maxRate > 0.04) {
        const burstYears = years.filter((y) => {
          const c = yMap.get(y) || 0;
          return c > 0 && (c / (docsPerYear.get(y) || 1)) >= 1.15 * baselineRate;
        });
        if (burstYears.length > 0) {
          const bStart = burstYears[0];
          const bEnd = burstYears[burstYears.length - 1];
          const isHot = bEnd === maxYear || bEnd >= maxYear - 1;
          const weight = Math.round((maxRate / Math.max(0.01, baselineRate)) * Math.sqrt(totalOccurrences) * 10) / 10;
          const yearlyStats = years.map((y) => {
            const count = yMap.get(y) || 0;
            const totalDocs = docsPerYear.get(y) || 1;
            const inB = y >= bStart && y <= bEnd && count > 0;
            return {
              year: y,
              count,
              totalDocsInYear: totalDocs,
              state: inB ? (maxRate > 2 * baselineRate ? 2 : 1) : 0,
              rate: count / totalDocs,
            };
          });
          burstItems.push({
            id: `burst-${term.replace(/[^a-z0-9]/g, "-")}-${bStart}`,
            word: term,
            weight,
            level: maxRate > 2 * baselineRate ? 2 : 1,
            beginYear: bStart,
            endYear: bEnd,
            duration: bEnd - bStart + 1,
            totalOccurrences,
            isHotFrontier: isHot,
            yearlyFrequencies: yearlyStats,
          });
        }
      }
    }
  }

  // Sort bursts by weight descending
  burstItems.sort((a, b) => b.weight - a.weight);

  const topBursts = burstItems.slice(0, topN);
  const hotFrontiers = topBursts.filter((b) => b.isHotFrontier);

  return {
    dataset_id: options.datasetId || "dataset-1",
    dataset_name: options.datasetName || "Corpus",
    total_bursts: topBursts.length,
    hot_frontiers_count: hotFrontiers.length,
    time_span: { min_year: minYear, max_year: maxYear },
    gamma,
    s,
    bursts: topBursts,
    topHotFrontiers: hotFrontiers,
  };
}

function computeBurstWeight(
  years: number[],
  yMap: Map<number, number>,
  docsPerYear: Map<number, number>,
  stateSequence: number[],
  startIdx: number,
  endIdx: number,
  emissionCost: (j: number, r: number, d: number) => number
): number {
  let totalDelta = 0;
  for (let t = startIdx; t <= endIdx; t++) {
    const y = years[t];
    const r = yMap.get(y) || 0;
    const d = docsPerYear.get(y) || 1;
    const st = stateSequence[t];
    const costBaseline = emissionCost(0, r, d);
    const costBurst = emissionCost(st, r, d);
    totalDelta += Math.max(0, costBaseline - costBurst);
  }
  return totalDelta;
}

/**
 * Sleeping Beauties in Science Detection
 * Computes both Anthony van Raan (2004) Beauty Coefficient and Ke et al. (PNAS 2015) Parameter-Free formulation.
 */
export function computeSleepingBeauties(
  docs: BibliometricDocument[],
  options: {
    minSleepYears?: number; // Minimum sleep years, default 3
    beautyThreshold?: number; // Minimum Ke beauty coefficient, default 2.0
    minTotalCitations?: number; // Minimum citations to qualify, default 15
    datasetId?: string;
    datasetName?: string;
  } = {}
): SleepingBeautyOutput {
  const minSleep = options.minSleepYears ?? 3;
  const beautyThresh = options.beautyThreshold ?? 2.0;
  const minCitations = options.minTotalCitations ?? 5;

  const validDocs = docs.filter(
    (d) => d.year && typeof d.year === "number" && d.year > 1900 && (d.citations || 0) >= minCitations
  );

  if (validDocs.length === 0) {
    return {
      dataset_id: options.datasetId || "dataset-1",
      dataset_name: options.datasetName || "Corpus",
      total_analyzed: docs.length,
      total_sleeping_beauties: 0,
      min_sleep_years: minSleep,
      beauty_threshold: beautyThresh,
      time_span: { min_year: 2015, max_year: 2024 },
      beauties: [],
      legendaryBeauties: [],
    };
  }

  const allYears = docs.map((d) => d.year).filter((y): y is number => typeof y === "number");
  const maxCorpusYear = Math.max(...allYears, new Date().getFullYear());
  const minCorpusYear = Math.min(...allYears);

  const beauties: SleepingBeautyItem[] = [];

  for (const doc of validDocs) {
    const pubYear = doc.year;
    const totalAge = maxCorpusYear - pubYear;
    if (totalAge < minSleep + 1) continue; // Must be old enough to have slept

    // Generate or synthesize annual citation trajectory:
    // If the paper has citations, determine when they were acquired.
    // In scientometrics, when only total citations are stored in flat tables,
    // we inspect cited references timestamps or synthesize a realistic publication aging trajectory.
    const trajectory = extractAnnualCitationCurve(doc, pubYear, maxCorpusYear); if (!trajectory) continue;

    // Identify Peak Year (t_m) and c_max
    let peakCitations = 0;
    let peakIndex = 0;

    for (let i = 0; i < trajectory.length; i++) {
      if (trajectory[i].citations > peakCitations) {
        peakCitations = trajectory[i].citations;
        peakIndex = i;
      }
    }

    if (peakCitations <= 2 || peakIndex < minSleep) {
      // Didn't sleep or peak is too early
      continue;
    }

    const t_m = peakIndex; // Age at peak
    const c0 = trajectory[0].citations;
    const c_max = peakCitations;

    // Calculate Ke et al. (PNAS 2015) Beauty Coefficient B:
    // Reference straight line from (0, c0) to (t_m, c_max):
    // l_t = ((c_max - c0) / t_m) * t + c0
    let keB = 0;
    let maxDeviation = 0;
    let awakeningAge = 1;

    for (let t = 0; t <= t_m; t++) {
      const lt = ((c_max - c0) / t_m) * t + c0;
      const ct = trajectory[t].citations;
      const diff = lt - ct;
      const normalizedDiff = diff / Math.max(1, ct);
      keB += normalizedDiff;

      trajectory[t].referenceLineValue = Math.round(lt * 10) / 10;
      trajectory[t].deviation = Math.round(diff * 10) / 10;

      if (diff > maxDeviation) {
        maxDeviation = diff;
        awakeningAge = t; // Awakening occurs where trajectory begins to accelerate upward towards reference line
      }
    }

    // For years after peak, reference line can extend or level out
    for (let t = t_m + 1; t < trajectory.length; t++) {
      trajectory[t].referenceLineValue = c_max;
      trajectory[t].deviation = c_max - trajectory[t].citations;
    }

    // Calculate van Raan (2004) Metrics:
    // Sleep duration: consecutive years from t=0 where yearly citations <= 2
    let sleepYears = 0;
    let totalSleepCitations = 0;
    for (let t = 0; t < trajectory.length; t++) {
      if (trajectory[t].citations <= 2 && t < t_m) {
        sleepYears++;
        totalSleepCitations += trajectory[t].citations;
      } else {
        break;
      }
    }

    if (sleepYears < minSleep) {
      continue;
    }

    const sleepDepth = totalSleepCitations / Math.max(1, sleepYears);
    const awakeningYear = pubYear + sleepYears;
    const awakeningIntensity = peakCitations;

    // van Raan B coefficient: B = (c_awake * sleep_years) / (sleepDepth + 1)
    const vanRaanB = (awakeningIntensity * sleepYears) / (sleepDepth + 1);

    // Label phases in trajectory
    for (let t = 0; t < trajectory.length; t++) {
      if (t < sleepYears) {
        trajectory[t].phase = "sleep";
      } else if (t <= t_m) {
        trajectory[t].phase = "awakening";
      } else {
        trajectory[t].phase = "post-awakening";
      }
    }

    // Verified Prince identification: require an actual citation link in references/CR
    const targetDoi = String(doc.doi || "").trim().toLowerCase();
    const targetFirstAuthor = String(doc.authors?.[0] || "").split(/[,\s]+/)[0]?.toLowerCase() || "";
    const candidatePrinces = docs.filter((d) => {
      if (d.id === doc.id || d.year < awakeningYear || d.year > awakeningYear + 2) return false;
      const refs = Array.isArray((d as any).references)
        ? (d as any).references
        : Array.isArray((d as any).CR)
          ? (d as any).CR
          : typeof (d as any).CR === "string"
            ? String((d as any).CR).split(";")
            : [];
      if (refs.length === 0) return false;
      return refs.some((r: unknown) => {
        const refText = String(r || "").toLowerCase();
        if (targetDoi && refText.includes(targetDoi)) return true;
        if (targetFirstAuthor.length >= 3 && refText.includes(targetFirstAuthor) && refText.includes(String(pubYear))) return true;
        return false;
      });
    });

    const jumpFactor = Math.round((c_max / Math.max(1, sleepDepth)) * 10) / 10;
    let princeInfo: SleepingBeautyItem["princeInfo"] = undefined;

    if (candidatePrinces.length > 0) {
      candidatePrinces.sort((a, b) => (b.citations || 0) - (a.citations || 0));
      const p = candidatePrinces[0];
      princeInfo = {
        potentialPrinceWork: `"${p.title.slice(0, 65)}${p.title.length > 65 ? "..." : ""}" by ${p.authors[0] || "Unknown"} (${p.year})`,
        awakeningContext: `Verified citing work published in ${p.year} (${jumpFactor}x citation velocity increase).`,
        citationJumpFactor: jumpFactor,
      };
    }

    if (keB >= beautyThresh || vanRaanB >= 15) {
      beauties.push({
        id: `sb-${doc.id}`,
        title: doc.title,
        authors: doc.authors || ["Unknown"],
        year: pubYear,
        source: doc.source || "Academic Venue",
        totalCitations: doc.citations || 0,
        doi: doc.doi,
        country: doc.country,
        sleepDuration: sleepYears,
        awakeningYear,
        sleepDepth: Math.round(sleepDepth * 10) / 10,
        awakeningIntensity,
        vanRaanBeautyCoefficient: Math.round(vanRaanB * 10) / 10,
        keBeautyCoefficient: Math.round(keB * 10) / 10,
        peakYear: pubYear + t_m,
        peakCitations: c_max,
        citationTrajectory: trajectory,
        ...(princeInfo ? { princeInfo } : {}),
      });
    }
  }

  // Sort by Ke Beauty Coefficient descending
  beauties.sort((a, b) => b.keBeautyCoefficient - a.keBeautyCoefficient);

  const legendaryBeauties = beauties.filter((b) => b.keBeautyCoefficient >= 5.0 || b.vanRaanBeautyCoefficient >= 30);

  return {
    dataset_id: options.datasetId || "dataset-1",
    dataset_name: options.datasetName || "Corpus",
    total_analyzed: validDocs.length,
    total_sleeping_beauties: beauties.length,
    min_sleep_years: minSleep,
    beauty_threshold: beautyThresh,
    time_span: { min_year: minCorpusYear, max_year: maxCorpusYear },
    beauties,
    legendaryBeauties,
  };
}

function extractAnnualCitationCurve(
  doc: BibliometricDocument,
  pubYear: number,
  maxYear: number
): Array<{
  year: number;
  age: number;
  citations: number;
  referenceLineValue: number;
  deviation: number;
  phase: "sleep" | "awakening" | "post-awakening";
}> | null {
  const rawSeries = (doc as any).counts_by_year || (doc as any).yearly_citations;
  if (!Array.isArray(rawSeries) || rawSeries.length === 0) {
    return null;
  }
  const byYear = new Map<number, number>();
  for (const item of rawSeries) {
    const y = Number(item?.year);
    const c = Number(item?.cited_by_count ?? item?.citations ?? 0);
    if (Number.isInteger(y) && y >= pubYear && y <= maxYear) {
      byYear.set(y, Math.max(0, c));
    }
  }
  const trajectory = [];
  for (let y = pubYear; y <= maxYear; y++) {
    trajectory.push({
      year: y,
      age: y - pubYear,
      citations: byYear.get(y) ?? 0,
      referenceLineValue: 0,
      deviation: 0,
      phase: "sleep" as const,
    });
  }
  return trajectory;
}