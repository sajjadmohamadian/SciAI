import {
  BibliometricDocument,
  HistCiteOutput,
  HistCiteNode,
  HistCiteLink,
  RPYSOutput,
  RPYSSpectroscopyPoint,
} from "../src/types.js";

function extractReferenceStrings(doc: BibliometricDocument): string[] {
  const rawDoc = doc as unknown as Record<string, unknown>;
  const rawRefs = rawDoc.CR ?? rawDoc.references ?? rawDoc.cited_references;
  if (Array.isArray(rawRefs)) {
    return rawRefs.map((r) => String(r || "").trim()).filter(Boolean);
  }
  if (typeof rawRefs === "string" && rawRefs.trim()) {
    return rawRefs
      .split(/;\s*|\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeDoi(raw?: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/[.,;)]]+$/, "")
    .trim();
}

function extractFirstAuthorSurname(authorRaw?: string): string {
  if (!authorRaw) return "";
  const clean = authorRaw.toLowerCase().replace(/[^a-z\s,-]/g, "").trim();
  if (!clean) return "";
  if (clean.includes(",")) return clean.split(",")[0].trim();
  const parts = clean.split(/\s+/);
  return parts[0] || "";
}

const GENERIC_VENUE_AND_TITLE_WORDS = new Set([
  "journal", "proceedings", "international", "conference", "annual", "transactions",
  "workshop", "symposium", "science", "sciences", "research", "review", "reviews",
  "letters", "computer", "computing", "engineering", "systems", "system", "applied",
  "medical", "medicine", "clinical", "health", "ieee", "acm", "springer", "elsevier",
  "wiley", "nature", "study", "analysis", "using", "based", "model", "models", "approach",
  "method", "methods", "framework", "learning", "artificial", "intelligence", "neural",
  "network", "networks", "machine", "deep", "large", "language", "human", "data",
]);

