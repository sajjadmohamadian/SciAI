// Shared single source of truth for Frontend (NetworkStudio) & Backend (network_engine)

export type SharedNetworkCategory =
  | "citation_documents"
  | "citation_authors"
  | "citation_institutions"
  | "citation_countries"
  | "co_citation_references"
  | "co_citation_authors"
  | "co_citation_institutions"
  | "co_citation_countries"
  | "coupling_documents"
  | "coupling_authors"
  | "coupling_institutions"
  | "coupling_countries"
  | "co_authorship_authors"
  | "co_authorship_institutions"
  | "co_authorship_countries"
  | "co_occurrence_keywords";

export interface NetworkTypologyItem {
  id: SharedNetworkCategory;
  label: string;
  group: string;
  shortLabel: string;
}

export const NETWORK_TYPOLOGIES: NetworkTypologyItem[] = [
  { id: "citation_documents", label: "Direct Citation (Documents)", group: "1. Direct Citation Networks (4 Levels)", shortLabel: "Direct Citation (Documents)" },
  { id: "citation_authors", label: "Direct Citation (Authors)", group: "1. Direct Citation Networks (4 Levels)", shortLabel: "Direct Citation (Authors)" },
  { id: "citation_institutions", label: "Direct Citation (Universities / Institutions)", group: "1. Direct Citation Networks (4 Levels)", shortLabel: "Direct Citation (Institutions)" },
  { id: "citation_countries", label: "Direct Citation (Countries)", group: "1. Direct Citation Networks (4 Levels)", shortLabel: "Direct Citation (Countries)" },

  { id: "co_citation_references", label: "Co-Citation (Cited References)", group: "2. Co-Citation Analysis", shortLabel: "Co-Citation (Cited References)" },
  { id: "co_citation_authors", label: "Co-Citation (Cited Authors)", group: "2. Co-Citation Analysis", shortLabel: "Co-Citation (Cited Authors)" },
  { id: "co_citation_institutions", label: "Co-Citation (Cited Institutions)", group: "2. Co-Citation Analysis", shortLabel: "Co-Citation (Cited Institutions)" },
  { id: "co_citation_countries", label: "Co-Citation (Cited Countries)", group: "2. Co-Citation Analysis", shortLabel: "Co-Citation (Cited Countries)" },

  { id: "coupling_documents", label: "Bibliographic Coupling (Documents)", group: "3. Bibliographic Coupling", shortLabel: "Bibliographic Coupling (Documents)" },
  { id: "coupling_authors", label: "Bibliographic Coupling (Authors)", group: "3. Bibliographic Coupling", shortLabel: "Bibliographic Coupling (Authors)" },
  { id: "coupling_institutions", label: "Bibliographic Coupling (Institutions)", group: "3. Bibliographic Coupling", shortLabel: "Bibliographic Coupling (Institutions)" },
  { id: "coupling_countries", label: "Bibliographic Coupling (Countries)", group: "3. Bibliographic Coupling", shortLabel: "Bibliographic Coupling (Countries)" },

  { id: "co_authorship_authors", label: "Co-authorship (Authors)", group: "4. Co-Authorship Collaboration", shortLabel: "Co-authorship (Authors)" },
  { id: "co_authorship_institutions", label: "Co-authorship (Institutions)", group: "4. Co-Authorship Collaboration", shortLabel: "Co-authorship (Institutions)" },
  { id: "co_authorship_countries", label: "Co-authorship (Countries)", group: "4. Co-Authorship Collaboration", shortLabel: "Co-authorship (Countries)" },

  { id: "co_occurrence_keywords", label: "Keyword Co-occurrence (Descriptor Map)", group: "5. Thematic Term Co-occurrence", shortLabel: "Keyword Co-occurrence" },
];

export const NETWORK_TYPOLOGY_GROUPS: Array<{ group: string; items: NetworkTypologyItem[] }> = Array.from(
  NETWORK_TYPOLOGIES.reduce((map, item) => {
    const list = map.get(item.group) || [];
    list.push(item);
    map.set(item.group, list);
    return map;
  }, new Map<string, NetworkTypologyItem[]>())
).map(([group, items]) => ({ group, items }));

