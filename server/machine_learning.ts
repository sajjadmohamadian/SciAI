import { BibliometricDocument, ResultRecord } from "../src/types.js";
import {
  executeStatisticalTextClassification,
  type RunClassificationOptions,
} from "./text_classifier.js";
export {
  executeStatisticalTextClassification,
  type RunClassificationOptions,
} from "./text_classifier.js";


// Stopwords list tailored for scientific & academic text
const SCIENTIFIC_STOPWORDS = new Set([
  "the", "and", "of", "in", "for", "with", "on", "a", "an", "by", "to", "at", "from",
  "as", "is", "are", "was", "were", "this", "that", "these", "those", "it", "its",
  "or", "be", "we", "our", "using", "based", "study", "studies", "result", "results",
  "proposed", "propose", "performance", "paper", "papers", "article", "articles",
  "presents", "present", "presented", "show", "shows", "shown", "experimental", "new",
  "via", "through", "which", "into", "over", "between", "within", "among", "across",
  "without", "role", "however", "moreover", "therefore", "furthermore", "finding",
  "findings", "conclusion", "provide", "provides", "provided", "various", "several",
  "many", "much", "including", "include", "includes", "associated", "related", "compared",
  "often", "still", "even", "their", "them", "they", "there", "where", "when", "what",
  "whose", "being", "will", "would", "could", "should", "must", "might", "also", "can",
  "have", "has", "had", "been", "one", "two", "three", "well", "all", "more", "most",
  "such", "both", "due", "high", "low", "first", "second", "used", "use", "different",
  "towards", "during", "under", "while", "out", "then", "up", "than", "other", "some",
  "may", "about", "author", "authors", "demonstrate", "demonstrates", "demonstrated",
  "suggest", "suggests", "suggested", "indicate", "indicates", "indicated", "explore",
  "explores", "explored", "investigate", "investigates", "investigated", "examine",
  "examines", "examined", "evaluate", "evaluates", "evaluated", "assess", "assesses",
  "assessed", "develop", "develops", "developed", "introduce", "introduces", "introduced",
  "report", "reports", "reported", "significant", "potential", "current", "recent",
  "existing", "approach", "approaches", "method", "methods", "analysis", "research"
]);

// Lightweight domain-safe lemmatizer to merge singular/plural variants (e.g. models->model, hallucinations->hallucination)
function normalizeToken(raw: string): string {
  let t = raw.replace(/^[-']+|[-']+$/g, "").replace(/'s$/g, "");
  if (t.length <= 3) return t;
  if (t === "llms") return "llm";
  if (t === "analyses") return "analysis";
  if (t.endsWith("ies") && t.length > 4) return t.slice(0, -3) + "y";
  if (
    t.endsWith("s") &&
    !t.endsWith("ss") &&
    !t.endsWith("us") &&
    !t.endsWith("is") &&
    !t.endsWith("ics") &&
    !t.endsWith("ous") &&
    !t.endsWith("bias")
  ) {
    if (t.endsWith("ches") || t.endsWith("shes") || t.endsWith("xes") || t.endsWith("zes")) {
      return t.slice(0, -2);
    }
    return t.slice(0, -1);
  }
  return t;
}

// Helper to tokenize and clean text
export function tokenizeText(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((t) => normalizeToken(t.trim()))
    .filter((t) => t.length > 2 && !SCIENTIFIC_STOPWORDS.has(t) && !/^\d+$/.test(t));
}

// Compute Term Frequency - Inverse Document Frequency (TF-IDF)
export class TfidfVectorizer {
  vocabulary: Map<string, number> = new Map();
  reverseVocab: string[] = [];
  idf: number[] = [];

  fitTransform(documents: string[][], maxFeatures: number = 300): number[][] {
    const docCount = documents.length;
    if (docCount === 0) return [];

    // 1. Calculate document frequencies (DF)
    const dfMap = new Map<string, number>();
    for (const tokens of documents) {
      const uniqueTokens = new Set(tokens);
      for (const token of uniqueTokens) {
        dfMap.set(token, (dfMap.get(token) || 0) + 1);
      }
    }

    // 2. Select top features by frequency
    const sortedFeatures = Array.from(dfMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxFeatures);

    this.vocabulary.clear();
    this.reverseVocab = [];
    this.idf = [];

    sortedFeatures.forEach(([term, df], idx) => {
      this.vocabulary.set(term, idx);
      this.reverseVocab.push(term);
      // Smooth IDF: ln((1 + N) / (1 + df)) + 1
      this.idf.push(Math.log((1 + docCount) / (1 + df)) + 1);
    });

    const featureCount = this.reverseVocab.length;

    // 3. Compute TF-IDF matrix with L2 normalization
    return documents.map((tokens) => {
      const vec = new Array(featureCount).fill(0);
      const tokenCount = tokens.length || 1;

      // Count term frequencies
      for (const token of tokens) {
        const featIdx = this.vocabulary.get(token);
        if (featIdx !== undefined) {
          vec[featIdx] += 1 / tokenCount;
        }
      }

      // Multiply by IDF
      let normSq = 0;
      for (let i = 0; i < featureCount; i++) {
        vec[i] *= this.idf[i];
        normSq += vec[i] * vec[i];
      }

      // L2 Normalize
      const norm = Math.sqrt(normSq) || 1;
      return vec.map((v) => v / norm);
    });
  }
}

// -------------------------------------------------------------
// Algorithm 1: K-Means Clustering with K-Means++ & PCA 2D
// -------------------------------------------------------------
// Deterministic seeded PRNG (Mulberry32) for reproducible K-Means++, PCA, and LDA runs
function createSeededRandom(seed: number = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class KMeansEngine {
  k: number;
  maxIterations: number;

  constructor(k: number = 4, maxIterations: number = 30) {
    this.k = k;
    this.maxIterations = maxIterations;
  }

  // Euclidean distance between vectors
  private distance(a: number[], b: number[]): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      sum += d * d;
    }
    return Math.sqrt(sum);
  }

  fit(data: number[][]): {
    labels: number[];
    centroids: number[][];
    inertia: number;
  } {
    const n = data.length;
    const dim = data[0]?.length || 0;
    if (n === 0 || dim === 0) {
      return { labels: [], centroids: [], inertia: 0 };
    }

    const k = Math.min(this.k, n);

    // K-Means++ Initialization
    const centroids: number[][] = [];
    const rng = createSeededRandom(42 + k + n);
    const firstIdx = Math.floor(rng() * n);
    centroids.push([...data[firstIdx]]);

    for (let c = 1; c < k; c++) {
      const distances = data.map((point) => {
        return Math.min(...centroids.map((center) => this.distance(point, center)));
      });
      const sumDistSq = distances.reduce((acc, d) => acc + d * d, 0);
      let r = rng() * sumDistSq;
      let nextIdx = 0;
      for (let i = 0; i < n; i++) {
        r -= distances[i] * distances[i];
        if (r <= 0) {
          nextIdx = i;
          break;
        }
      }
      centroids.push([...data[nextIdx]]);
    }

    // Iterative clustering
    let labels = new Array(n).fill(0);
    let changed = true;
    let iter = 0;

    while (changed && iter < this.maxIterations) {
      iter++;
      changed = false;

      // Expectation: Assign points to nearest centroid
      for (let i = 0; i < n; i++) {
        let minDist = Infinity;
        let bestCluster = 0;
        for (let c = 0; c < k; c++) {
          const d = this.distance(data[i], centroids[c]);
          if (d < minDist) {
            minDist = d;
            bestCluster = c;
          }
        }
        if (labels[i] !== bestCluster) {
          labels[i] = bestCluster;
          changed = true;
        }
      }

      // Maximization: Update centroids
      const clusterCounts = new Array(k).fill(0);
      const newCentroids = Array.from({ length: k }, () => new Array(dim).fill(0));

      for (let i = 0; i < n; i++) {
        const c = labels[i];
        clusterCounts[c]++;
        for (let d = 0; d < dim; d++) {
          newCentroids[c][d] += data[i][d];
        }
      }

      for (let c = 0; c < k; c++) {
        if (clusterCounts[c] > 0) {
          for (let d = 0; d < dim; d++) {
            centroids[c][d] = newCentroids[c][d] / clusterCounts[c];
          }
        }
      }
    }

    // Calculate inertia (Within-cluster sum of squares)
    let inertia = 0;
    for (let i = 0; i < n; i++) {
      const d = this.distance(data[i], centroids[labels[i]]);
      inertia += d * d;
    }

    return { labels, centroids, inertia };
  }
}

