import { formatDecimal, formatExchangeRate, taxOf, type AssetKind, type AssetMethod, type BasisPoints, type SelfAssessedTax } from "@haben/core";
import { useState } from "react";
import { formatVorsteuerAnteil } from "../../../components/VorsteuerAnteil.tsx";
import { inWeitereAngaben } from "../../../components/WeitereAngaben.tsx";
import { confirmedRateOnLoad, taxRateDate } from "../../../lib/tax-rate-field.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import { type Basis, neuePosition, type PositionState, positionenAusDetail, type SteuerLautBeleg } from "./-beleg-positionen.ts";

// Eingabestand des Belegformulars: Felder und Positionen (useDocumentForm in -beleg-zustand.ts)

/** Lieferant, Daten, Zahlung, Notiz und Anlage, vorbelegt mit dem gespeicherten Stand */
function useBelegdatenFields(doc: Detail["document"]) {
  const [supplierName, setSupplierName] = useState(doc.supplierName);
  const [supplierUstId, setSupplierUstId] = useState(doc.supplierUstId);
  const [supplierContactId, setSupplierContactId] = useState<string | null>(doc.supplierContactId);
  /** Getippter Name, wenn der Dialog für einen neuen Lieferanten offen ist; null = geschlossen */
  const [newSupplierName, setNewSupplierName] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState(doc.invoiceNumber);
  const [documentDate, setDocumentDate] = useState(doc.documentDate ?? "");
  const [dueDate, setDueDate] = useState(doc.dueDate ?? "");
  // Leistungszeitraum (#693): worauf sich die Leistung bezieht, nicht wann die Rechnung kam
  const [serviceFrom, setServiceFrom] = useState(doc.serviceFrom ?? "");
  const [serviceTo, setServiceTo] = useState(doc.serviceTo ?? "");
  const [payment, setPayment] = useState(doc.payment);
  // Angaben zur Anlage bei Kategorie „anlage“; Vorschläge laut AfA-Tabelle
  const [assetName, setAssetName] = useState(doc.asset?.name ?? "");
  const [assetKind, setAssetKind] = useState<AssetKind>(doc.asset?.kind ?? "edv");
  const [assetMethod, setAssetMethod] = useState<AssetMethod>(doc.asset?.method ?? "digital");
  const [assetYears, setAssetYears] = useState(doc.asset?.usefulLifeMonths ? String(doc.asset.usefulLifeMonths / 12) : "");
  const [note, setNote] = useState(doc.note);
  return {
    supplierName,
    setSupplierName,
    supplierUstId,
    setSupplierUstId,
    supplierContactId,
    setSupplierContactId,
    newSupplierName,
    setNewSupplierName,
    invoiceNumber,
    setInvoiceNumber,
    documentDate,
    setDocumentDate,
    dueDate,
    setDueDate,
    serviceFrom,
    setServiceFrom,
    serviceTo,
    setServiceTo,
    payment,
    setPayment,
    assetName,
    setAssetName,
    assetKind,
    setAssetKind,
    assetMethod,
    setAssetMethod,
    assetYears,
    setAssetYears,
    note,
    setNote,
  };
}

/** Vorsteuer, § 13b und Währung; dazu, ob „Weitere Angaben“ offen stehen */
function useSteuerFields(doc: Detail["document"], issues: Detail["issues"], rates: readonly BasisPoints[], anteilWeichtAb: boolean) {
  // Leer = Firmenvorgabe, sonst wirtschaftlich zugeordneter Anteil mit bis zu zwei Nachkommastellen.
  const [vorsteuerAnteil, setVorsteuerAnteil] = useState(formatVorsteuerAnteil(doc.vorsteuerAnteil));
  // Gutschrift erstattet bereits Bezahltes (#786): die Vorsteuerminderung wartet auf den Ausgleich
  const [erstattetBezahltes, setErstattetBezahltes] = useState(doc.erstattetBezahltes);
  // Der eigene Satz, für den der Haken „Durchschnittssatz eines Land- oder Forstwirts“ (§ 24 UStG, #696) gesetzt ist; ein
  // anderer eigener Satz danach braucht einen neuen (averageRateConfirmed)
  const [confirmedRate, setConfirmedRate] = useState<BasisPoints | null>(() =>
    confirmedRateOnLoad(
      doc.averageTaxRateApplies,
      rates,
      taxRateDate({ documentDate: doc.documentDate ?? "", serviceFrom: doc.serviceFrom ?? "", serviceTo: doc.serviceTo ?? "" }),
    ),
  );
  const [reverseCharge, setReverseCharge] = useState<SelfAssessedTax | null>(doc.reverseCharge ?? null);
  // Teilleistungen je Monat bei § 13b mit EU-Leistung (#2182); geschickt wird es nur, wo es gilt (teilleistungenWaehlbar)
  const [teilleistungen13b, setTeilleistungen13b] = useState(doc.teilleistungen13b);
  const [currency, setCurrency] = useState(doc.currency);
  const [exchangeRate, setExchangeRate] = useState(doc.exchangeRate ? formatExchangeRate(doc.exchangeRate) : "");
  const [exchangeRateDate, setExchangeRateDate] = useState(doc.exchangeRateSource === "ust" ? "" : (doc.exchangeRateDate ?? ""));
  // Der übernommene USt-Kurs beim Öffnen: steht er unverändert im Feld, schickt das Formular keinen Kurs (#2138)
  const [exchangeRateGeladen] = useState(doc.exchangeRateSource === "ust" ? doc.exchangeRate : null);
  // „Weitere Angaben“ stehen offen, wo sie gebraucht werden: bei Fremdwährung (Kurs) und wenn ein Hinweis „Vor dem Buchen“ an
  // einem Feld darin liegt, etwa an der USt-IdNr. beim Erwerb
  // Dazu bei anteiligem Vorsteuerabzug: Gilt laut Firmendaten keiner (ohne Vorsteuerabzug) oder steht am Beleg ein eigener
  // Anteil, steht das Feld offen; sonst braucht es fast niemand (#433)
  const [weitereOffen, setWeitereOffen] = useState(() => doc.currency !== "EUR" || issues.some((issue) => inWeitereAngaben(issue.feld)) || anteilWeichtAb);
  return {
    vorsteuerAnteil,
    setVorsteuerAnteil,
    erstattetBezahltes,
    setErstattetBezahltes,
    confirmedRate,
    setConfirmedRate,
    reverseCharge,
    setReverseCharge,
    teilleistungen13b,
    setTeilleistungen13b,
    currency,
    setCurrency,
    exchangeRate,
    setExchangeRate,
    exchangeRateDate,
    setExchangeRateDate,
    exchangeRateGeladen,
    weitereOffen,
    setWeitereOffen,
  };
}

