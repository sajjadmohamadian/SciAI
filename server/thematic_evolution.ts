import { BibliometricDocument } from "../src/types.js";

export interface ThematicPeriod {
  index: number;
  label: string;
  startYear: number;
  endYear: number;
  docCount: number;
  themeCount: number;
  stabilityWithNext?: number;
}

export interface ThematicThemeNode {
  id: string;
  periodIndex: number;
  periodLabel: string;
  name: string;
  keywords: string[];
  docCount: number;
  totalCitations: number;
  rawCentrality: number;
  rawDensity: number;
  quadrant: "Motor Themes" | "Niche Themes" | "Emerging/Declining Themes" | "Basic Themes";
  quadrantCode: "Q1" | "Q2" | "Q3" | "Q4";
  clusterSize: number;
  evolutionRole?: "persistent" | "emerging" | "fading" | "isolated";
}

export interface ThematicFlowLink {
  id: string;
  sourceId: string;
  targetId: string;
  sourcePeriod: number;
  targetPeriod: number;
  sourceThemeName: string;
  targetThemeName: string;
  inclusionIndex: number; // Simpson coefficient: |U ∩ V| / min(|U|, |V|)
  jaccardIndex: number;   // Jaccard coefficient: |U ∩ V| / |U ∪ V|
  sharedKeywords: string[];
  weight: number;
  trajectory: "continuation" | "splitting" | "merging" | "emerging" | "fading";
  trajectoryLabel: string;
}

export interface ThematicEvolutionOutput {
  periods: ThematicPeriod[];
  nodes: ThematicThemeNode[];
  links: ThematicFlowLink[];
  summary: {
    totalPeriods: number;
    totalThemes: number;
    totalLinks: number;
    yearSpan: string;
    totalDocuments: number;
    averageStability: number;
    continuationsCount: number;
    splitsCount: number;
    mergesCount: number;
    emergingThemesCount: number;
    fadingThemesCount: number;
  };
  transitionMatrix: Array<{
    sourcePeriod: string;
    sourceTheme: string;
    targetPeriod: string;
    targetTheme: string;
    inclusionIndex: number;
    sharedKeywords: string[];
    trajectory: string;
  }>;
  availableKeywords?: Array<{ keyword: string; count: number }>;
}

export interface SlicingOptions {
  sliceCount?: number;
  customCuts?: number[];
  slicingMode?: "equal_years" | "equal_docs" | "custom";
  minKeywordFreq?: number;
  inclusionThreshold?: number;
  maxThemesPerSlice?: number;
  synonymMap?: Record<string, string>;
  stopKeywords?: string[];
}

/**
 * Computes Longitudinal Thematic Evolution and Time Slicing across a bibliometric corpus.
 * Aligned with Cobo et al. (2011, 2012 - SciMAT), Callon et al. (1991), and Aria & Cuccurullo (2017 - Bibliometrix).
 */