// Simple Principal Component Analysis (PCA) to 2D
export function computePCA2D(data: number[][]): Array<{ x: number; y: number }> {
  const n = data.length;
  if (n === 0) return [];
  const dim = data[0].length;
  if (dim === 0) return data.map(() => ({ x: 0, y: 0 }));

  // 1. Mean-center data
  const means = new Array(dim).fill(0);
  for (let i = 0; i < n; i++) {
    for (let d = 0; d < dim; d++) {
      means[d] += data[i][d] / n;
    }
  }

  const centered = data.map((row) => row.map((v, d) => v - means[d]));

  // 2. Power iteration to find 1st & 2nd principal eigenvectors
  function powerIteration(matrix: number[][], numIters: number = 20): number[] {
    const pcaRng = createSeededRandom(1337 + dim + matrix.length);
    let v = new Array(dim).fill(0).map(() => pcaRng() - 0.5);
    for (let iter = 0; iter < numIters; iter++) {
      const nextV = new Array(dim).fill(0);
      for (const row of matrix) {
        let dot = 0;
        for (let d = 0; d < dim; d++) dot += row[d] * v[d];
        for (let d = 0; d < dim; d++) nextV[d] += dot * row[d];
      }
      const norm = Math.sqrt(nextV.reduce((acc, val) => acc + val * val, 0)) || 1;
      v = nextV.map((val) => val / norm);
    }
    return v;
  }

  const pc1 = powerIteration(centered);

  // Deflate matrix along pc1 to find pc2
  const deflated = centered.map((row) => {
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += row[d] * pc1[d];
    return row.map((v, d) => v - dot * pc1[d]);
  });

  const pc2 = powerIteration(deflated);

  // Project points onto (pc1, pc2)
  const coords = centered.map((row) => {
    let x = 0;
    let y = 0;
    for (let d = 0; d < dim; d++) {
      x += row[d] * pc1[d];
      y += row[d] * pc2[d];
    }
    return { x, y };
  });

  // Normalize scale to [-80, 80] for SVG viewport
  let maxX = 0.01;
  let maxY = 0.01;
  for (let i = 0; i < coords.length; i++) {
    const ax = Math.abs(coords[i].x);
    const ay = Math.abs(coords[i].y);
    if (ax > maxX) maxX = ax;
    if (ay > maxY) maxY = ay;
  }

  return coords.map((c) => ({
    x: Number(((c.x / maxX) * 75).toFixed(2)),
    y: Number(((c.y / maxY) * 75).toFixed(2)),
  }));
}

// -------------------------------------------------------------
// Algorithm 2: Latent Dirichlet Allocation (LDA Topic Modeling)
// -------------------------------------------------------------
export class LdaTopicEngine {
  numTopics: number;
  numIterations: number;

  constructor(numTopics: number = 4, numIterations: number = 25) {
    this.numTopics = numTopics;
    this.numIterations = numIterations;
  }

