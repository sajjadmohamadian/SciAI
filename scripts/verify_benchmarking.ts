import assert from "node:assert/strict";
import { BibliumBenchmarkingEngine } from "../server/benchmarking.js";

type TestDoc = {
  id: string;
  title: string;
  authors: string[];
  year?: number | string | null;
  source?: string;
  citations?: number | string | null;
  doi?: string;
  country?: string;
  keywords?: string[];
};

function makeDoc(overrides: Partial<TestDoc> & { id: string }): TestDoc {
  return {
    title: `Untitled Study ${overrides.id}`,
    authors: ["Author One", "Author Two"],
    year: 2022,
    source: "Journal A",
    citations: 10,
    country: "USA",
    keywords: ["bibliometrics", "science"],
    ...overrides,
  };
}

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`[FAIL] ${name}`);
    console.error("  ", err instanceof Error ? err.message : String(err));
  }
}

function runEngine(docsA: TestDoc[], docsB: TestDoc[], nameA = "Corpus A", nameB = "Corpus B") {
  const engine = new BibliumBenchmarkingEngine(docsA as any, docsB as any, nameA, nameB);
  return engine.runBenchmark();
}

function assertFinite(value: number, label: string): void {
  assert.equal(Number.isFinite(value), true, `${label} must be finite, got ${value}`);
}

runTest("Independent datasets: correct effect direction and significance", () => {
  const docsA = Array.from({ length: 25 }, (_, i) =>
    makeDoc({
      id: `a-${i}`,
      title: `Alpha Quantum Modeling ${i}`,
      doi: `10.1000/alpha.${i}`,
      citations: 60 + i * 2,
      country: i % 2 === 0 ? "USA; Germany" : "USA",
      source: i < 10 ? "Nature Alpha" : `Alpha Journal ${i % 5}`,
      keywords: ["quantum", "simulation", "entropy"],
    })
  );
  const docsB = Array.from({ length: 25 }, (_, i) =>
    makeDoc({
      id: `b-${i}`,
      title: `Beta Classical Survey ${i}`,
      doi: `10.1000/beta.${i}`,
      citations: 2 + (i % 6),
      country: "Japan",
      source: i < 10 ? "Beta Core" : `Beta Journal ${i % 5}`,
      keywords: ["survey", "classical", "review"],
    })
  );

  const res = runEngine(docsA, docsB, "Alpha", "Beta");
  assert.equal(res.overlap.isOverlapping, false);
  assert.equal(res.overlap.sharedDocsCount, 0);
  assert.ok(res.statistics.mannWhitneyU.cliffsDelta > 0.5);
  assert.ok(res.statistics.mannWhitneyU.zScore > 0);
  assert.equal(res.statistics.mannWhitneyU.significant, true);
  assert.ok(res.statistics.mannWhitneyU.pValue < 0.05);
  assert.ok(res.statistics.welchTTest.meanDiff > 0);
  assert.equal(res.statistics.welchTTest.significant, true);
  assert.ok(
    res.statistics.welchTTest.meanDiffCi95[0] < res.statistics.welchTTest.meanDiff &&
      res.statistics.welchTTest.meanDiff < res.statistics.welchTTest.meanDiffCi95[1]
  );
  assert.ok(res.statistics.permutationTest.pValue > 0);
  assert.equal(res.statistics.permutationTest.significant, true);

  const rev = runEngine(docsB, docsA, "Beta", "Alpha");
  assert.ok(rev.statistics.mannWhitneyU.cliffsDelta < -0.5);
  assert.ok(rev.statistics.welchTTest.meanDiff < 0);
});