export function computeThematicEvolution(
  docs: BibliometricDocument[],
  options: SlicingOptions = {}
): ThematicEvolutionOutput {
  const {
    sliceCount = 3,
    slicingMode = "equal_years",
    customCuts,
    minKeywordFreq = 1,
    inclusionThreshold = 0.12,
    maxThemesPerSlice = 5,
    synonymMap,
    stopKeywords,
  } = options;

  const validDocs = docs
    .filter((d) => d.year && typeof d.year === "number")
    .slice()
    .sort((a, b) => a.year - b.year);

  if (validDocs.length === 0) {
    return {
      periods: [],
      nodes: [],
      links: [],
      summary: {
        totalPeriods: 0,
        totalThemes: 0,
        totalLinks: 0,
        yearSpan: "N/A",
        totalDocuments: 0,
        averageStability: 0,
        continuationsCount: 0,
        splitsCount: 0,
        mergesCount: 0,
        emergingThemesCount: 0,
        fadingThemesCount: 0,
      },
      transitionMatrix: [],
    };
  }

  
  const normalizedSynonymMap = new Map<string, string>();
  if (synonymMap && typeof synonymMap === "object") {
    for (const [k, v] of Object.entries(synonymMap)) {
      const key = String(k || "").trim().toLowerCase();
      const val = String(v || "").trim().toLowerCase();
      if (key && val) normalizedSynonymMap.set(key, val);
    }
  }
  const stopSet = new Set<string>(
    Array.isArray(stopKeywords)
      ? stopKeywords.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean)
      : []
  );
  const normalizeKeywordList = (kws: string[] | undefined): string[] => {
    const out = new Set<string>();
    for (const rawKw of kws || []) {
      const cleaned = String(rawKw || "").trim().toLowerCase();
      if (cleaned.length <= 1) continue;
      const mapped = normalizedSynonymMap.get(cleaned) || cleaned;
      if (!mapped || mapped.length <= 1 || stopSet.has(mapped)) continue;
      out.add(mapped);
    }
    return Array.from(out);
  };

  const rawKwFreqMap = new Map<string, number>();
  for (const d of validDocs) {
    const uniqueDocKws = new Set(
      (d.keywords || []).map((kw) => String(kw || "").trim().toLowerCase()).filter((k) => k.length > 1)
    );
    for (const k of uniqueDocKws) {
      rawKwFreqMap.set(k, (rawKwFreqMap.get(k) || 0) + 1);
    }
  }
  const availableKeywords = Array.from(rawKwFreqMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 200)
    .map(([keyword, count]) => ({ keyword, count }));

  const minYear = validDocs[0].year;
  const maxYear = validDocs[validDocs.length - 1].year;

  interface PeriodBoundary {
    index: number;
    startYear: number;
    endYear: number;
    label: string;
  }

  const boundaries: PeriodBoundary[] = [];
  const requestedSlices = Math.min(Math.max(2, sliceCount), Math.max(2, maxYear - minYear + 1));

  if (customCuts && customCuts.length > 0) {
    const sortedCuts = Array.from(new Set(customCuts)).sort((a, b) => a - b);
    let curStart = minYear;
    let pIdx = 0;
    for (const cut of sortedCuts) {
      if (cut >= curStart && cut < maxYear) {
        boundaries.push({
          index: pIdx++,
          startYear: curStart,
          endYear: cut,
          label: curStart === cut ? `${curStart}` : `${curStart}–${cut}`,
        });
        curStart = cut + 1;
      }
    }
    if (curStart <= maxYear) {
      boundaries.push({
        index: pIdx++,
        startYear: curStart,
        endYear: maxYear,
        label: curStart === maxYear ? `${curStart}` : `${curStart}–${maxYear}`,
      });
    }
  } else if (slicingMode === "equal_docs" && maxYear > minYear) {
    // Quantile-based equal-document slicing (Bibliometrix cumulative distribution approach)
    const yearCounts = new Map<number, number>();
    for (const d of validDocs) {
      yearCounts.set(d.year, (yearCounts.get(d.year) || 0) + 1);
    }
    const distinctYears = Array.from(yearCounts.keys()).sort((a, b) => a - b);
    const totalDocs = validDocs.length;
    const targetPerSlice = totalDocs / requestedSlices;

    let curStart = distinctYears[0];
    let cumulative = 0;
    let sliceIdx = 0;

    for (let i = 0; i < distinctYears.length; i++) {
      const y = distinctYears[i];
      cumulative += yearCounts.get(y) || 0;
      const remainingYears = distinctYears.length - 1 - i;
      const remainingSlices = requestedSlices - 1 - sliceIdx;

      if (
        remainingSlices > 0 &&
        cumulative >= targetPerSlice * (sliceIdx + 1) &&
        remainingYears >= remainingSlices
      ) {
        boundaries.push({
          index: sliceIdx++,
          startYear: curStart,
          endYear: y,
          label: curStart === y ? `${curStart}` : `${curStart}–${y}`,
        });
        curStart = distinctYears[i + 1];
      }
    }
    if (curStart <= maxYear) {
      boundaries.push({
        index: sliceIdx++,
        startYear: curStart,
        endYear: maxYear,
        label: curStart === maxYear ? `${curStart}` : `${curStart}–${maxYear}`,
      });
    }
  } else {
    // Automatic equal-year-span slicing
    const span = maxYear - minYear + 1;
    const step = span / requestedSlices;

    let curStart = minYear;
    for (let i = 0; i < requestedSlices; i++) {
      const isLast = i === requestedSlices - 1;
      const curEnd = isLast ? maxYear : Math.min(maxYear, Math.round(minYear + (i + 1) * step - 1));
      if (curStart <= curEnd) {
        boundaries.push({
          index: i,
          startYear: curStart,
          endYear: curEnd,
          label: curStart === curEnd ? `${curStart}` : `${curStart}–${curEnd}`,
        });
      }
      curStart = curEnd + 1;
    }
  }

  // Fallback if corpus has < 2 distinct years
  if (boundaries.length < 2) {
    const mid = Math.floor((minYear + maxYear) / 2);
    boundaries.length = 0;
    boundaries.push({
      index: 0,
      startYear: minYear,
      endYear: mid,
      label: minYear === mid ? `${minYear}` : `${minYear}–${mid}`,
    });
    boundaries.push({
      index: 1,
      startYear: Math.min(maxYear, mid + 1),
      endYear: maxYear,
      label: Math.min(maxYear, mid + 1) === maxYear ? `${maxYear}` : `${mid + 1}–${maxYear}`,
    });
  }

  // 2. Thematic Network Clustering per Period (Equivalence Index + Simple Centers)
  const allNodes: ThematicThemeNode[] = [];
  const periodsData: ThematicPeriod[] = [];
  const periodKeywordsMap: Map<number, Set<string>> = new Map();

  for (const b of boundaries) {
    const periodDocs = validDocs.filter((d) => d.year >= b.startYear && d.year <= b.endYear);

    const kwFreq: Record<string, number> = {};
    for (const d of periodDocs) {
      const uniqueDocKws = new Set(
        normalizeKeywordList(d.keywords)
      );
      for (const cleaned of uniqueDocKws) {
        kwFreq[cleaned] = (kwFreq[cleaned] || 0) + 1;
      }
    }

    periodKeywordsMap.set(b.index, new Set(Object.keys(kwFreq)));

    const candidateKws = Object.entries(kwFreq)
      .filter(([, count]) => count >= minKeywordFreq)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);

    const activeKws =
      candidateKws.length >= 4
        ? candidateKws.slice(0, 30)
        : Object.entries(kwFreq)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 25)
            .map(([k]) => k);

    const activeSet = new Set(activeKws);

    // Co-occurrence matrix (c_ij)
    const coMatrix: Record<string, Record<string, number>> = {};
    for (const k of activeKws) coMatrix[k] = {};

    for (const d of periodDocs) {
      const docKws = Array.from(
        new Set(normalizeKeywordList(d.keywords).filter((k) => activeSet.has(k)))
      );
      for (let i = 0; i < docKws.length; i++) {
        for (let j = i + 1; j < docKws.length; j++) {
          const k1 = docKws[i];
          const k2 = docKws[j];
          coMatrix[k1][k2] = (coMatrix[k1][k2] || 0) + 1;
          coMatrix[k2][k1] = (coMatrix[k2][k1] || 0) + 1;
        }
      }
    }

    // Equivalence Index matrix: e_ij = (c_ij)^2 / (c_i * c_j) [Cobo et al., 2011]
    const eqMatrix: Record<string, Record<string, number>> = {};
    for (const k1 of activeKws) {
      eqMatrix[k1] = {};
      for (const [k2, cij] of Object.entries(coMatrix[k1] || {})) {
        const denom = (kwFreq[k1] || 1) * (kwFreq[k2] || 1);
        eqMatrix[k1][k2] = denom > 0 ? (cij * cij) / denom : 0;
      }
    }

    // Simple Centers Clustering (SciMAT methodology: highest-weight edges around unassigned seeds)
    const visited = new Set<string>();
    const clusters: Array<{ name: string; keywords: string[]; totalFreq: number }> = [];

    for (const seed of activeKws) {
      if (visited.has(seed)) continue;
      const themeKws = [seed];
      visited.add(seed);

      // First-order strongest neighbors
      const firstNeighbors = Object.entries(eqMatrix[seed] || {})
        .filter(([nbr, weight]) => !visited.has(nbr) && weight > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4);

      for (const [nbr] of firstNeighbors) {
        themeKws.push(nbr);
        visited.add(nbr);
      }

      // Second-order cohesive bridge if cluster is small (< 4)
      if (themeKws.length < 4 && firstNeighbors.length > 0) {
        const primaryBridge = firstNeighbors[0][0];
        const secondNeighbors = Object.entries(eqMatrix[primaryBridge] || {})
          .filter(([nbr, weight]) => !visited.has(nbr) && weight > 0)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5 - themeKws.length);

        for (const [nbr] of secondNeighbors) {
          themeKws.push(nbr);
          visited.add(nbr);
        }
      }

      const totalFreq = themeKws.reduce((acc, k) => acc + (kwFreq[k] || 0), 0);
      clusters.push({
        name: formatThemeLabel(seed),
        keywords: themeKws,
        totalFreq,
      });
    }

    const selectedClusters = clusters.slice(0, maxThemesPerSlice);

    // Callon's Centrality & Density [Callon et al., 1991; Cobo et al., 2011]
    // Centrality: c = 10 * sum(e_kh) for external links
    // Density: d = 100 * (sum(e_ij) / w) where w is number of internal nodes/links
    const rawMetrics = selectedClusters.map((cluster, cIdx) => {
      const cSet = new Set(cluster.keywords);
      let internalStrength = 0;
      let internalEdgeCount = 0;

      for (let i = 0; i < cluster.keywords.length; i++) {
        for (let j = i + 1; j < cluster.keywords.length; j++) {
          const w = eqMatrix[cluster.keywords[i]]?.[cluster.keywords[j]] || 0;
          if (w > 0) {
            internalStrength += w;
            internalEdgeCount++;
          }
        }
      }

      const denom = Math.max(1, internalEdgeCount > 0 ? internalEdgeCount : cluster.keywords.length);
      const density = Number(((internalStrength * 100) / denom).toFixed(3));

      let externalStrength = 0;
      for (const k of cluster.keywords) {
        for (const [otherKw, weight] of Object.entries(eqMatrix[k] || {})) {
          if (!cSet.has(otherKw)) {
            externalStrength += weight;
          }
        }
      }
      const centrality = Number((externalStrength * 10).toFixed(3));

      const matchingDocs = periodDocs.filter((d) =>
        normalizeKeywordList(d.keywords).some((k) => cSet.has(k))
      );
      const totalCitations = matchingDocs.reduce((sum, d) => sum + (d.citations || 0), 0);

      return {
        id: `P${b.index}_T${cIdx + 1}`,
        periodIndex: b.index,
        periodLabel: b.label,
        name: cluster.name,
        keywords: cluster.keywords,
        docCount: matchingDocs.length,
        totalCitations,
        rawCentrality: centrality,
        rawDensity: density,
        clusterSize: cluster.totalFreq,
      };
    });

    const centralities = rawMetrics.map((m) => m.rawCentrality).sort((a, b) => a - b);
    const densities = rawMetrics.map((m) => m.rawDensity).sort((a, b) => a - b);
    const medCent = centralities[Math.floor(centralities.length / 2)] || 0;
    const medDens = densities[Math.floor(densities.length / 2)] || 0;

    for (const m of rawMetrics) {
      const isHighC = m.rawCentrality >= medCent;
      const isHighD = m.rawDensity >= medDens;

      let quadrant: ThematicThemeNode["quadrant"] = "Motor Themes";
      let quadrantCode: ThematicThemeNode["quadrantCode"] = "Q1";

      if (isHighC && isHighD) {
        quadrant = "Motor Themes";
        quadrantCode = "Q1";
      } else if (!isHighC && isHighD) {
        quadrant = "Niche Themes";
        quadrantCode = "Q2";
      } else if (!isHighC && !isHighD) {
        quadrant = "Emerging/Declining Themes";
        quadrantCode = "Q3";
      } else {
        quadrant = "Basic Themes";
        quadrantCode = "Q4";
      }

      allNodes.push({
        ...m,
        quadrant,
        quadrantCode,
      });
    }

    periodsData.push({
      index: b.index,
      label: b.label,
      startYear: b.startYear,
      endYear: b.endYear,
      docCount: periodDocs.length,
      themeCount: selectedClusters.length,
    });
  }

  // 3. Longitudinal Evolution Linking via Strict Inclusion Index (No Artificial Forced Bridges)
  const allLinks: ThematicFlowLink[] = [];
  const sourceDegreeMap: Record<string, number> = {};
  const targetDegreeMap: Record<string, number> = {};

  for (let p = 0; p < periodsData.length - 1; p++) {
    const currentNodes = allNodes.filter((n) => n.periodIndex === p);
    const nextNodes = allNodes.filter((n) => n.periodIndex === p + 1);

    // Period-to-period Vocabulary Stability Index: |K_t ∩ K_{t+1}| / |K_t ∪ K_{t+1}|
    const kwsCurrent = periodKeywordsMap.get(p) || new Set<string>();
    const kwsNext = periodKeywordsMap.get(p + 1) || new Set<string>();
    let intersectionCount = 0;
    for (const kw of kwsCurrent) {
      if (kwsNext.has(kw)) intersectionCount++;
    }
    const unionCount = new Set([...kwsCurrent, ...kwsNext]).size;
    periodsData[p].stabilityWithNext =
      unionCount > 0 ? Number((intersectionCount / unionCount).toFixed(3)) : 0;

    const candidates: Array<{
      source: ThematicThemeNode;
      target: ThematicThemeNode;
      inclusion: number;
      jaccard: number;
      shared: string[];
    }> = [];

    for (const src of currentNodes) {
      const srcKws = new Set(src.keywords);
      for (const tgt of nextNodes) {
        const tgtKws = new Set(tgt.keywords);
        const shared = src.keywords.filter((k) => tgtKws.has(k));
        if (shared.length === 0) continue;

        // Inclusion Index (Simpson coefficient): |U ∩ V| / min(|U|, |V|)
        const minSize = Math.min(srcKws.size, tgtKws.size);
        const inclusion = minSize > 0 ? shared.length / minSize : 0;

        // Jaccard Index
        const unionSize = new Set([...src.keywords, ...tgt.keywords]).size;
        const jaccard = unionSize > 0 ? shared.length / unionSize : 0;

        if (inclusion >= inclusionThreshold) {
          candidates.push({
            source: src,
            target: tgt,
            inclusion: Number(inclusion.toFixed(3)),
            jaccard: Number(jaccard.toFixed(3)),
            shared,
          });
        }
      }
    }

    for (const c of candidates) {
      sourceDegreeMap[c.source.id] = (sourceDegreeMap[c.source.id] || 0) + 1;
      targetDegreeMap[c.target.id] = (targetDegreeMap[c.target.id] || 0) + 1;
    }

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const c = candidates[cIdx];
      const srcDeg = sourceDegreeMap[c.source.id] || 1;
      const tgtDeg = targetDegreeMap[c.target.id] || 1;

      let trajectory: ThematicFlowLink["trajectory"] = "continuation";
      let trajectoryLabel = "Continuation (Stable Topic)";

      if (srcDeg > 1 && tgtDeg > 1) {
        trajectory = "splitting";
        trajectoryLabel = "Complex Recombination (Split & Merge)";
      } else if (srcDeg > 1) {
        trajectory = "splitting";
        trajectoryLabel = "Thematic Splitting (Specialized Divergence)";
      } else if (tgtDeg > 1) {
        trajectory = "merging";
        trajectoryLabel = "Thematic Merging (Convergence)";
      } else if (c.inclusion >= 0.45) {
        trajectory = "continuation";
        trajectoryLabel = "Direct Continuation (Core Continuity)";
      } else {
        trajectory = "continuation";
        trajectoryLabel = "Evolutionary Shift (Thematic Transition)";
      }

      const weight = Math.max(1, Math.round(c.inclusion * 10));

      allLinks.push({
        id: `flow_${c.source.id}_to_${c.target.id}_${cIdx}`,
        sourceId: c.source.id,
        targetId: c.target.id,
        sourcePeriod: p,
        targetPeriod: p + 1,
        sourceThemeName: c.source.name,
        targetThemeName: c.target.name,
        inclusionIndex: c.inclusion,
        jaccardIndex: c.jaccard,
        sharedKeywords: c.shared,
        weight,
        trajectory,
        trajectoryLabel,
      });
    }
  }

  // Classify each node's evolutionary lifecycle role (Persistent vs Emerging vs Fading vs Isolated)
  const linkedSources = new Set(allLinks.map((l) => l.sourceId));
  const linkedTargets = new Set(allLinks.map((l) => l.targetId));
  const lastPeriodIdx = periodsData.length - 1;

  let emergingThemesCount = 0;
  let fadingThemesCount = 0;

  for (const node of allNodes) {
    const hasIncoming = linkedTargets.has(node.id);
    const hasOutgoing = linkedSources.has(node.id);

    if (node.periodIndex === 0) {
      if (hasOutgoing) {
        node.evolutionRole = "persistent";
      } else {
        node.evolutionRole = "fading";
        fadingThemesCount++;
      }
    } else if (node.periodIndex === lastPeriodIdx) {
      if (hasIncoming) {
        node.evolutionRole = "persistent";
      } else {
        node.evolutionRole = "emerging";
        emergingThemesCount++;
      }
    } else {
      if (hasIncoming && hasOutgoing) {
        node.evolutionRole = "persistent";
      } else if (!hasIncoming && hasOutgoing) {
        node.evolutionRole = "emerging";
        emergingThemesCount++;
      } else if (hasIncoming && !hasOutgoing) {
        node.evolutionRole = "fading";
        fadingThemesCount++;
      } else {
        node.evolutionRole = "isolated";
        emergingThemesCount++;
        fadingThemesCount++;
      }
    }
  }

  const continuations = allLinks.filter((l) => l.trajectory === "continuation").length;
  const splits = allLinks.filter((l) => l.trajectory === "splitting").length;
  const merges = allLinks.filter((l) => l.trajectory === "merging").length;

  const avgStability =
    periodsData.length > 1
      ? Number(
          (
            periodsData.slice(0, -1).reduce((acc, p) => acc + (p.stabilityWithNext || 0), 0) /
            (periodsData.length - 1)
          ).toFixed(3)
        )
      : 1;

  const transitionMatrix = allLinks.map((l) => ({
    sourcePeriod: periodsData[l.sourcePeriod]?.label || `P${l.sourcePeriod}`,
    sourceTheme: l.sourceThemeName,
    targetPeriod: periodsData[l.targetPeriod]?.label || `P${l.targetPeriod}`,
    targetTheme: l.targetThemeName,
    inclusionIndex: l.inclusionIndex,
    sharedKeywords: l.sharedKeywords,
    trajectory: l.trajectoryLabel,
  }));

  return {
    periods: periodsData,
    nodes: allNodes,
    links: allLinks,
    availableKeywords,
    summary: {
      totalPeriods: periodsData.length,
      totalThemes: allNodes.length,
      totalLinks: allLinks.length,
      yearSpan: `${minYear} – ${maxYear}`,
      totalDocuments: validDocs.length,
      averageStability: avgStability,
      continuationsCount: continuations,
      splitsCount: splits,
      mergesCount: merges,
      emergingThemesCount,
      fadingThemesCount,
    },
    transitionMatrix,
  };
}

function formatThemeLabel(str: string): string {
  if (!str) return "Theme";
  return str
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}