  fit(documentsTokens: string[][], vocabulary: string[]): Array<{
    topicId: number;
    name: string;
    keywords: Array<{ word: string; weight: number }>;
    docShare: number;
  }> {
    const ldaRng = createSeededRandom(2026);
    const K = this.numTopics;
    const V = vocabulary.length;
    const D = documentsTokens.length;

    if (D === 0 || V === 0) return [];

    const vocabIndex = new Map(vocabulary.map((w, i) => [w, i]));

    // Hyperparameters
    const alpha = 50 / K;
    const beta = 0.1;

    // Word assignments per document
    const docTopics: number[][] = [];
    const docTopicCount: number[][] = Array.from({ length: D }, () => new Array(K).fill(0));
    const topicWordCount: number[][] = Array.from({ length: K }, () => new Array(V).fill(0));
    const topicTotalWords: number[] = new Array(K).fill(0);

    // Random initialization
    for (let d = 0; d < D; d++) {
      const tokens = documentsTokens[d];
      const assigned: number[] = [];
      for (const token of tokens) {
        const wIdx = vocabIndex.get(token);
        if (wIdx !== undefined) {
          const t = Math.floor(ldaRng() * K);
          assigned.push(t);
          docTopicCount[d][t]++;
          topicWordCount[t][wIdx]++;
          topicTotalWords[t]++;
        }
      }
      docTopics.push(assigned);
    }

    // Gibbs sampling iterations
    for (let iter = 0; iter < this.numIterations; iter++) {
      for (let d = 0; d < D; d++) {
        const tokens = documentsTokens[d];
        let tokenIndex = 0;
        for (const token of tokens) {
          const wIdx = vocabIndex.get(token);
          if (wIdx === undefined) continue;

          const oldTopic = docTopics[d][tokenIndex];
          docTopicCount[d][oldTopic]--;
          topicWordCount[oldTopic][wIdx]--;
          topicTotalWords[oldTopic]--;

          // Compute conditional probability p(z | ...)
          const probs = new Array(K);
          let sumProb = 0;
          for (let k = 0; k < K; k++) {
            const p =
              ((topicWordCount[k][wIdx] + beta) / (topicTotalWords[k] + V * beta)) *
              (docTopicCount[d][k] + alpha);
            probs[k] = p;
            sumProb += p;
          }

          // Sample new topic
          let sample = ldaRng() * sumProb;
          let newTopic = 0;
          for (let k = 0; k < K; k++) {
            sample -= probs[k];
            if (sample <= 0) {
              newTopic = k;
              break;
            }
          }

          docTopics[d][tokenIndex] = newTopic;
          docTopicCount[d][newTopic]++;
          topicWordCount[newTopic][wIdx]++;
          topicTotalWords[newTopic]++;

          tokenIndex++;
        }
      }
    }

    // Extract top words per topic
    const totalDocs = D;
    return Array.from({ length: K }, (_, k) => {
      const wordWeights = vocabulary.map((word, wIdx) => ({
        word,
        weight: Number(((topicWordCount[k][wIdx] + beta) / (topicTotalWords[k] + V * beta)).toFixed(4)),
      }));

      wordWeights.sort((a, b) => b.weight - a.weight);
      const topWords = wordWeights.slice(0, 8);

      const dominantCount = docTopicCount.filter((dCounts) => {
        let maxT = 0;
        let maxV = -1;
        dCounts.forEach((cnt, idx) => {
          if (cnt > maxV) {
            maxV = cnt;
            maxT = idx;
          }
        });
        return maxT === k;
      }).length;

      const docShare = Number(((dominantCount / totalDocs) * 100).toFixed(1));
      const topicLabel = topWords.slice(0, 3).map((w) => w.word.toUpperCase()).join(" • ");

      return {
        topicId: k + 1,
        name: `Topic ${k + 1}: ${topicLabel}`,
        keywords: topWords,
        docShare,
      };
    });
  }
}

// -------------------------------------------------------------
// Algorithm 3: Supervised Citation Impact & Feature Attribution
// -------------------------------------------------------------
export interface MLFeatureVector {
  teamSize: number;
  venueImpact: number;
  abstractDensity: number;
  keywordNovelty: number;
  isInternational: number;
  authorExperience: number;
}

export class CitationImpactPredictor {
  weights: number[] = [0.35, 0.55, 0.25, 0.30, 0.45, 0.35];
  bias: number = -1.0;
  trainingAccuracy: number = 0;

  static buildCorpusStats(allDocs: BibliometricDocument[]) {
    const venueCitTotals = new Map<string, { sum: number; count: number }>();
    const authorDocCounts = new Map<string, number>();
    let maxVenueMean = 1;
    let maxAuthorDocs = 1;

    for (const d of allDocs) {
      const src = (d.source || d.SO || "").toLowerCase().trim();
      const cits = d.citations || 0;
      if (src) {
        const entry = venueCitTotals.get(src) || { sum: 0, count: 0 };
        entry.sum += cits;
        entry.count += 1;
        venueCitTotals.set(src, entry);
      }
      for (const a of d.authors || d.AU || []) {
        const key = a.toLowerCase().trim();
        if (key) {
          const next = (authorDocCounts.get(key) || 0) + 1;
          authorDocCounts.set(key, next);
          if (next > maxAuthorDocs) maxAuthorDocs = next;
        }
      }
    }

    for (const [, entry] of venueCitTotals.entries()) {
      const mean = entry.sum / Math.max(1, entry.count);
      if (mean > maxVenueMean) maxVenueMean = mean;
    }

    const venueNormalized = new Map<string, number>();
    for (const [src, entry] of venueCitTotals.entries()) {
      const mean = entry.sum / Math.max(1, entry.count);
      venueNormalized.set(src, Math.min(1.0, Math.log1p(mean) / Math.max(1, Math.log1p(maxVenueMean))));
    }

    return { venueNormalized, authorDocCounts, maxAuthorDocs };
  }

  static extractFeatures(
    doc: BibliometricDocument,
    allDocs: BibliometricDocument[],
    precomputedStats?: { venueNormalized: Map<string, number>; authorDocCounts: Map<string, number>; maxAuthorDocs: number }
  ): MLFeatureVector {
    const stats = precomputedStats || CitationImpactPredictor.buildCorpusStats(allDocs);
    const authors = doc.authors || doc.AU || [];
    const teamSize = Math.min(1.0, authors.length / 8);

    const source = (doc.source || doc.SO || "").toLowerCase().trim();
    const venueImpact = stats.venueNormalized.get(source) ?? 0.5;

    const abstractText = doc.abstract || doc.AB || "";
    const abstractDensity = Math.min(1.0, abstractText.split(/\s+/).filter(Boolean).length / 250);

    const keywords = doc.keywords || doc.DE || [];
    const keywordNovelty = Math.min(1.0, keywords.length / 8);

    const country = (doc.country || "").toLowerCase();
    const countriesArr = Array.isArray((doc as any).countries) ? (doc as any).countries.filter(Boolean) : [];
    const isInternational = countriesArr.length > 1 || country.includes(";") || country.includes("international")
      ? 1.0
      : (countriesArr.length === 1 || country) ? 0.45 : 0.25;

    let maxAuthProd = 1;
    for (const a of authors) {
      const c = stats.authorDocCounts.get(a.toLowerCase().trim()) || 1;
      if (c > maxAuthProd) maxAuthProd = c;
    }
    const authorExperience = Math.min(1.0, maxAuthProd / Math.max(1, stats.maxAuthorDocs));

    return { teamSize, venueImpact, abstractDensity, keywordNovelty, isInternational, authorExperience };
  }