function extractFirstAuthorInitial(authorRaw?: string): string {
  if (!authorRaw) return "";
  const clean = authorRaw.toLowerCase().replace(/[^a-z\s,-]/g, " ").trim();
  if (!clean) return "";
  if (clean.includes(",")) {
    const afterComma = clean.split(",")[1]?.trim() || "";
    return afterComma[0] || "";
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? parts[1][0] || "" : "";
}

function extractRefFirstAuthorInitial(ref: string): string {
  const firstSegment = (ref.split(",")[0] || "").toLowerCase().replace(/[^a-z\s-]/g, " ").trim();
  const parts = firstSegment.split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? parts[1][0] || "" : "";
}

function matchesCorroboratingEvidence(ref: string, refLower: string, cand: BibliometricDocument): boolean {
  // 1) Reject if both sides have a first-author initial and they disagree
  const candInit = extractFirstAuthorInitial(cand.authors?.[0]);
  const refInit = extractRefFirstAuthorInitial(ref);
  if (candInit && refInit && candInit !== refInit) {
    return false;
  }

  // 2) Title corroboration (prefix or >= 2 distinctive title words)
  const cleanTitle = (cand.title || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (cleanTitle.length >= 12) {
    const prefix = cleanTitle.slice(0, 22).trim();
    if (prefix.length >= 10 && refLower.includes(prefix)) {
      return true;
    }
    const titleTokens = Array.from(
      new Set(
        cleanTitle
          .split(" ")
          .filter((w) => w.length >= 5 && !GENERIC_VENUE_AND_TITLE_WORDS.has(w))
      )
    );
    let titleHits = 0;
    for (const tok of titleTokens) {
      if (refLower.includes(tok)) {
        titleHits++;
        if (titleHits >= 2) return true;
      }
    }
  }

  // 3) Journal / Conference venue corroboration (essential for WoS CR strings without titles)
  const cleanSource = (cand.source || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (cleanSource.length >= 4) {
    const venueTokens = Array.from(
      new Set(
        cleanSource
          .split(" ")
          .filter((w) => w.length >= 4 && !GENERIC_VENUE_AND_TITLE_WORDS.has(w))
      )
    );
    let exactHits = 0;
    let stemHits = 0;
    for (const tok of venueTokens) {
      if (refLower.includes(tok)) {
        if (tok.length >= 6) return true;
        exactHits++;
      } else if (tok.length >= 6 && refLower.includes(tok.slice(0, 4))) {
        stemHits++;
      }
    }
    if (exactHits >= 2 || (exactHits >= 1 && stemHits >= 1) || stemHits >= 2) {
      return true;
    }
  }

  return false;
}

/**
 * Computes Algorithmic Historiography (HistCite - Garfield, 2004/2009)
 * Builds the empirical direct citation DAG strictly from Cited References (CR / references)
 * and computes exact Search Path Count (SPC) Main Path Analysis (Hummon & Doreian, 1989).
 */
export function computeHistCiteGenealogy(
  docs: BibliometricDocument[],
  datasetId: string,
  datasetName: string,
  options?: { minLcs?: number; limit?: number }
): HistCiteOutput {
  const minLcs = options?.minLcs || 0;
  const limit = options?.limit || 60;

  const sorted = [...docs].sort(
    (a, b) => (a.year || 2020) - (b.year || 2020) || (b.citations || 0) - (a.citations || 0)
  );

  const docMap = new Map<string, BibliometricDocument>();
  const doiIndex = new Map<string, BibliometricDocument>();
  const signatureIndex = new Map<string, BibliometricDocument[]>();

  const citingMap = new Map<string, Set<string>>(); // target -> Set of papers citing it
  const citedMap = new Map<string, Set<string>>();  // source -> Set of papers it cites

  for (const d of sorted) {
    docMap.set(d.id, d);
    citingMap.set(d.id, new Set<string>());
    citedMap.set(d.id, new Set<string>());

    const ndoi = normalizeDoi(d.doi);
    if (ndoi) doiIndex.set(ndoi, d);

    const surname = extractFirstAuthorSurname(d.authors?.[0]);
    if (surname.length >= 2 && typeof d.year === "number") {
      const sig = `${surname}|${d.year}`;
      const list = signatureIndex.get(sig) || [];
      list.push(d);
      signatureIndex.set(sig, list);
    }
  }

  // 1. Construct empirical direct citation edges strictly from Cited References (CR)
  const internalEdges: Array<{ source: string; target: string; weight: number }> = [];

  for (const citingDoc of sorted) {
    const citingYear = citingDoc.year;
    if (typeof citingYear !== "number") continue;

    const refs = extractReferenceStrings(citingDoc);
    if (refs.length === 0) continue;

    const matchedTargets = new Set<string>();

    for (const ref of refs) {
      const refLower = ref.toLowerCase();
      let matchedTarget: BibliometricDocument | undefined;

      // Exact DOI match
      const doiMatch = refLower.match(/10\.\d{4,9}\/[-._;()\/:a-z0-9]+/i);
      if (doiMatch) {
        const cleanRefDoi = normalizeDoi(doiMatch[0]);
        matchedTarget = doiIndex.get(cleanRefDoi);
      }

      // First Author Surname + Year + Corroborating Evidence (Author Initial + Title/Venue)
      if (!matchedTarget) {
        const yearMatch = refLower.match(/\b(19\d{2}|20\d{2})\b/);
        const firstToken = extractFirstAuthorSurname(ref.split(/[,\s]+/)[0]);
        if (yearMatch && firstToken.length >= 2) {
          const refYear = Number(yearMatch[1]);
          const candidates = signatureIndex.get(`${firstToken}|${refYear}`) || [];
          if (candidates.length > 0) {
            matchedTarget = candidates.find((cand) =>
              matchesCorroboratingEvidence(ref, refLower, cand)
            );
          }
        }
      }

      if (
        matchedTarget &&
        matchedTarget.id !== citingDoc.id &&
        typeof matchedTarget.year === "number" &&
        citingYear >= matchedTarget.year &&
        !matchedTargets.has(matchedTarget.id)
      ) {
        matchedTargets.add(matchedTarget.id);
        internalEdges.push({
          source: citingDoc.id,
          target: matchedTarget.id,
          weight: 1,
        });
        citingMap.get(matchedTarget.id)?.add(citingDoc.id);
        citedMap.get(citingDoc.id)?.add(matchedTarget.id);
      }
    }
  }

  // 2. Local Citation Score (LCS): exact count of citing papers within this corpus
  const lcsScores = new Map<string, number>();
  for (const d of sorted) {
    lcsScores.set(d.id, citingMap.get(d.id)?.size || 0);
  }

  // 3. Exact Search Path Count (SPC) Main Path Analysis on the Citation DAG
  // Enforce strict topological DAG ordering (earlier index -> later index) to guarantee acyclicity
  const docOrderIdx = new Map<string, number>();
  sorted.forEach((d, i) => docOrderIdx.set(d.id, i));

  const forwardAdj = new Map<string, string[]>(); // earlierId -> laterIds that cite it
  const backwardAdj = new Map<string, string[]>(); // laterId -> earlierIds it cites
  for (const d of sorted) {
    forwardAdj.set(d.id, []);
    backwardAdj.set(d.id, []);
  }
  for (const edge of internalEdges) {
    const tIdx = docOrderIdx.get(edge.target) ?? -1;
    const sIdx = docOrderIdx.get(edge.source) ?? -1;
    if (edge.target !== edge.source && tIdx >= 0 && sIdx > tIdx) {
      forwardAdj.get(edge.target)?.push(edge.source);
      backwardAdj.get(edge.source)?.push(edge.target);
    }
  }

  // Topological order (chronological from oldest to newest)
  const topoOrder = sorted.map((d) => d.id);
  const pathsFromSources = new Map<string, number>(); // N^-(v): paths from root ancestors to v
  const pathsToSinks = new Map<string, number>();     // N^+(v): paths from v to terminal descendants

  for (const id of topoOrder) {
    const preds = backwardAdj.get(id) || [];
    if (preds.length === 0) {
      pathsFromSources.set(id, 1);
    } else {
      let sum = 0;
      for (const pred of preds) sum += pathsFromSources.get(pred) || 1;
      pathsFromSources.set(id, Math.max(1, sum));
    }
  }

  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const id = topoOrder[i];
    const succs = forwardAdj.get(id) || [];
    if (succs.length === 0) {
      pathsToSinks.set(id, 1);
    } else {
      let sum = 0;
      for (const s of succs) sum += pathsToSinks.get(s) || 1;
      pathsToSinks.set(id, Math.max(1, sum));
    }
  }

  // SPC(u -> v) = N^-(target) * N^+(source)
  const edgeSpc = new Map<string, number>();
  for (const edge of internalEdges) {
    const key = `${edge.source}->${edge.target}`;
    const spc = (pathsFromSources.get(edge.target) || 1) * (pathsToSinks.get(edge.source) || 1);
    edgeSpc.set(key, spc);
  }

  // Key-Route Main Path extraction (Hummon & Doreian 1989 / Liu & Lu 2012):
  // Start from highest-SPC edge, walk backward to root ancestor and forward to terminal frontier.
  const mainPathEdges = new Set<string>();
  const mainPathNodes = new Set<string>();

  if (internalEdges.length > 0) {
    let bestStartEdge = internalEdges[0];
    let maxSpc = -1;
    for (const edge of internalEdges) {
      const spc = edgeSpc.get(`${edge.source}->${edge.target}`) || 0;
      const srcY = docMap.get(edge.source)?.year || 0;
      const tgtY = docMap.get(edge.target)?.year || 0;
      const score = spc + (srcY > tgtY ? 0.25 : 0);
      if (score > maxSpc) {
        maxSpc = score;
        bestStartEdge = edge;
      }
    }

    mainPathEdges.add(`${bestStartEdge.source}->${bestStartEdge.target}`);
    mainPathNodes.add(bestStartEdge.target);
    mainPathNodes.add(bestStartEdge.source);

    // Walk backward from bestStartEdge.target to root ancestor
    const visitedBack = new Set<string>([bestStartEdge.source]);
    let currBack = bestStartEdge.target;
    while (currBack && !visitedBack.has(currBack)) {
      visitedBack.add(currBack);
      mainPathNodes.add(currBack);
      const prevRefs = backwardAdj.get(currBack) || [];
      if (prevRefs.length === 0) break;

      let bestPrev = "";
      let bestPrevSpc = -1;
      for (const prev of prevRefs) {
        const spc = edgeSpc.get(`${currBack}->${prev}`) || 0;
        if (spc > bestPrevSpc) {
          bestPrevSpc = spc;
          bestPrev = prev;
        }
      }
      if (!bestPrev || visitedBack.has(bestPrev)) break;
      mainPathEdges.add(`${currBack}->${bestPrev}`);
      mainPathNodes.add(bestPrev);
      currBack = bestPrev;
    }

    // Walk forward from bestStartEdge.source to terminal frontier
    const visitedFwd = new Set<string>([bestStartEdge.target]);
    let currFwd = bestStartEdge.source;
    while (currFwd && !visitedFwd.has(currFwd)) {
      visitedFwd.add(currFwd);
      mainPathNodes.add(currFwd);
      const nextCiters = forwardAdj.get(currFwd) || [];
      if (nextCiters.length === 0) break;

      let bestNext = "";
      let bestNextSpc = -1;
      for (const nxt of nextCiters) {
        const spc = edgeSpc.get(`${nxt}->${currFwd}`) || 0;
        if (spc > bestNextSpc) {
          bestNextSpc = spc;
          bestNext = nxt;
        }
      }
      if (!bestNext || visitedFwd.has(bestNext)) break;
      mainPathEdges.add(`${bestNext}->${currFwd}`);
      mainPathNodes.add(bestNext);
      currFwd = bestNext;
    }
  }

  const links: HistCiteLink[] = internalEdges.map((e) => {
    const key = `${e.source}->${e.target}`;
    const spc = edgeSpc.get(key) || 1;
    const isMainPath = mainPathEdges.has(key);
    const sourceDoc = docMap.get(e.source);
    const targetDoc = docMap.get(e.target);
    return {
      source: e.source,
      target: e.target,
      isMainPath,
      weight: spc,
      yearDelta: (sourceDoc?.year || 2024) - (targetDoc?.year || 2020),
    };
  });

  const nodes: HistCiteNode[] = sorted
    .filter((d) => (lcsScores.get(d.id) || 0) >= minLcs)
    .sort((a, b) => {
      const mpDiff = (mainPathNodes.has(b.id) ? 1 : 0) - (mainPathNodes.has(a.id) ? 1 : 0);
      if (mpDiff !== 0) return mpDiff;
      const lcsDiff = (lcsScores.get(b.id) || 0) - (lcsScores.get(a.id) || 0);
      if (lcsDiff !== 0) return lcsDiff;
      return (b.citations || 0) - (a.citations || 0);
    })
    .slice(0, limit)
    .sort((a, b) => (a.year || 2020) - (b.year || 2020) || (lcsScores.get(b.id) || 0) - (lcsScores.get(a.id) || 0))
    .map((d, index) => {
      const lcs = lcsScores.get(d.id) || 0;
      const gcs = d.citations || 0;
      const cited = Array.from(citedMap.get(d.id) || []);
      const citing = Array.from(citingMap.get(d.id) || []);
      const firstAuthor = d.authors?.[0]?.replace(/,.*$/, "") || "Unknown";

      return {
        id: d.id,
        nodeIndex: index + 1,
        title: d.title,
        firstAuthor,
        year: d.year || 2020,
        source: d.source || "Unknown Source",
        doi: d.doi,
        lcs,
        gcs,
        crCount: cited.length,
        isRootAncestor: cited.length === 0 && citing.length > 0,
        isTerminalNode: citing.length === 0 && cited.length > 0,
        isMainPath: mainPathNodes.has(d.id),
        abstractSnippet: d.abstract ? d.abstract.slice(0, 180) + "..." : undefined,
        citedNodes: cited,
        citingNodes: citing,
      };
    });

  const activeNodeIds = new Set(nodes.map((n) => n.id));
  const filteredLinks = links.filter((l) => activeNodeIds.has(l.source) && activeNodeIds.has(l.target));

  const topLcsPapers = [...nodes]
    .sort((a, b) => b.lcs - a.lcs || b.gcs - a.gcs)
    .slice(0, 15)
    .map((n) => ({
      id: n.id,
      title: n.title,
      authorYear: `${n.firstAuthor} (${n.year})`,
      lcs: n.lcs,
      gcs: n.gcs,
      lcsRatio: n.gcs > 0 ? Math.round((n.lcs / n.gcs) * 1000) / 10 : 0,
    }));

  const yearBuckets = new Map<number, { docs: number; cites: number }>();
  nodes.forEach((n) => {
    const curr = yearBuckets.get(n.year) || { docs: 0, cites: 0 };
    curr.docs += 1;
    curr.cites += n.lcs;
    yearBuckets.set(n.year, curr);
  });

  const yearlyTimeline = Array.from(yearBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([year, data]) => ({
      year,
      doc_count: data.docs,
      internal_cites: data.cites,
    }));

  return {
    dataset_id: datasetId,
    dataset_name: datasetName,
    total_documents: docs.length,
    total_internal_citations: filteredLinks.length,
    connected_nodes_count: nodes.filter((n) => n.citedNodes.length > 0 || n.citingNodes.length > 0).length,
    nodes,
    links: filteredLinks,
    main_path_nodes: Array.from(mainPathNodes),
    top_lcs_papers: topLcsPapers,
    yearly_timeline: yearlyTimeline,
  };
}

/**
 * Computes Reference Publication Year Spectroscopy (RPYS)
 * Strictly aligned with Marx, Bornmann, Barth & Leydesdorff (2014, JASIST) and CRExplorer:
 * Counts empirical Number of Cited References (NCR) per reference publication year
 * and computes deviation from the 5-year running median [y-2, y-1, y, y+1, y+2].
 */
export function computeRPYSSpectroscopy(
  docs: BibliometricDocument[],
  datasetId: string,
  datasetName: string
): RPYSOutput {
  const refYearCounts = new Map<
    number,
    {
      count: number;
      workFreqMap: Map<
        string,
        { authorYear: string; title: string; source: string; citations: number; historicalRole: string }
      >;
    }
  >();

  const currentYear = new Date().getFullYear();

  for (const doc of docs) {
    const pubYear = typeof doc.year === "number" ? doc.year : currentYear;
    const refs = extractReferenceStrings(doc);
    if (refs.length === 0) continue;

    for (const ref of refs) {
      const yearMatch = ref.match(/\b(18\d{2}|19\d{2}|20\d{2})\b/);
      if (!yearMatch) continue;
      const ry = Number(yearMatch[1]);
      if (ry < 1850 || ry > pubYear) continue;

      let entry = refYearCounts.get(ry);
      if (!entry) {
        entry = { count: 0, workFreqMap: new Map() };
        refYearCounts.set(ry, entry);
      }
      entry.count += 1;

      const normalizedKey = ref.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
      const existingWork = entry.workFreqMap.get(normalizedKey);
      if (existingWork) {
        existingWork.citations += 1;
      } else {
        const firstAuthor = ref.split(",")[0]?.trim() || String(ry);
        entry.workFreqMap.set(normalizedKey, {
          authorYear: `${firstAuthor} (${ry})`,
          title: ref.slice(0, 120),
          source: "Cited Reference (CR)",
          citations: 1,
          historicalRole: "Frequently Cited Historical Reference",
        });
      }
    }
  }

  const allYears = Array.from(refYearCounts.keys()).sort((a, b) => a - b);

  if (allYears.length === 0) {
    return {
      dataset_id: datasetId,
      dataset_name: datasetName,
      time_span: {
        min_year: 1950,
        max_year: currentYear,
        total_span: currentYear - 1950 + 1,
      },
      total_cited_references: 0,
      historical_breakout_years: [],
      spectroscopy_points: [],
      milestone_breakouts: [],
    };
  }

  const minYear = allYears[0];
  const maxYear = allYears[allYears.length - 1];

  // Build continuous annual NCR series (years with zero cited references have ncr = 0, never synthetic sine waves)
  const rawSeries: Array<{ year: number; ncr: number; works: any[] }> = [];
  for (let y = minYear; y <= maxYear; y++) {
    const entry = refYearCounts.get(y);
    const rankedWorks = entry
      ? Array.from(entry.workFreqMap.values())
          .sort((a, b) => b.citations - a.citations)
          .slice(0, 5)
      : [];
    rawSeries.push({
      year: y,
      ncr: entry ? entry.count : 0,
      works: rankedWorks,
    });
  }

  // 5-year running median [y-2, y-1, y, y+1, y+2] & deviation (Marx et al., 2014)
  const spectroscopyPoints: RPYSSpectroscopyPoint[] = rawSeries.map((pt, idx) => {
    const windowVals: number[] = [];
    for (let offset = -2; offset <= 2; offset++) {
      const targetIdx = idx + offset;
      if (targetIdx >= 0 && targetIdx < rawSeries.length) {
        windowVals.push(rawSeries[targetIdx].ncr);
      }
    }
    windowVals.sort((a, b) => a - b);
    const median = windowVals[Math.floor(windowVals.length / 2)] ?? 0;
    const deviation = pt.ncr - median;

    const isPeak = pt.ncr >= 3 && deviation >= 2 && pt.ncr > median * 1.25;
    let peakSignificance: "extreme" | "strong" | "moderate" | "none" = "none";
    if (deviation >= 25) peakSignificance = "extreme";
    else if (deviation >= 10) peakSignificance = "strong";
    else if (isPeak) peakSignificance = "moderate";

    return {
      year: pt.year,
      citedReferencesCount: pt.ncr,
      median5YearNCR: Math.round(median * 10) / 10,
      deviation: Math.round(deviation * 10) / 10,
      isPeak,
      peakSignificance,
      breakoutWorks: pt.works,
    };
  });

  const milestoneBreakouts = spectroscopyPoints
    .filter((p) => p.isPeak && p.breakoutWorks.length > 0)
    .sort((a, b) => b.deviation - a.deviation)
    .map((p) => ({
      year: p.year,
      deviation: p.deviation,
      ncr: p.citedReferencesCount,
      significance: p.peakSignificance,
      historicalContext: `Historical root peak in ${p.year} (+${p.deviation} above 5-year median NCR)`,
      landmarkCitations: p.breakoutWorks,
    }));

  const totalCitedRefs = rawSeries.reduce((acc, curr) => acc + curr.ncr, 0);

  return {
    dataset_id: datasetId,
    dataset_name: datasetName,
    time_span: {
      min_year: minYear,
      max_year: maxYear,
      total_span: maxYear - minYear + 1,
    },
    total_cited_references: totalCitedRefs,
    historical_breakout_years: milestoneBreakouts.map((m) => m.year),
    spectroscopy_points: spectroscopyPoints,
    milestone_breakouts: milestoneBreakouts,
  };
}