const COUNTRY_PATTERNS: Array<[RegExp, string]> = [
  [/\b(usa|united states|u\.s\.a\.)\b/i, "USA"],
  [/\b(peoples r china|p\.r\. china|china|prc)\b/i, "China"],
  [/\b(united kingdom|england|scotland|wales|northern ireland|uk)\b/i, "UK"],
  [/\bgermany\b/i, "Germany"],
  [/\biran\b/i, "Iran"],
  [/\bcanada\b/i, "Canada"],
  [/\bfrance\b/i, "France"],
  [/\bjapan\b/i, "Japan"],
  [/\baustralia\b/i, "Australia"],
  [/\bitaly\b/i, "Italy"],
  [/\bspain\b/i, "Spain"],
  [/\bindia\b/i, "India"],
  [/\bnetherlands\b/i, "Netherlands"],
  [/\bbrazil\b/i, "Brazil"],
  [/\b(south korea|korea)\b/i, "South Korea"],
  [/\bswitzerland\b/i, "Switzerland"],
  [/\bsweden\b/i, "Sweden"],
  [/\b(turkey|turkiye)\b/i, "Turkey"],
  [/\brussia\b/i, "Russia"],
  [/\bpoland\b/i, "Poland"],
  [/\bbelgium\b/i, "Belgium"],
  [/\btaiwan\b/i, "Taiwan"],
  [/\baustria\b/i, "Austria"],
  [/\bdenmark\b/i, "Denmark"],
  [/\bnorway\b/i, "Norway"],
  [/\bportugal\b/i, "Portugal"],
  [/\bfinland\b/i, "Finland"],
  [/\bsingapore\b/i, "Singapore"],
  [/\bisrael\b/i, "Israel"],
  [/\bgreece\b/i, "Greece"],
  [/\bireland\b/i, "Ireland"],
  [/\bnew zealand\b/i, "New Zealand"],
  [/\bmalaysia\b/i, "Malaysia"],
  [/\bsaudi arabia\b/i, "Saudi Arabia"],
  [/\begypt\b/i, "Egypt"],
  [/\bpakistan\b/i, "Pakistan"],
  [/\bmexico\b/i, "Mexico"],
  [/\bsouth africa\b/i, "South Africa"],
  [/\bhong kong\b/i, "Hong Kong"],
  [/\bczech\b/i, "Czech Republic"],
  [/\bhungary\b/i, "Hungary"],
  [/\bromania\b/i, "Romania"],
  [/\bcolombia\b/i, "Colombia"],
  [/\bchile\b/i, "Chile"],
  [/\bargentina\b/i, "Argentina"],
  [/\bthailand\b/i, "Thailand"],
  [/\bindonesia\b/i, "Indonesia"],
  [/\bvietnam\b/i, "Vietnam"],
];

const ISO_COUNTRY_MAP: Record<string, string> = {
  US: "USA", CN: "China", GB: "UK", DE: "Germany", IR: "Iran", CA: "Canada",
  FR: "France", JP: "Japan", AU: "Australia", IT: "Italy", ES: "Spain", IN: "India",
  NL: "Netherlands", BR: "Brazil", KR: "South Korea", CH: "Switzerland", SE: "Sweden",
  TR: "Turkey", RU: "Russia", PL: "Poland", BE: "Belgium", TW: "Taiwan", AT: "Austria",
  DK: "Denmark", NO: "Norway", PT: "Portugal", FI: "Finland", SG: "Singapore", IL: "Israel",
};

export function extractAllCountriesFromText(raw: unknown): string[] {
  if (!raw) return [];
  const text = Array.isArray(raw) ? raw.join(" ; ") : String(raw);
  const found = new Set<string>();
  for (const [rx, label] of COUNTRY_PATTERNS) {
    if (rx.test(text)) found.add(label);
  }
  const parts = Array.isArray(raw) ? raw : String(raw).split(/[;,]/);
  for (const part of parts) {
    const token = String(part || "").trim().replace(/[.)]+$/, "").toUpperCase();
    if (ISO_COUNTRY_MAP[token]) found.add(ISO_COUNTRY_MAP[token]);
  }
  return Array.from(found);
}

export function extractDocumentCountries(doc: any): string[] {
  if (!doc) return [];
  const sources: unknown[] = [
    ...(Array.isArray(doc.countries) ? doc.countries : doc.countries ? [doc.countries] : []),
    ...(Array.isArray(doc.affiliations) ? doc.affiliations : doc.affiliations ? [doc.affiliations] : []),
    ...(Array.isArray(doc.C1) ? doc.C1 : doc.C1 ? [doc.C1] : []),
    ...(doc.country ? [doc.country] : []),
  ];
  return extractAllCountriesFromText(sources);
}