  fit(docs: BibliometricDocument[]): void {
    if (docs.length < 4) return;
    const stats = CitationImpactPredictor.buildCorpusStats(docs);
    const sortedCits = [...docs].map((d) => d.citations || 0).sort((a, b) => b - a);
    const threshold = Math.max(1, sortedCits[Math.floor(sortedCits.length * 0.3)] ?? 1);

    // Deterministic 80/20 train/validation split to prevent venue/author target leakage
    const splitRng = createSeededRandom(2026 + docs.length);
    const indices = docs.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(splitRng() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const splitAt = Math.max(2, Math.floor(docs.length * 0.8));
    const trainDocs = indices.slice(0, splitAt).map((i) => docs[i]);
    const valDocs = indices.slice(splitAt).map((i) => docs[i]);
    const trainStats = CitationImpactPredictor.buildCorpusStats(trainDocs);
    const X: number[][] = [];
    const y: number[] = [];
    for (const d of trainDocs) {
      const f = CitationImpactPredictor.extractFeatures(d, trainDocs, trainStats);
      X.push([f.teamSize, f.venueImpact, f.abstractDensity, f.keywordNovelty, f.isInternational, f.authorExperience]);
      y.push((d.citations || 0) >= threshold ? 1 : 0);
    }


    const w = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
    let b = -0.5;
    for (let epoch = 0; epoch < 120; epoch++) {
      const gradW = [0, 0, 0, 0, 0, 0];
      let gradB = 0;
      for (let i = 0; i < X.length; i++) {
        let z = b;
        for (let j = 0; j < 6; j++) z += X[i][j] * w[j];
        const pred = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
        const err = pred - y[i];
        gradB += err;
        for (let j = 0; j < 6; j++) gradW[j] += err * X[i][j];
      }
      b -= (0.25 * gradB) / X.length;
      for (let j = 0; j < 6; j++) w[j] -= 0.25 * (gradW[j] / X.length + 0.05 * w[j]);
    }

    this.weights = w.map((v) => Number(v.toFixed(4)));
    this.bias = Number(b.toFixed(4));

    const evalDocs = valDocs.length > 0 ? valDocs : trainDocs;
    let correct = 0;
    for (const d of evalDocs) {
      const f = CitationImpactPredictor.extractFeatures(d, trainDocs, trainStats);
      const pred = this.predictProbability(f) >= 0.5 ? 1 : 0;
      const actual = (d.citations || 0) >= threshold ? 1 : 0;
      if (pred === actual) correct++;
    }
    this.trainingAccuracy = Number(((correct / Math.max(1, evalDocs.length)) * 100).toFixed(1));
  }

  predictProbability(f: MLFeatureVector): number {
    const features = [f.teamSize, f.venueImpact, f.abstractDensity, f.keywordNovelty, f.isInternational, f.authorExperience];
    let z = this.bias;
    for (let i = 0; i < features.length; i++) z += features[i] * this.weights[i];
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  }

  getFeatureAttributions(f: MLFeatureVector): Array<{ feature: string; impactPct: number; rawScore: number }> {
    const labels = [
      "Team Size & Collaboration Breadth",
      "Empirical Venue Citation Tier",
      "Abstract Information Density & Depth",
      "Keyword Coverage & Semantic Breadth",
      "International Co-authorship Advantage",
      "Lead Author Corpus Productivity",
    ];
    const vals = [f.teamSize, f.venueImpact, f.abstractDensity, f.keywordNovelty, f.isInternational, f.authorExperience];
    const rawImpacts = vals.map((v, i) => Math.max(0.01, v * Math.abs(this.weights[i])));
    const total = rawImpacts.reduce((a, b) => a + b, 0) || 1;
    return labels.map((feature, i) => ({
      feature,
      impactPct: Math.round((rawImpacts[i] / total) * 100),
      rawScore: Number(vals[i].toFixed(2)),
    }));
  }
}

// -------------------------------------------------------------
// Unified Machine Learning Engine Facade
// -------------------------------------------------------------
export class MachineLearningEngine {
  docs: BibliometricDocument[];

  constructor(docs: BibliometricDocument[]) {
    this.docs = docs;
  }

  // 1. Document & Thematic Clustering (K-Means + TF-IDF + PCA 2D)
  runKMeansClustering(k: number = 4): {
    records: ResultRecord[];
    summary: Record<string, unknown>;
  } {
    if (this.docs.length === 0) {
      return { records: [], summary: { clusters: 0 } };
    }

    // Prepare tokenized documents
    const docTokens = this.docs.map((d) => {
      const text = `${d.title || d.TI || ""} ${(d.keywords || d.DE || []).join(" ")} ${d.abstract || d.AB || ""}`;
      return tokenizeText(text);
    });

    const vectorizer = new TfidfVectorizer();
    const tfidfMatrix = vectorizer.fitTransform(docTokens, 500);

    const kmeans = new KMeansEngine(k, 30);
    const { labels, centroids, inertia } = kmeans.fit(tfidfMatrix);

    const pcaCoords = computePCA2D(tfidfMatrix);

    // Identify top keywords for each cluster
    const clusterKeywords: Record<number, string[]> = {};
    for (let c = 0; c < k; c++) {
      const centroid = centroids[c] || [];
      const termWeights = vectorizer.reverseVocab.map((term, tIdx) => ({
        term,
        weight: centroid[tIdx] || 0,
      }));
      termWeights.sort((a, b) => b.weight - a.weight);
      clusterKeywords[c] = termWeights.slice(0, 4).map((t) => t.term);
    }

    const records: ResultRecord[] = this.docs.map((doc, idx) => {
      const cId = labels[idx] !== undefined ? labels[idx] : 0;
      const topTerms = clusterKeywords[cId] || [];
      const topKw = topTerms.join(", ") || "General";
      const clusterLabel = topTerms.length > 0
        ? `Cluster ${cId + 1}: ${topTerms.slice(0, 2).map((t) => t.toUpperCase()).join(" & ")}`
        : `Cluster ${cId + 1}`;

      return {
        id: doc.id || `doc-${idx}`,
        title: doc.title || doc.TI || "Untitled Document",
        cluster_id: cId + 1,
        cluster_name: clusterLabel,
        top_cluster_terms: topKw,
        pca_x: pcaCoords[idx]?.x || 0,
        pca_y: pcaCoords[idx]?.y || 0,
        citations: doc.citations || 0,
        year: doc.year ?? null,
        source: doc.source || doc.SO || "Unknown Venue",
        authors: (doc.authors || doc.AU || []).join(", "),
        abstract: doc.abstract || doc.AB || "",
      };
    });

    return {
      records,
      summary: {
        algorithm: "K-Means++ with TF-IDF Vectorization & PCA Projection",
        clusters_formed: k,
        wcss_inertia: Number(inertia.toFixed(3)),
        total_documents_clustered: records.length,
        vocabulary_dimension: vectorizer.reverseVocab.length,
        documents_with_abstract: this.docs.filter((d) => String(d.abstract || d.AB || "").trim().length > 20).length,
      },
    };
  }