runTest("Overlapping datasets: DOI/Unicode detection and Not estimable guard", () => {
  const docsA: TestDoc[] = [
    makeDoc({ id: "a-1", doi: "https://doi.org/10.1234/TEST.001.", title: "Shared Study One", citations: 40 }),
    makeDoc({ id: "a-2", doi: "", title: "مطالعهٔ مشترک علمی — نسخه ۱", year: 2023, citations: 25 }),
    makeDoc({ id: "a-3", doi: "10.1234/unique.a1", title: "Unique A One", citations: 10 }),
    makeDoc({ id: "a-4", doi: "10.1234/unique.a2", title: "Unique A Two", citations: 15 }),
  ];
  const docsB: TestDoc[] = [
    makeDoc({ id: "b-1", doi: "doi:10.1234/test.001", title: "Different formatting", citations: 40 }),
    makeDoc({ id: "b-2", doi: "", title: "مطالعهٔ مشترک علمی: نسخه ۱!", year: 2023, citations: 25 }),
    makeDoc({ id: "b-3", doi: "10.1234/unique.b1", title: "Unique B One", citations: 5 }),
    makeDoc({ id: "b-4", doi: "10.1234/unique.b2", title: "Unique B Two", citations: 8 }),
  ];

  const res = runEngine(docsA, docsB);
  assert.equal(res.overlap.isOverlapping, true);
  assert.equal(res.overlap.sharedDocsCount, 2);
  assert.equal(res.statistics.mannWhitneyU.significant, false);
  assert.match(res.statistics.mannWhitneyU.interpretation, /Not estimable/i);
  assert.equal(res.statistics.kolmogorovSmirnov.significant, false);
  assert.match(res.statistics.kolmogorovSmirnov.interpretation, /Not estimable/i);
  assert.equal(res.statistics.welchTTest.significant, false);
  assert.match(res.statistics.welchTTest.interpretation, /Not estimable/i);
  assert.equal(res.statistics.chiSquareCollaboration.significant, false);
  assert.match(res.statistics.chiSquareCollaboration.interpretation, /Not estimable/i);
  assert.match(res.executiveSummary, /overlapping/i);
});

runTest("Unequal sample sizes: finite Welch df, CIs, and permutation stability", () => {
  const docsA = [10, 12, 15, 18, 22].map((c, i) =>
    makeDoc({ id: `ua-${i}`, doi: `10.2000/ua.${i}`, citations: c })
  );
  const docsB = Array.from({ length: 30 }, (_, i) =>
    makeDoc({ id: `ub-${i}`, doi: `10.2000/ub.${i}`, citations: 5 + (i % 10) })
  );

  const res = runEngine(docsA, docsB);
  assertFinite(res.statistics.welchTTest.degreesOfFreedom, "Welch df");
  assert.ok(res.statistics.welchTTest.degreesOfFreedom >= 1);
  assertFinite(res.statistics.welchTTest.pValue, "Welch pValue");
  assert.ok(res.statistics.welchTTest.pValue >= 0 && res.statistics.welchTTest.pValue <= 1);
  assert.ok(res.statistics.permutationTest.pValue >= 1 / 1001 && res.statistics.permutationTest.pValue <= 1);
});

runTest("Zero variance: no NaN/Infinity and p = 1 for identical constant citations", () => {
  const docsA = Array.from({ length: 10 }, (_, i) =>
    makeDoc({ id: `za-${i}`, doi: `10.3000/za.${i}`, citations: 7 })
  );
  const docsB = Array.from({ length: 10 }, (_, i) =>
    makeDoc({ id: `zb-${i}`, doi: `10.3000/zb.${i}`, citations: 7 })
  );

  const res = runEngine(docsA, docsB);
  assertFinite(res.statistics.mannWhitneyU.zScore, "MW zScore");
  assertFinite(res.statistics.mannWhitneyU.pValue, "MW pValue");
  assert.equal(res.statistics.mannWhitneyU.cliffsDelta, 0);
  assert.equal(res.statistics.mannWhitneyU.significant, false);
  assertFinite(res.statistics.welchTTest.tStatistic, "Welch tStatistic");
  assertFinite(res.statistics.welchTTest.pValue, "Welch pValue");
  assert.equal(res.statistics.welchTTest.cohensD, 0);
  assert.equal(res.statistics.welchTTest.significant, false);
  assert.equal(res.statistics.kolmogorovSmirnov.dStatistic, 0);
  assert.equal(res.statistics.kolmogorovSmirnov.significant, false);
});

