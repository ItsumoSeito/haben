import {
  betraegeAusPositionen,
  formatDecimal,
  parseEuro,
  PRIVATENTNAHME,
  restLautBeleg,
  taxOf,
  type BasisPoints,
  type Cents,
  type ExpenseCategory,
} from "@haben/core";
import { bruttoZerlegen } from "../../../lib/betragszeile.ts";

/*
 * Positionen des Belegformulars (#1975, docs/adr/belege-positionen.md): je Zeile Kategorie, Beschreibung, Betrag und
 * Satz. Der Betrag steht wahlweise brutto oder netto im Feld; gespeichert wird das Netto in Belegwährung, die Beträge je
 * Satz rechnet der Server daraus (betraegeAusPositionen). Die Steuer je Satz bleibt auf den Wert laut Beleg korrigierbar.
 */

/** Wie die Beträge der Positionen im Feld stehen; bei § 13b und Erwerb immer netto, gezahlt wird ohne Steuer */
export type Basis = "brutto" | "netto";

export interface PositionState {
  key: number;
  category: ExpenseCategory | "";
  /** Eigenes Sachkonto (#270); leer = das Konto der Kategorie */
  ownAccountId: string;
  /** Kostenstellen KOST1 und KOST2 (#313); leer = ohne */
  kost1Id: string;
  kost2Id: string;
  description: string;
  taxRate: BasisPoints;
  /** Text im Betragsfeld, brutto oder netto nach der Basis */
  betrag: string;
  /**
   * Netto in Belegwährung; null, solange der Betrag nicht lesbar ist. Gespeicherte Positionen behalten ihr Netto, bis der
   * Betrag oder der Satz sich ändert: Aus dem Brutto zurückgerechnet käme sonst ein Cent anders heraus.
   */
  net: Cents | null;
  /** Nur an einem Privatanteil: Schlüssel der Position, von der er abgeht */
  parentKey: number | null;
  /** Nur an einem vom Brutto abgespaltenen Privatanteil in Euro: seine Steuer; sonst verteilt der Server nach Netto */
  tax: Cents | null;
}

let nextKey = 1;

export function nextPositionKey(): number {
  return nextKey++;
}

/** Ein Privatanteil hängt an der Position davor und wandert mit ihr */
export const istAnteil = (p: Pick<PositionState, "parentKey" | "category">) => p.parentKey !== null || p.category === PRIVATENTNAHME;

/** Netto eines eingegebenen Betrags; brutto zerlegt wie die Betragszeilen (bruttoZerlegen) */
export function nettoAus(betrag: Cents, taxRate: BasisPoints, basis: Basis): Cents {
  return basis === "netto" ? betrag : bruttoZerlegen(betrag, taxRate).net;
}

/** Text fürs Betragsfeld aus dem Netto; brutto mit der Steuer, die der Satz darauf rechnet */
export function betragText(net: Cents, taxRate: BasisPoints, basis: Basis): string {
  return formatDecimal(basis === "netto" ? net : net + taxOf(net, taxRate));
}

/** Liest den Betragstext; leer ist 0, unlesbar null */
function lies(text: string): Cents | null {
  return parseEuro(text.trim() || "0");
}

