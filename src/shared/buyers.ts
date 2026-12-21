// Reading a procuring entity from how it is written on a bid. Bids often carry the acronym only, so a short
// table of well-known Ugandan public bodies gives the full name; anything else is read from its words.
// People can always set the kind and the short name themselves on the Buyers page.

export type BuyerKind = 'ministry' | 'agency' | 'local' | 'institution' | 'other';

export const KNOWN_BODIES: Record<string, string> = {
  MEMD: 'Ministry of Energy and Mineral Development',
  MOWT: 'Ministry of Works and Transport',
  MAAIF: 'Ministry of Agriculture, Animal Industry and Fisheries',
  MOH: 'Ministry of Health',
  MOES: 'Ministry of Education and Sports',
  MOFPED: 'Ministry of Finance, Planning and Economic Development',
  MOLG: 'Ministry of Local Government',
  MWE: 'Ministry of Water and Environment',
  OPM: 'Office of the Prime Minister',
  UEDCL: 'Uganda Electricity Distribution Company Limited',
  UETCL: 'Uganda Electricity Transmission Company Limited',
  UEGCL: 'Uganda Electricity Generation Company Limited',
  NWSC: 'National Water and Sewerage Corporation',
  NDA: 'National Drug Authority',
  NMS: 'National Medical Stores',
  UNRA: 'Uganda National Roads Authority',
  URA: 'Uganda Revenue Authority',
  KCCA: 'Kampala Capital City Authority',
  REA: 'Rural Electrification Agency',
  ERA: 'Electricity Regulatory Authority',
  NEMA: 'National Environment Management Authority',
  UBOS: 'Uganda Bureau of Statistics',
  PPDA: 'Public Procurement and Disposal of Public Assets Authority',
  UPF: 'Uganda Police Force',
  UPDF: "Uganda People's Defence Forces",
};

/** The acronym a buyer is written as, when the whole name is one (MEMD, MoWT, NITA-U). */
export const acronymOf = (name: string) => (/^[A-Za-z][A-Za-z&-]{1,9}$/.test(name.trim()) && /[A-Z].*[A-Z]/.test(name) ? name.trim() : null);
export const fullNameOf = (name: string) => { const a = acronymOf(name); return a ? KNOWN_BODIES[a.toUpperCase()] ?? null : null; };

export function guessKind(name: string): BuyerKind {
  const n = fullNameOf(name) ?? name;
  if (/\bministry\b/i.test(n) || /^Mo[A-Z]/.test(name.trim())) return 'ministry';
  if (/\b(district|city|municipal(ity)?|town council|sub-?county|kampala capital city|local government)\b/i.test(n)) return 'local';
  if (/\b(university|college|school|hospital|institute of|polytechnic|referral)\b/i.test(n)) return 'institution';
  if (/\b(authority|agency|commission|bureau|board|council|fund|directorate|office of|corporation|company limited|medical stores|bank of uganda|parliament|judiciary|police|prisons|forces|service)\b/i.test(n)) return 'agency';
  return 'other';
}
