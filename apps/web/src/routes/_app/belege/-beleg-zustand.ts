import { formatDecimal, type SelfAssessedTax } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ContactChoice } from "../../../components/ContactCombobox.tsx";
import { inWeitereAngaben, isEuVatId } from "../../../components/WeitereAngaben.tsx";
import { fehlerFelder } from "../../../lib/format.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { saveDocument } from "../../../server/functions/documents.ts";
import { type DocumentFields, type DocumentRows, useDocumentFields, useDocumentRows } from "./-beleg-felder.ts";
import { documentFieldErrors, documentFigures, documentInput, NUR_BEIM_BUCHEN } from "./-beleg-pruefung.ts";
import { aenderePosition, aenderePositionen, type Basis, beruehrteSaetze, type PositionState, saetzeDerPositionen, wechsleBasis } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Zustand, Prüfung und Speichern des Belegformulars; Buchen, Löschen und die Knöpfe stehen in DocumentForm */
export function useDocumentForm({ data, inhaber, onDirtyChange }: { data: Detail; inhaber: boolean; onDirtyChange: (dirty: boolean) => void }) {
  const { document: doc, issues } = data;
  const router = useRouter();
  const save = useServerFn(saveDocument);
  const locked = doc.status === "gebucht";
  // Die Steuerberatung sieht den Beleg wie einen gebuchten: alle Felder gesperrt, keine Knöpfe
  const readOnly = locked || !inhaber;
  // Wartet der Beleg auf die KI-Auslesung (#1735), füllen sich die Felder wie beim Auslesen gleich von selbst
  const running = doc.extractionStatus === "laeuft" || doc.extractionStatus === "wartet";
  const fields = useDocumentFields(
    doc,
    issues,
    data.amounts.map((a) => a.taxRate),
    data.ohneVorsteuerabzug || doc.vorsteuerAnteil !== null || data.amounts.some((a) => a.vorsteuerAnteil !== null),
  );
  // Alte Entwürfe können noch manuell eingegebene Steuer § 13b enthalten; festgeschriebene Beträge bleiben unverändert
  const calculateInitialTax = !readOnly && !running && Boolean(doc.reverseCharge);
  const rowState = useDocumentRows(data, calculateInitialTax);
  const { dirty, setDirty } = rowState;
  const { busy, notice, run } = useAction();
  // Gesperrt auch, solange gespeichert, gebucht oder neu ausgelesen wird: Danach baut die Seite das Formular mit dem neuen
  // `updatedAt` im `key` neu auf, und was man bis dahin tippt, ginge verloren (#1824). Nach einem Fehler steht der Fokus
  // wieder im Feld
  const fieldsDisabled = readOnly || running || busy;
  useFokusNachSperre(busy);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const figures = documentFigures(fields, rowState, data, locked);
  const nurBeimBuchen = NUR_BEIM_BUCHEN(rowState.positionen);
  const { form, error, pruefen, mitFeldfehlern } = useFieldCheck(documentFieldErrors(fields, rowState, figures), fields.setWeitereOffen);
  const actions = documentActions(fields, rowState, data.suppliers);

  async function persist() {
    await save({ data: { id: doc.id, document: documentInput(fields, rowState, figures) } });
    setDirty(false);
  }

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    // Ein Entwurf speichert auch ohne Kategorie und mit Rest; erst das Buchen hält dafür an
    if (!pruefen(nurBeimBuchen)) return;
    void run(() =>
      mitFeldfehlern(async () => {
        await persist();
        await router.invalidate({ sync: true });
      }),
    );
  };

  return {
    locked,
    readOnly,
    running,
    fieldsDisabled,
    ...fields,
    ...rowState,
    busy,
    notice,
    run,
    ...figures,
    form,
    error,
    pruefen,
    mitFeldfehlern,
    ...actions,
    persist,
    onSave,
  };
}

export type DocumentFormState = ReturnType<typeof useDocumentForm>;

/** Prüfung vor dem Absenden; ein Fehler in „Weitere Angaben“ klappt den Bereich auf */
function useFieldCheck(fehler: Record<string, string | null>, setWeitereOffen: (open: boolean) => void) {
  const { form, error, check } = useSubmitCheck(fehler);
  // Fehler in „Weitere Angaben“ klappen den Bereich auf, bevor der Fokus das Feld sucht: Im zugeklappten
  // Bereich fände er es nicht, und die Meldung bliebe unsichtbar
  const pruefen = (ohne: readonly string[] = []) => {
    if (Object.entries(fehler).some(([feld, text]) => text && !ohne.includes(feld) && inWeitereAngaben(feld))) flushSync(() => setWeitereOffen(true));
    return check(ohne);
  };
  // Ebenso, wenn der Server beim Speichern oder Buchen einen Fehler an einem Feld darin meldet
  const mitFeldfehlern = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      if (fehlerFelder(error).some(inWeitereAngaben)) setWeitereOffen(true);
      throw error;
    }
  };
  return { form, error, pruefen, mitFeldfehlern };
}