/** Gespeicherte Positionen fürs Formular; `fremd`: Netto laut Beleg statt Euro */
export function positionenAusDetail(
  positionen: readonly {
    category: string | null;
    ownAccountId: string | null;
    kost1Id?: string | null;
    kost2Id?: string | null;
    description: string;
    taxRate: BasisPoints;
    net: Cents;
    tax: Cents;
    originalNet: Cents | null;
    parentId?: number | null;
  }[],
  fremd: boolean,
  basis: Basis,
): PositionState[] {
  const keys = positionen.map(() => nextPositionKey());
  return positionen.map((p, i) => {
    const net = fremd ? (p.originalNet ?? 0) : p.net;
    // In Euro steht das Brutto, wie es gebucht ist (Netto und Anteil an der Steuer des Satzes), sonst wie der Satz rechnet
    const betrag = basis === "brutto" && !fremd ? formatDecimal(p.net + p.tax) : betragText(net, p.taxRate, basis);
    const parentKey = p.parentId ? (keys[p.parentId - 1] ?? null) : null;
    return {
      key: keys[i]!,
      category: (p.category ?? "") as ExpenseCategory | "",
      ownAccountId: p.ownAccountId ?? "",
      kost1Id: p.kost1Id ?? "",
      kost2Id: p.kost2Id ?? "",
      description: p.description,
      taxRate: p.taxRate,
      betrag,
      net,
      parentKey,
      // Die eigene Steuer eines abgespaltenen Anteils geht mit, solange er sich nicht ändert
      tax: !fremd && p.category === PRIVATENTNAHME && parentKey !== null ? p.tax : null,
    };
  });
}

/** Eine Position nach einer Eingabe: Betrag oder Satz rechnen das Netto neu, dann fällt eine eigene Steuer weg */
export function aenderePosition(p: PositionState, patch: Partial<Omit<PositionState, "key">>, basis: Basis): PositionState {
  const next = { ...p, ...patch };
  const betragGeaendert = patch.betrag !== undefined && patch.betrag !== p.betrag;
  // Brutto bleibt beim Wechsel des Satzes stehen, das Netto folgt; netto bleibt das Netto
  const satzGeaendert = patch.taxRate !== undefined && patch.taxRate !== p.taxRate && basis === "brutto";
  if (!betragGeaendert && !satzGeaendert) return next;
  const gelesen = lies(next.betrag);
  return { ...next, net: gelesen === null ? null : nettoAus(gelesen, next.taxRate, basis), tax: null };
}

/** Brutto ↔ netto: die Texte neu aus dem Netto, das Netto bleibt */
export function wechsleBasis(positionen: PositionState[], basis: Basis): PositionState[] {
  return positionen.map((p) => (p.net === null ? p : { ...p, betrag: betragText(p.net, p.taxRate, basis) }));
}

/** Leere Position; Kategorie, Konto, Kostenstellen und Satz der letzten Position, die kein Privatanteil ist */
export function neuePosition(positionen: readonly PositionState[], satz: BasisPoints, betrag = ""): PositionState {
  const vorige = positionen.findLast((p) => !istAnteil(p));
  return {
    key: nextPositionKey(),
    category: vorige?.category ?? "",
    ownAccountId: vorige?.ownAccountId ?? "",
    kost1Id: vorige?.kost1Id ?? "",
    kost2Id: vorige?.kost2Id ?? "",
    description: "",
    taxRate: vorige?.taxRate ?? satz,
    betrag,
    net: lies(betrag) ?? 0,
    parentKey: null,
    tax: null,
  };
}

/**
 * Position für den Rest zum Gesamt laut Beleg, wie eine neue Position. Der Rest ist ein Brutto; davon ist Netto, was die
 * Steuer nicht schon deckt: Steht die Steuer des Satzes laut Beleg fest (`steuerFest`) oder schuldet man sie selbst
 * (§ 13b, Erwerb, gezahlt wird netto), ist der ganze Rest Netto, sonst teilt Haben ihn in Netto und Steuer auf
 */
export function restPosition(
  positionen: readonly PositionState[],
  satz: BasisPoints,
  rest: Cents,
  basis: Basis,
  ohneSteuer: (taxRate: BasisPoints) => boolean,
): PositionState {
  const neu = neuePosition(positionen, satz);
  const fest = ohneSteuer(neu.taxRate);
  const net = fest ? rest : bruttoZerlegen(rest, neu.taxRate).net;
  // Brutto steht der Rest selbst im Feld; die Steuer der Position ist dann Brutto minus Netto (saetzeDerPositionen)
  return { ...neu, net, betrag: formatDecimal(basis === "brutto" ? rest : net) };
}