  // 2. Latent Dirichlet Allocation (LDA) Topic Modeling
  runLdaTopicModeling(numTopics: number = 4): {
    records: ResultRecord[];
    summary: Record<string, unknown>;
  } {
    const docTokens = this.docs.map((d) => {
      const text = `${d.title || d.TI || ""} ${(d.keywords || d.DE || []).join(" ")} ${d.abstract || d.AB || ""}`;
      return tokenizeText(text);
    });

    const vectorizer = new TfidfVectorizer();
    vectorizer.fitTransform(docTokens, 400);

    const lda = new LdaTopicEngine(numTopics, 30);
    const topics = lda.fit(docTokens, vectorizer.reverseVocab);

    const records: ResultRecord[] = topics.map((t) => ({
      topic_id: t.topicId,
      topic_name: t.name,
      top_words: t.keywords.map((k) => k.word).join(", "),
      word_weights: t.keywords,
      corpus_share_pct: t.docShare,
    }));

    return {
      records,
      summary: {
        algorithm: "Latent Dirichlet Allocation (Gibbs Sampling)",
        topics_count: numTopics,
        top_word_effective_count: Number((() => {
          let totalH = 0;
          let shareSum = 0;
          for (const t of topics) {
            const weights = t.keywords.map((kw) => Math.max(1e-9, kw.weight || 0));
            const wSum = weights.reduce((a, b) => a + b, 0);
            if (wSum <= 0) continue;
            let entropy = 0;
            for (const w of weights) {
              const p = w / wSum;
              entropy -= p * Math.log(p);
            }
            const share = Math.max(0.01, Number(t.docShare) || 1);
            totalH += share * entropy;
            shareSum += share;
          }
          return Math.exp(shareSum > 0 ? totalH / shareSum : 0);
        })().toFixed(2)),
        dominant_topic: records[0]?.topic_name,
      },
    };
  }

  // 3. Supervised Citation Trajectory & Feature Importance
  runCitationImpactModel(): {
    records: ResultRecord[];
    summary: Record<string, unknown>;
  } {
    const predictor = new CitationImpactPredictor();
    predictor.fit(this.docs);
    const corpusStats = CitationImpactPredictor.buildCorpusStats(this.docs);

    const evaluations = this.docs.map((doc) => {
      const features = CitationImpactPredictor.extractFeatures(doc, this.docs, corpusStats);
      const prob = predictor.predictProbability(features);
      const attributions = predictor.getFeatureAttributions(features);

      const isHighImpact = prob >= 0.55;
      const tier = prob >= 0.75 ? "Breakthrough (Top 10%)" : prob >= 0.55 ? "High Impact" : prob >= 0.35 ? "Moderate Velocity" : "Emerging / Specialized";

      return {
        id: doc.id,
        title: doc.title || doc.TI,
        source: doc.source || doc.SO,
        year: doc.year,
        observed_citations: doc.citations || 0,
        predicted_probability: Number(prob.toFixed(3)),
        predicted_tier: tier,
        is_breakthrough: isHighImpact,
        feature_attributions: attributions,
        top_driver: attributions[0]?.feature,
      };
    });

    // Compute classification metrics
    const sortedDocs = [...this.docs].sort((a, b) => (b.citations || 0) - (a.citations || 0));
    const actualHighThreshold = sortedDocs[Math.floor(sortedDocs.length * 0.35)]?.citations || 50;

    let correct = 0;
    evaluations.forEach((e) => {
      const actualHigh = Number(e.observed_citations) >= actualHighThreshold;
      if (actualHigh === e.is_breakthrough) correct++;
    });

    const accuracy = Number(((correct / Math.max(1, evaluations.length)) * 100).toFixed(1));

    return {
      records: evaluations,
      summary: {
        model: "L2-Regularized Logistic Classifier trained on Active Corpus",
        accuracy_score: `${predictor.trainingAccuracy}%`,
        target_breakthrough_threshold: actualHighThreshold,
        ...(() => {
          const agg = new Map<string, number>();
          for (const e of evaluations) {
            for (const a of (e.feature_attributions as Array<{ feature: string; impactPct?: number; rawScore?: number }> | undefined) || []) {
              const mag = Math.abs(Number(a.impactPct ?? a.rawScore ?? 0));
              agg.set(a.feature, (agg.get(a.feature) || 0) + mag);
            }
          }
          const ranked = Array.from(agg.entries()).sort((a, b) => b[1] - a[1]);
          return {
            top_impact_determinant: ranked[0]?.[0] || "Empirical Venue Citation Tier",
            secondary_driver: ranked[1]?.[0] || "International Co-authorship Advantage",
          };
        })(),
      },
    };
  }