/** Änderungen am Formular, die mehrere Felder betreffen oder es als geändert markieren */
function documentActions(fields: DocumentFields, rowState: DocumentRows, suppliers: Detail["suppliers"]) {
  const { supplierUstId, supplierContactId, setSupplierContactId, setSupplierName, setWeitereOffen } = fields;
  const { basis, setBasis, setPositionen, setDirty } = rowState;

  function touch<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setDirty(true);
    };
  }

  function chooseReverseCharge(value: SelfAssessedTax | null) {
    touch(fields.setReverseCharge)(value);
    // Der Erwerb braucht die USt-IdNr. des Lieferanten aus der EU: dann liegt das Feld offen
    if (value === "ig_erwerb" && !isEuVatId(supplierUstId)) setWeitereOffen(true);
    // Die Steuer steht nicht auf der Rechnung; Haben rechnet sie aus dem Netto, 0 % gibt es bei § 13b und beim Erwerb
    // nicht. Gezahlt wird das Netto: Die Beträge stehen netto
    if (value) {
      setPositionen((prev) =>
        wechsleBasis(
          prev.map((p) => (p.taxRate === 0 ? aenderePosition(p, { taxRate: 1900 }, "netto") : p)),
          "netto",
        ),
      );
      setBasis("netto");
    }
  }

  /**
   * Brutto ↔ netto: Das Netto bleibt, die Felder zeigen den anderen Betrag. Die Steuer je Satz bliebe dabei nicht immer
   * gleich (brutto rechnet sie aus Brutto minus Netto, netto aus dem Netto); wo sie sich um Cents änderte, steht sie danach
   * als Steuer laut Beleg, damit das Umschalten keinen Betrag ändert
   */
  function chooseBasis(next: Basis) {
    if (next === basis) return;
    const { positionen, steuerLautBeleg, setSteuerLautBeleg } = rowState;
    const umgeschaltet = wechsleBasis(positionen, next);
    const vorher = saetzeDerPositionen(positionen, steuerLautBeleg, basis);
    const nachher = saetzeDerPositionen(umgeschaltet, steuerLautBeleg, next);
    const halten = (vorher ?? []).filter((s) => !steuerLautBeleg[s.taxRate]?.trim() && nachher?.find((n) => n.taxRate === s.taxRate)?.tax !== s.tax);
    if (halten.length > 0) setSteuerLautBeleg((prev) => ({ ...prev, ...Object.fromEntries(halten.map((s) => [s.taxRate, formatDecimal(s.tax)])) }));
    for (const s of halten) rowState.steuerGehalten.current.add(s.taxRate);
    setPositionen(umgeschaltet);
    setBasis(next);
  }

  function updatePosition(key: number, patch: Partial<Omit<PositionState, "key">>) {
    const { positionen, setSteuerLautBeleg, steuerGehalten } = rowState;
    setPositionen((prev) => aenderePositionen(prev, key, patch, basis));
    // Eine beim Umschalten festgehaltene Steuer folgt wieder den Beträgen, sobald sich einer ihres Satzes ändert
    const frei = beruehrteSaetze(
      positionen.find((p) => p.key === key),
      patch,
    ).filter((satz) => steuerGehalten.current.delete(satz));
    if (frei.length > 0) setSteuerLautBeleg((prev) => Object.fromEntries(Object.entries(prev).filter(([satz]) => !frei.includes(Number(satz)))));
    setDirty(true);
  }

  /** Gewählter Kontakt: Name und USt-IdNr. übernehmen; „frei eingetragen“ lässt die Felder stehen */
  function pickSupplier(supplier: ContactChoice | null) {
    setSupplierContactId(supplier?.id ?? null);
    if (!supplier) return;
    setSupplierName(supplier.name);
    fields.setSupplierUstId(supplier.ustId);
  }

  /** Wer den Namen von Hand ändert, meint einen anderen Lieferanten: die Verknüpfung fällt weg */
  function typeSupplierName(name: string) {
    setSupplierName(name);
    if (supplierContactId && suppliers.find((s) => s.id === supplierContactId)?.name !== name) setSupplierContactId(null);
  }

  return { touch, chooseReverseCharge, chooseBasis, updatePosition, pickSupplier, typeSupplierName };
}