runTest("Missing data: distinguishes missing/invalid values from genuine zero", () => {
  const docsA: TestDoc[] = [
    makeDoc({ id: "ma-1", doi: "10.4000/ma.1", year: null, citations: 0 }),
    makeDoc({ id: "ma-2", doi: "10.4000/ma.2", year: undefined, citations: null }),
    makeDoc({ id: "ma-3", doi: "10.4000/ma.3", year: "", citations: "" }),
    makeDoc({ id: "ma-4", doi: "10.4000/ma.4", year: 1850, citations: -5 }),
  ];
  const docsB: TestDoc[] = [
    makeDoc({ id: "mb-1", doi: "10.4000/mb.1", year: 2021, citations: 10 }),
    makeDoc({ id: "mb-2", doi: "10.4000/mb.2", year: 2023, citations: 20 }),
  ];

  const res = runEngine(docsA, docsB);
  assert.equal(res.corpusA.timespan, "Unavailable");
  assert.match(res.corpusB.timespan, /^2021.+2023$/);
  assert.equal(res.yearlyTrends.some((t) => t.year === 2022 && t.docsA > 0), false);
  assert.ok(res.statistics.distributionA.mean === 0);
});

runTest("Reproducibility: identical results across consecutive runs", () => {
  const docsA = Array.from({ length: 15 }, (_, i) =>
    makeDoc({ id: `ra-${i}`, doi: `10.5000/ra.${i}`, citations: i * 3 + 1 })
  );
  const docsB = Array.from({ length: 15 }, (_, i) =>
    makeDoc({ id: `rb-${i}`, doi: `10.5000/rb.${i}`, citations: i * 2 + 4 })
  );

  const run1 = runEngine(docsA, docsB);
  const run2 = runEngine(docsA, docsB);
  assert.deepEqual(run1.statistics.permutationTest, run2.statistics.permutationTest);
  assert.deepEqual(run1.statistics.mannWhitneyU, run2.statistics.mannWhitneyU);
  assert.deepEqual(run1.statistics.welchTTest, run2.statistics.welchTTest);
});

runTest("Contingency 2x2: Fisher's exact and Haldane-Anscombe OR CI on zero cells", () => {
  const docsA = [
    makeDoc({ id: "fa-1", doi: "10.6000/fa.1", country: "USA; UK", citations: 50 }),
    makeDoc({ id: "fa-2", doi: "10.6000/fa.2", country: "USA; France", citations: 45 }),
    makeDoc({ id: "fa-3", doi: "10.6000/fa.3", country: "USA; Canada", citations: 40 }),
    makeDoc({ id: "fa-4", doi: "10.6000/fa.4", country: "USA; Germany", citations: 35 }),
  ];
  const docsB = [
    makeDoc({ id: "fb-1", doi: "10.6000/fb.1", country: "Japan", citations: 2 }),
    makeDoc({ id: "fb-2", doi: "10.6000/fb.2", country: "Japan", citations: 3 }),
    makeDoc({ id: "fb-3", doi: "10.6000/fb.3", country: "Japan", citations: 4 }),
    makeDoc({ id: "fb-4", doi: "10.6000/fb.4", country: "Japan", citations: 1 }),
  ];

  const res = runEngine(docsA, docsB);
  const collab = res.statistics.chiSquareCollaboration;
  assert.match(collab.interpretation, /Fisher/i);
  assertFinite(collab.oddsRatio, "Odds ratio with zero cells");
  assert.ok(collab.oddsRatio > 0);
  assertFinite(collab.oddsRatioCi95[0], "OR CI low");
  assertFinite(collab.oddsRatioCi95[1], "OR CI high");
});

runTest("Metric labels: renamed radar dimensions and finite Bradford k", () => {
  const docsA = Array.from({ length: 12 }, (_, i) =>
    makeDoc({
      id: `ba-${i}`,
      doi: `10.7000/ba.${i}`,
      source: i < 4 ? "Core Journal" : `Peripheral ${i}`,
      citations: 0,
    })
  );
  const docsB = Array.from({ length: 12 }, (_, i) =>
    makeDoc({
      id: `bb-${i}`,
      doi: `10.7000/bb.${i}`,
      source: i < 4 ? "Core B" : `Peripheral B ${i}`,
      citations: 5,
    })
  );

  const res = runEngine(docsA, docsB);
  const dimNames = res.radarScores.map((d) => d.dimension);
  assert.equal(dimNames.includes("Mean Citations per Doc"), true);
  assert.equal(dimNames.includes("Mean Authors per Paper"), true);
  assert.equal(dimNames.includes("Citation Velocity"), false);
  assert.equal(dimNames.includes("Co-authorship Density"), false);
  assertFinite(res.corpusA.bradfordK, "Bradford k");
  assert.equal(res.corpusA.top10PctCitations, 0);
});

console.log(`\n=== Validation Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}


