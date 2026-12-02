import type { BasisPoints, Cents } from "@haben/core";

/*
 * Was die Auslesung (KI, ZUGFeRD, XRechnung) als Werte „laut Beleg“ gelesen hat (#1975): das Gesamt und die Steuer je Satz,
 * in Belegwährung. Haben hält sie in `documents.extraction` fest, damit das Formular ein Feld markiert, solange darin noch
 * der ausgelesene Wert steht, auch nach dem Speichern. Nur Zahlen, keine Rohdaten; eine neue Auslesung ersetzt sie.
 */

export const LAUT_BELEG = "lautBeleg";

export interface AusgelesenLautBeleg {
  gesamt: Cents | null;
  /** Steuer je Satz in Basispunkten */
  steuer: Record<number, Cents>;
}

/** Für `documents.extraction` aus den ausgelesenen Belegfeldern */
export function lautBelegAus(felder: { amounts: readonly { taxRate: BasisPoints; tax: Cents }[]; statedGross?: Cents | null }): AusgelesenLautBeleg {
  return { gesamt: felder.statedGross ?? null, steuer: Object.fromEntries(felder.amounts.map((a) => [a.taxRate, a.tax])) };
}

/** Aus `documents.extraction` gelesen; null bei Belegen ohne Auslesung oder aus der Zeit davor */
export function lautBelegGelesen(extraction: Record<string, unknown> | null): AusgelesenLautBeleg | null {
  const wert = extraction?.[LAUT_BELEG];
  if (!wert || typeof wert !== "object") return null;
  const { gesamt, steuer } = wert as { gesamt?: unknown; steuer?: unknown };
  if (!(gesamt === null || Number.isInteger(gesamt)) || !steuer || typeof steuer !== "object") return null;
  const saetze = Object.entries(steuer as Record<string, unknown>).filter(([satz, tax]) => Number.isInteger(Number(satz)) && Number.isInteger(tax));
  return { gesamt: gesamt as Cents | null, steuer: Object.fromEntries(saetze.map(([satz, tax]) => [Number(satz), tax as Cents])) };
}