/**
 * Eine Position ohne Betrag und Beschreibung zählt nicht: nicht gespeichert, nicht gerechnet. Die Kategorie allein reicht
 * nicht, die übernimmt eine neue Zeile von der vorigen.
 */
const leer = (p: PositionState) => p.description.trim() === "" && p.betrag.trim() === "";

/** Die Positionen, die zählen */
export const gefuellt = (positionen: readonly PositionState[]) => positionen.filter((p) => !leer(p));

/** Sind alle Beträge lesbar? */
export const lesbar = (positionen: readonly PositionState[]) => positionen.every((p) => p.net !== null);

/** Steuer laut Beleg je Satz als Text; leer = wie der Satz aus dem Netto rechnet */
export type SteuerLautBeleg = Record<number, string>;

/**
 * Beträge je Satz aus den Positionen in Belegwährung: Netto summiert, Steuer laut Beleg, wo sie eingetragen ist, sonst
 * gerechnet. Brutto eingegeben ist das die Summe aus Brutto minus Netto, so ergeben 119,00 € zu 7 % auch 119,00 € (111,21 €
 * und 7,79 €, nicht die 7,78 € aus dem Netto); netto eingegeben die Steuer aus dem Netto des Satzes. null, solange ein Betrag
 * nicht lesbar ist.
 */
export function saetzeDerPositionen(
  positionen: readonly PositionState[],
  steuer: SteuerLautBeleg,
  basis: Basis,
): { taxRate: BasisPoints; net: Cents; tax: Cents; berechnet: Cents }[] | null {
  const zaehlen = gefuellt(positionen);
  if (!lesbar(zaehlen)) return null;
  const brutto = basis === "brutto" ? zaehlen.map((p) => lies(p.betrag)) : null;
  if (brutto?.some((b) => b === null)) return null;
  return betraegeAusPositionen(zaehlen.map((p) => ({ taxRate: p.taxRate, net: p.net! }))).map((s) => {
    const berechnet = brutto ? zaehlen.reduce((summe, p, i) => (p.taxRate === s.taxRate ? summe + brutto[i]! - p.net! : summe), 0) : taxOf(s.net, s.taxRate);
    const text = steuer[s.taxRate]?.trim();
    const korrektur = text ? parseEuro(text) : null;
    return { ...s, tax: korrektur ?? berechnet, berechnet };
  });
}

/** Rest zum Gesamt laut Beleg; null ohne Gesamt oder solange etwas nicht lesbar ist */
export function restZumBeleg(saetze: readonly { net: Cents; tax: Cents }[] | null, gesamtText: string, steuerSelbstBerechnet: boolean): Cents | null {
  const gesamt = gesamtLautBeleg(gesamtText);
  if (saetze === null || gesamt === null || gesamt === undefined) return null;
  return restLautBeleg(gesamt, saetze, steuerSelbstBerechnet);
}

/** Gesamt laut Beleg aus dem Feld: null = leer (kein Abgleich), undefined = unlesbar */
export function gesamtLautBeleg(text: string): Cents | null | undefined {
  if (!text.trim()) return null;
  return parseEuro(text) ?? undefined;
}

/** Was saveDocument als `positions` bekommt; `parentId` ist der Platz (ab 1) der Ausgangsposition in derselben Liste */
export function positionenFuerSpeichern(positionen: readonly PositionState[]) {
  const zaehlen = gefuellt(positionen);
  const platz = new Map(zaehlen.map((p, i) => [p.key, i + 1]));
  return zaehlen.map((p) => ({
    category: (p.category || null) as ExpenseCategory | null,
    ownAccountId: p.ownAccountId || null,
    kost1Id: p.kost1Id || null,
    kost2Id: p.kost2Id || null,
    taxRate: p.taxRate,
    net: p.net ?? 0,
    tax: p.tax,
    description: p.description.trim(),
    parentId: p.parentKey === null ? null : (platz.get(p.parentKey) ?? null),
  }));
}