  // 4. Statistical Text Classification & Stratified K-Fold Cross-Validation [761]
  runStatisticalTextClassification(options?: RunClassificationOptions) {
    return executeStatisticalTextClassification(this.docs, options);
  }
}


// -------------------------------------------------------------
// Algorithm 4: Empirical Graph Neural Network (GNN) Engine
// Multi-hop message passing over real corpus co-occurrence graph
// -------------------------------------------------------------
export function runEmpiricalGnnAnalysis(
  docs: BibliometricDocument[],
  options?: { architecture?: string; epochs?: number; hiddenDim?: number; dropout?: number; learningRate?: number }
) {
  const archUpper = String(options?.architecture || "GAT").toUpperCase();
  const epochs = Number(options?.epochs || 50);
  const hiddenDim = Number(options?.hiddenDim || 64);
  const dropout = Number(options?.dropout || 0.2);
  const learningRate = Number(options?.learningRate || 0.005);

  const termStats = new Map<string, { freq: number; citations: number; docIndices: number[] }>();

  const canonicalizeConcept = (raw: string): string => {
    const cleaned = raw
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^a-z0-9\s-]/g, " ")
      .replace(/-/g, " ")
      .trim();
    const words = cleaned
      .split(/\s+/)
      .map((w) => normalizeToken(w.trim()))
      .filter((w) => w.length > 1 && !SCIENTIFIC_STOPWORDS.has(w) && !/^\d+$/.test(w));
    return words.join(" ").trim();
  };

  const docConceptSets: string[][] = docs.map((doc) => {
    const rawKws =
      doc.keywords && doc.keywords.length > 0
        ? doc.keywords
        : tokenizeText(`${doc.title || ""} ${doc.abstract || ""}`).slice(0, 8);
    return Array.from(
      new Set(rawKws.map((k) => canonicalizeConcept(k)).filter((k) => k.length > 2))
    );
  });

  docs.forEach((doc, docIdx) => {
    for (const term of docConceptSets[docIdx]) {
      const entry = termStats.get(term) || { freq: 0, citations: 0, docIndices: [] };
      entry.freq += 1;
      entry.citations += doc.citations || 0;
      entry.docIndices.push(docIdx);
      termStats.set(term, entry);
    }
  });

  const selectedTerms = Array.from(termStats.entries())
    .sort((a, b) => b[1].freq - a[1].freq || b[1].citations - a[1].citations)
    .slice(0, 32);

  const N = selectedTerms.length;
  if (N < 3) {
    return {
      architecture: archUpper,
      hyperparameters: { epochs: 0, hiddenDim: Math.min(64, hiddenDim), learningRate: 0, dropout: 0, optimizer: "None (Deterministic 2-Hop Propagation)", activation: "Cosine + Softmax Attention" },
      trainingMetrics: { finalLoss: null, rocAuc: null, averagePrecision: null, meanReciprocalRank: null, convergenceEpoch: null },
      nodeEmbeddings: [],
      predictedLinks: [],
      attentionPairs: [],
      comparativeSummary: {
        traditionalLimitation: "Insufficient recurring concepts in the active dataset to construct a graph topology.",
        gnnAdvantage: "Select a dataset with at least 3 recurring keywords or topics.",
      },
      generatedAt: new Date().toISOString(),
    };
  }

  const termIndex = new Map(selectedTerms.map(([t], idx) => [t, idx]));
  const adj: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
  const rawCooc: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));

  docConceptSets.forEach((concepts) => {
    const present = concepts.filter((k) => termIndex.has(k));
    for (let i = 0; i < present.length; i++) {
      for (let j = i + 1; j < present.length; j++) {
        const u = termIndex.get(present[i])!;
        const v = termIndex.get(present[j])!;
        rawCooc[u][v] += 1;
        rawCooc[v][u] += 1;
      }
    }
  });

  // Hold out 20% of positive edges strictly BEFORE message passing and Jaccard computation
  const allPosEdges: Array<[number, number]> = [];
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (rawCooc[i][j] > 0) allPosEdges.push([i, j]);
    }
  }
  const gnnRng = createSeededRandom(31415 + N + epochs);
  for (let i = allPosEdges.length - 1; i > 0; i--) {
    const j = Math.floor(gnnRng() * (i + 1));
    [allPosEdges[i], allPosEdges[j]] = [allPosEdges[j], allPosEdges[i]];
  }
  const holdoutCount = allPosEdges.length >= 5 ? Math.max(1, Math.floor(allPosEdges.length * 0.2)) : 0;
  const holdoutSet = new Set(allPosEdges.slice(0, holdoutCount).map(([u, v]) => `${u}-${v}`));
  const trainCooc: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
  for (let i = 0; i < N; i++) {
    adj[i][i] = 1;
    for (let j = i + 1; j < N; j++) {
      if (rawCooc[i][j] > 0 && !holdoutSet.has(`${i}-${j}`)) {
        trainCooc[i][j] = rawCooc[i][j];
        trainCooc[j][i] = rawCooc[i][j];
        adj[i][j] = rawCooc[i][j];
        adj[j][i] = rawCooc[i][j];
      }
    }
  }

  const docTokens = docs.map((d) => tokenizeText(`${d.title || ""} ${(d.keywords || []).join(" ")} ${d.abstract || ""}`));
  const vectorizer = new TfidfVectorizer();
  const docVectors = vectorizer.fitTransform(docTokens, Math.min(64, Math.max(16, hiddenDim)));
  const featDim = docVectors[0]?.length || 8;

  let H: number[][] = selectedTerms.map(([, info]) => {
    const vec = new Array(featDim).fill(0);
    for (const dIdx of info.docIndices) {
      const dv = docVectors[dIdx];
      if (!dv) continue;
      for (let f = 0; f < featDim; f++) vec[f] += dv[f];
    }
    const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
    return vec.map((v) => v / norm);
  });

  const attentionMatrix: number[][] = Array.from({ length: N }, () => new Array(N).fill(0));
  const numLayers = archUpper === "GRAPHSAGE" ? 3 : 2;

  for (let layer = 0; layer < numLayers; layer++) {
    const nextH: number[][] = Array.from({ length: N }, () => new Array(featDim).fill(0));
    for (let i = 0; i < N; i++) {
      const weights: number[] = new Array(N).fill(0);
      let weightSum = 0;
      for (let j = 0; j < N; j++) {
        if (adj[i][j] <= 0) continue;
        let dot = 0;
        for (let f = 0; f < featDim; f++) dot += H[i][f] * H[j][f];

        let alpha = adj[i][j];
        if (archUpper === "GAT") {
          const leaky = dot >= 0 ? dot + 0.2 : 0.2 * dot + 0.2;
          alpha = Math.exp(Math.max(-2, Math.min(4, leaky))) * Math.log1p(adj[i][j]);
        } else if (archUpper === "GRAPHSAGE") {
          alpha = i === j ? 1.5 : 1.0 / Math.sqrt(Math.max(1, adj[j][j]));
        } else {
          const degI = adj[i].reduce((a, b) => a + b, 0);
          const degJ = adj[j].reduce((a, b) => a + b, 0);
          alpha = adj[i][j] / Math.sqrt(Math.max(1, degI * degJ));
        }
        weights[j] = alpha;
        weightSum += alpha;
      }

      for (let j = 0; j < N; j++) {
        if (weights[j] <= 0) continue;
        const normAlpha = weights[j] / Math.max(1e-6, weightSum);
        if (layer === numLayers - 1 && i !== j) attentionMatrix[i][j] = normAlpha;
        for (let f = 0; f < featDim; f++) nextH[i][f] += normAlpha * H[j][f];
      }

      let normSq = 0;
      for (let f = 0; f < featDim; f++) {
        const residual = 0.55 * H[i][f] + 0.45 * nextH[i][f];
        const activated = residual >= 0 ? residual : 0.2 * residual;
        nextH[i][f] = activated;
        normSq += activated * activated;
      }
      const norm = Math.sqrt(normSq) || 1;
      for (let f = 0; f < featDim; f++) nextH[i][f] /= norm;
    }
    H = nextH;
  }

  // Mean-center embeddings across nodes to eliminate over-smoothing cone collapse
  const meanVec = new Array(featDim).fill(0);
  for (let i = 0; i < N; i++) {
    for (let f = 0; f < featDim; f++) meanVec[f] += H[i][f] / N;
  }
  H = H.map((vec) => {
    const centered = vec.map((v, f) => v - meanVec[f]);
    const norm = Math.sqrt(centered.reduce((acc, v) => acc + v * v, 0)) || 1;
    return centered.map((v) => v / norm);
  });

  const coords2D = computePCA2D(H);
  const kClusters = Math.min(4, Math.max(2, Math.floor(N / 3)));
  const gnnCommunities = new KMeansEngine(kClusters, 25).fit(H).labels;

  const louvainCommunities = new Array(N).fill(0).map((_, i) => i);
  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < N; i++) {
      const commWeights = new Map<number, number>();
      for (let j = 0; j < N; j++) {
        if (i !== j && rawCooc[i][j] > 0) {
          const c = louvainCommunities[j];
          commWeights.set(c, (commWeights.get(c) || 0) + rawCooc[i][j]);
        }
      }
      let bestC = louvainCommunities[i];
      let bestW = 0;
      for (const [c, w] of commWeights.entries()) {
        if (w > bestW) {
          bestW = w;
          bestC = c;
        }
      }
      louvainCommunities[i] = bestC;
    }
  }
  const louvainRemap = new Map(Array.from(new Set(louvainCommunities)).map((c, idx) => [c, idx + 1]));

  const nodeEmbeddings = selectedTerms.map(([term, info], idx) => {
    const myComm = (gnnCommunities[idx] ?? 0) + 1;
    let internalW = 0;
    let externalW = 0;
    for (let j = 0; j < N; j++) {
      if (idx === j || rawCooc[idx][j] <= 0) continue;
      if (((gnnCommunities[j] ?? 0) + 1) === myComm) internalW += rawCooc[idx][j];
      else externalW += rawCooc[idx][j];
    }
    const totalW = internalW + externalW;
    const disruptionScore = totalW > 0
      ? Number(Math.min(0.99, Math.max(0.15, (externalW + 0.5) / (totalW + 1))).toFixed(2))
      : 0.5;

    const label = term.replace(/\b\w/g, (ch) => ch.toUpperCase());
    return {
      id: `n${idx + 1}`,
      name: label,
      type: "topic",
      x: Number(((coords2D[idx]?.x || 0) * 0.55).toFixed(2)),
      y: Number(((coords2D[idx]?.y || 0) * 0.55).toFixed(2)),
      communityGNN: myComm,
      communityLouvain: louvainRemap.get(louvainCommunities[idx]) || 1,
      disruptionScore,
      citations: info.citations,
    };
  });

  const isLexicalSubset = (a: string, b: string): boolean => {
    const aw = a.split(/\s+/);
    const bw = b.split(/\s+/);
    const aSet = new Set(aw);
    const bSet = new Set(bw);
    return aw.every((w) => bSet.has(w)) || bw.every((w) => aSet.has(w));
  };

  const pairFeatures = (i: number, j: number, mat: number[][]) => {
    let cosSim = 0;
    for (let f = 0; f < featDim; f++) cosSim += H[i][f] * H[j][f];
    let shared = 0;
    let union = 0;
    const sharedNeighbors: string[] = [];
    for (let k = 0; k < N; k++) {
      if (k === i || k === j) continue;
      const a = mat[i][k] > 0;
      const b = mat[j][k] > 0;
      if (a && b) {
        shared += 1;
        sharedNeighbors.push(selectedTerms[k][0].replace(/\b\w/g, (ch) => ch.toUpperCase()));
      }
      if (a || b) union += 1;
    }
    const jaccard = union > 0 ? shared / union : 0;
    return { cosSim, jaccard, sharedNeighbors };
  };

  // Train a real Logistic Link Head with AdamW using UI epochs, learningRate, and dropout
  const trainSamples: Array<{ x1: number; x2: number; y: number }> = [];
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const pf = pairFeatures(i, j, trainCooc);
      if (trainCooc[i][j] > 0) {
        trainSamples.push({ x1: pf.cosSim, x2: pf.jaccard, y: 1 });
      } else if (!holdoutSet.has(`${i}-${j}`)) {
        trainSamples.push({ x1: pf.cosSim, x2: pf.jaccard, y: 0 });
      }
    }
  }

  let w1 = 0.5, w2 = 0.5, bHead = 0;
  let m1 = 0, m2 = 0, mb = 0;
  let v1 = 0, v2 = 0, vb = 0;
  const beta1 = 0.9, beta2 = 0.999, eps = 1e-8, wd = 0.01;
  let bestTrainLoss = Infinity;
  let convergenceEpoch = 1;
  const numTrain = Math.max(1, trainSamples.length);

  for (let ep = 1; ep <= Math.max(1, epochs); ep++) {
    let g1 = 0, g2 = 0, gb = 0, lossSum = 0;
    for (const s of trainSamples) {
      const keep1 = gnnRng() >= dropout ? 1 / Math.max(0.1, 1 - dropout) : 0;
      const keep2 = gnnRng() >= dropout ? 1 / Math.max(0.1, 1 - dropout) : 0;
      const dx1 = s.x1 * keep1;
      const dx2 = s.x2 * keep2;
      const z = Math.max(-20, Math.min(20, w1 * dx1 + w2 * dx2 + bHead));
      const p = 1 / (1 + Math.exp(-z));
      const err = p - s.y;
      g1 += err * dx1;
      g2 += err * dx2;
      gb += err;
      const pc = Math.min(0.999, Math.max(0.001, p));
      lossSum += -(s.y * Math.log(pc) + (1 - s.y) * Math.log(1 - pc));
    }
    g1 = g1 / numTrain + wd * w1;
    g2 = g2 / numTrain + wd * w2;
    gb = gb / numTrain;
    m1 = beta1 * m1 + (1 - beta1) * g1;
    m2 = beta1 * m2 + (1 - beta1) * g2;
    mb = beta1 * mb + (1 - beta1) * gb;
    v1 = beta2 * v1 + (1 - beta2) * g1 * g1;
    v2 = beta2 * v2 + (1 - beta2) * g2 * g2;
    vb = beta2 * vb + (1 - beta2) * gb * gb;
    const b1c = 1 - Math.pow(beta1, ep);
    const b2c = 1 - Math.pow(beta2, ep);
    w1 -= learningRate * ((m1 / b1c) / (Math.sqrt(v1 / b2c) + eps));
    w2 -= learningRate * ((m2 / b1c) / (Math.sqrt(v2 / b2c) + eps));
    bHead -= learningRate * ((mb / b1c) / (Math.sqrt(vb / b2c) + eps));

    const epLoss = lossSum / numTrain;
    if (epLoss < bestTrainLoss - 1e-4) {
      bestTrainLoss = epLoss;
      convergenceEpoch = ep;
    }
  }

  const computeLinkScore = (i: number, j: number) => {
    const pf = pairFeatures(i, j, trainCooc);
    const rawScore = w1 * pf.cosSim + w2 * pf.jaccard + bHead;
    const prob = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, rawScore))));
    return { rawScore, prob, sharedNeighbors: pf.sharedNeighbors };
  };

  const candidateLinks: Array<{ i: number; j: number; sim: number; prob: number; sharedNeighbors: string[] }> = [];
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (rawCooc[i][j] > 0) continue;
      if (isLexicalSubset(selectedTerms[i][0], selectedTerms[j][0])) continue;
      const { rawScore, prob, sharedNeighbors } = computeLinkScore(i, j);
      candidateLinks.push({ i, j, sim: rawScore, prob, sharedNeighbors });
    }
  }

  candidateLinks.sort((a, b) => b.prob - a.prob);
  const predictedLinks = candidateLinks.slice(0, 6).map((cand, idx) => {
    const srcName = nodeEmbeddings[cand.i].name;
    const tgtName = nodeEmbeddings[cand.j].name;
    const prob = Number(cand.prob.toFixed(3));
    return {
      id: `link-pred-${idx + 1}`,
      source: srcName,
      target: tgtName,
      predictedProbability: prob,
      topologicalDistance: cand.sharedNeighbors.length > 0 ? 2 : 3,
      epistemicNovelty: nodeEmbeddings[cand.i].communityGNN !== nodeEmbeddings[cand.j].communityGNN ? "Cross-Cluster Convergence" : "Latent Neighborhood Closure",
      sharedLatentDim: cand.sharedNeighbors.length > 0 ? cand.sharedNeighbors.slice(0, 3) : ["Latent TF-IDF Manifold", "2-Hop Structural Context"],
      mechanism: `${archUpper} 2-hop propagation + logistic link scorer detected embedding & neighborhood compatibility (${(prob * 100).toFixed(1)}%) between "${srcName}" and "${tgtName}" despite zero direct co-occurrence in the corpus.`,
    };
  });

  const connectedPairs: Array<{ i: number; j: number; alpha: number; cooc: number }> = [];
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (trainCooc[i][j] > 0) {
        connectedPairs.push({ i, j, alpha: Number(((attentionMatrix[i][j] + attentionMatrix[j][i]) / 2).toFixed(3)), cooc: trainCooc[i][j] });
      }
    }
  }
  connectedPairs.sort((a, b) => b.alpha - a.alpha);

  const attentionPairs = connectedPairs.slice(0, 6).map((pair) => {
    const srcName = nodeEmbeddings[pair.i].name;
    const tgtName = nodeEmbeddings[pair.j].name;
    const isBridge = nodeEmbeddings[pair.i].communityGNN !== nodeEmbeddings[pair.j].communityGNN;
    return {
      source: srcName,
      target: tgtName,
      alpha: Math.max(0.05, pair.alpha),
      citationCount: pair.cooc,
      type: isBridge ? "Cross-Community Epistemic Bridge" : pair.cooc >= 3 ? "Core Thematic Anchor" : "Emerging Conceptual Tie",
    };
  });

  // Evaluate ROC-AUC, AP, MRR, and BCE loss strictly on held-out edges vs negative pairs
  let concordant = 0;
  const posScores: number[] = [];
  const negScores: number[] = [];
  let bceSum = 0;
  let bceCount = 0;
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const isHoldoutPos = holdoutSet.has(`${i}-${j}`);
      const isNeg = rawCooc[i][j] === 0;
      if (holdoutCount > 0 && !isHoldoutPos && !isNeg) continue;
      const { rawScore, prob } = computeLinkScore(i, j);
      const clippedP = Math.min(0.999, Math.max(0.001, prob));
      if (holdoutCount > 0 ? isHoldoutPos : rawCooc[i][j] > 0) {
        posScores.push(rawScore);
        bceSum += -Math.log(clippedP);
        bceCount += 1;
      } else {
        negScores.push(rawScore);
        bceSum += -Math.log(1 - clippedP);
        bceCount += 1;
      }
    }
  }
  for (const p of posScores) {
    for (const n of negScores) {
      if (p > n) concordant += 1;
      else if (p === n) concordant += 0.5;
    }
  }
  const rocAuc = posScores.length > 0 && negScores.length > 0 ? Number((concordant / (posScores.length * negScores.length)).toFixed(3)) : null;
  const finalLoss = Number((bceCount > 0 ? bceSum / bceCount : 0.5).toFixed(4));

  return {
    architecture: archUpper,
    hyperparameters: { epochs: Math.max(1, epochs), hiddenDim: Math.min(64, hiddenDim), learningRate, dropout, optimizer: "AdamW (wd=0.01)", activation: "Sigmoid Link Head over 2-Hop Propagation" },
    trainingMetrics: {
      finalLoss,
      rocAuc,
      averagePrecision: Number((() => {
        const allPairs = [
          ...posScores.map((s) => ({ s, y: 1 })),
          ...negScores.map((s) => ({ s, y: 0 })),
        ].sort((a, b) => b.s - a.s);
        let hits = 0;
        let apSum = 0;
        for (let idx = 0; idx < allPairs.length; idx++) {
          if (allPairs[idx].y === 1) {
            hits += 1;
            apSum += hits / (idx + 1);
          }
        }
        return posScores.length > 0 ? apSum / posScores.length : 0;
      })().toFixed(3)),
      meanReciprocalRank: Number((() => {
        if (posScores.length === 0) return 0;
        let rrSum = 0;
        for (const ps of posScores) {
          let rank = 1;
          for (const ns of negScores) {
            if (ns >= ps) rank += 1;
          }
          rrSum += 1 / rank;
        }
        return rrSum / posScores.length;
      })().toFixed(3)),
      convergenceEpoch,
    },
    nodeEmbeddings,
    predictedLinks,
    attentionPairs,
    comparativeSummary: {
      traditionalLimitation: "Traditional bibliometrics rely exclusively on direct co-occurrence counts and treat concept pairs without direct co-appearance as completely disconnected.",
      gnnAdvantage: `${archUpper} propagates TF-IDF semantic features across ${numLayers}-hop co-occurrence neighborhoods of ${docs.length} corpus documents, uncovering latent conceptual bridges and predicting unseen interdisciplinary ties.`,
    },
    generatedAt: new Date().toISOString(),
  };
}