/** Die Felder des Belegs außer den Positionen */
export function useDocumentFields(doc: Detail["document"], issues: Detail["issues"], rates: readonly BasisPoints[], anteilWeichtAb = false) {
  return { ...useBelegdatenFields(doc), ...useSteuerFields(doc, issues, rates, anteilWeichtAb) };
}

export type DocumentFields = ReturnType<typeof useDocumentFields>;

/**
 * Positionen, Basis der Beträge, Steuer und Vorsteueranteil je Satz, Gesamt laut Beleg und ob etwas ungespeichert ist.
 * Bei § 13b und Erwerb stehen die Beträge netto, gezahlt wird ohne Steuer; sonst brutto wie auf dem Beleg.
 */
export function useDocumentRows(data: Detail, calculateInitialTax: boolean) {
  const { document: doc, amounts } = data;
  const fremd = doc.currency !== "EUR";
  const [basis, setBasis] = useState<Basis>(doc.reverseCharge ? "netto" : "brutto");
  const [positionen, setPositionen] = useState<PositionState[]>(() => {
    const geladen = positionenAusDetail(data.positionen, fremd, basis);
    return geladen.length > 0 ? geladen : [neuePosition([], 1900)];
  });
  // Steuer laut Beleg je Satz: ausgelesen (KI, E-Rechnung) steht sie da, wie sie auf dem Beleg steht; von Hand erfasst nur,
  // wo sie von der gerechneten abweicht, sonst folgt sie dem Netto der Positionen. Bei § 13b rechnet Haben sie immer
  const ausBeleg = doc.extractedBy !== null && doc.extractedBy !== "manuell";
  const [steuerLautBeleg, setSteuerLautBeleg] = useState<SteuerLautBeleg>(() =>
    Object.fromEntries(
      amounts.flatMap((a) => {
        const net = fremd ? (a.originalNet ?? 0) : a.net;
        const tax = fremd ? (a.originalTax ?? 0) : a.tax;
        return !doc.reverseCharge && (ausBeleg || tax !== taxOf(net, a.taxRate)) ? [[a.taxRate, formatDecimal(tax)]] : [];
      }),
    ),
  );
  // Vorsteueranteil je Satz (§ 15 Abs. 4 UStG); leer erbt den Anteil des Belegs
  const [vorsteuerAnteile, setVorsteuerAnteile] = useState<Record<number, string>>(() =>
    Object.fromEntries(amounts.map((a) => [a.taxRate, formatVorsteuerAnteil(a.vorsteuerAnteil)])),
  );
  // Gesamt laut Beleg (#1975), nur zum Abgleich; leer = kein Abgleich
  const [gesamt, setGesamt] = useState(doc.statedGross === null ? "" : formatDecimal(doc.statedGross));
  // Altbestand mit § 13b: Die frühere Maske ließ die selbst geschuldete Steuer von Hand ändern; Haben rechnet sie neu, und
  // der Beleg gilt als geändert, damit auch „Buchen“ sie zuerst speichert
  // Was die Auslesung (KI, E-Rechnung) in „laut Beleg“ geschrieben hat; solange es unverändert dasteht, ist es markiert.
  // Nur, solange seit der Auslesung niemand gespeichert hat: Danach kann ein Wert ebenso von Hand stammen
  const [ausgelesen] = useState(() =>
    ausBeleg && unberuehrt(data) ? { gesamt: doc.statedGross === null ? null : formatDecimal(doc.statedGross), steuer: steuerLautBeleg } : null,
  );
  const [dirty, setDirty] = useState(
    () => calculateInitialTax && amounts.some((a) => (fremd ? (a.originalTax ?? 0) : a.tax) !== taxOf(fremd ? (a.originalNet ?? 0) : a.net, a.taxRate)),
  );
  return {
    basis,
    setBasis,
    positionen,
    setPositionen,
    steuerLautBeleg,
    setSteuerLautBeleg,
    vorsteuerAnteile,
    setVorsteuerAnteile,
    gesamt,
    setGesamt,
    ausgelesen,
    dirty,
    setDirty,
  };
}

export type DocumentRows = ReturnType<typeof useDocumentRows>;

/** Seit der Auslesung nicht gespeichert: Die Zeit der letzten Änderung liegt höchstens eine Minute nach der Auslesung */
function unberuehrt(data: Pick<Detail, "document" | "extractedAt">): boolean {
  if (!data.extractedAt) return true;
  return new Date(data.document.updatedAt).getTime() - new Date(data.extractedAt).getTime() <= 60_000;
}
