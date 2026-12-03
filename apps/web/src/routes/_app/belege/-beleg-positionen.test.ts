import { describe, expect, it } from "vitest";
import {
  abweichendeSteuer,
  aenderePosition,
  aenderePositionen,
  beruehrteSaetze,
  neuePosition,
  positionenAusDetail,
  positionenFuerSpeichern,
  restPosition,
  restSteuerAusgleich,
  restZumBeleg,
  saetzeDerPositionen,
  wechsleBasis,
  type PositionState,
} from "./-beleg-positionen.ts";

// Beispiel aus dem Entwurf (#1975): Funknetz-Rechnung über 45,90 €, drei Positionen zu 19 %
const gespeichert = [
  { category: "telefon", ownAccountId: null, description: "Tarif Business M", taxRate: 1900, net: 2_940, tax: 559, originalNet: null },
  { category: "internet", ownAccountId: null, description: "Datenoption 10 GB", taxRate: 1900, net: 832, tax: 158, originalNet: null },
  { category: "telefon", ownAccountId: null, description: "Verbindungen Ausland", taxRate: 1900, net: 85, tax: 16, originalNet: null },
];

describe("Positionen des Belegformulars (#1975)", () => {
  it("lädt gespeicherte Positionen brutto, wie gebucht, und behält das Netto", () => {
    const p = positionenAusDetail(gespeichert, [], false, "brutto");
    expect(p.map((x) => [x.betrag, x.net])).toEqual([
      ["34,99", 2_940],
      ["9,90", 832],
      ["1,01", 85],
    ]);
    expect(positionenFuerSpeichern(p).map((x) => x.net)).toEqual([2_940, 832, 85]);
  });

  it("rechnet aus dem Brutto das Netto; ein anderer Satz behält das Brutto", () => {
    const [erste] = positionenAusDetail(gespeichert, [], false, "brutto");
    const neu = aenderePosition(erste!, { betrag: "45,90" }, "brutto");
    expect(neu.net).toBe(3_857);
    expect(aenderePosition(neu, { taxRate: 700 }, "brutto")).toMatchObject({ betrag: "45,90", net: 4_290 });
    // Netto bleibt beim Satzwechsel das Netto
    expect(aenderePosition({ ...neu, betrag: "38,57" }, { taxRate: 700 }, "netto").net).toBe(3_857);
    expect(aenderePosition(neu, { betrag: "abc" }, "brutto").net).toBeNull();
  });

  it("wechselt brutto und netto ohne das Netto zu ändern", () => {
    const p = positionenAusDetail(gespeichert, [], false, "brutto");
    const netto = wechsleBasis(p, "netto");
    expect(netto.map((x) => x.betrag)).toEqual(["29,40", "8,32", "0,85"]);
    expect(netto.map((x) => x.net)).toEqual([2_940, 832, 85]);
  });

  it("Summen je Satz mit Steuer laut Beleg; Rest zum Gesamt", () => {
    const p = positionenAusDetail(gespeichert, [], false, "brutto");
    const saetze = saetzeDerPositionen(p, {}, "brutto");
    expect(saetze).toEqual([{ taxRate: 1900, net: 3_857, tax: 733, berechnet: 733 }]);
    expect(restZumBeleg(saetze, "45,90", false)).toBe(0);
    expect(restZumBeleg(saetze, "", false)).toBeNull();
    // Nur Tarif: 10,91 € nicht verteilt
    expect(restZumBeleg(saetzeDerPositionen(p.slice(0, 1), {}, "brutto"), "45,90", false)).toBe(1_091);
    // Steuer laut Beleg überschreibt die gerechnete
    expect(saetzeDerPositionen(p, { 1900: "7,34" }, "brutto")![0]).toMatchObject({ tax: 734, berechnet: 733 });
    // § 13b: Gesamt ohne Steuer
    expect(restZumBeleg(saetze, "38,57", true)).toBe(0);
  });

  it("brutto eingegeben ergibt die Summe das Brutto, auch wenn die Steuer aus dem Netto einen Cent anders wäre", () => {
    const [p] = positionenAusDetail(gespeichert.slice(0, 1), [], false, "brutto");
    const tanken = aenderePosition(aenderePosition(p!, { betrag: "119,00" }, "brutto"), { taxRate: 700 }, "brutto");
    // 119,00 € zu 7 %: 111,21 € netto; aus dem Netto gerechnet wären es 7,78 €, dann fehlte ein Cent
    expect(saetzeDerPositionen([tanken], {}, "brutto")).toEqual([{ taxRate: 700, net: 11_121, tax: 779, berechnet: 779 }]);
    expect(saetzeDerPositionen([tanken], {}, "netto")).toEqual([{ taxRate: 700, net: 11_121, tax: 778, berechnet: 778 }]);
  });

  it("neue Position übernimmt Kategorie und Satz der letzten Position, nicht die eines Privatanteils", () => {
    const p: PositionState[] = [
      ...positionenAusDetail(gespeichert.slice(0, 1), [], false, "brutto"),
      { ...neuePosition([], 1900), category: "privatentnahme", parentKey: 1 },
    ];
    expect(neuePosition(p, 1900)).toMatchObject({ category: "telefon", taxRate: 1900, betrag: "", parentKey: null });
    expect(neuePosition([], 700)).toMatchObject({ category: "", taxRate: 700 });
  });

  it("Rest als Position schließt die Lücke, mit und ohne Steuer laut Beleg", () => {
    const p = positionenAusDetail(gespeichert.slice(0, 1), [], false, "brutto");
    const offen = () => false;
    // Steuer folgt den Positionen: 10,91 € brutto, Netto und Steuer aufgeteilt
    const brutto = restPosition(p, 1900, 1_091, "brutto", offen);
    expect(brutto).toMatchObject({ category: "telefon", betrag: "10,91", net: 917 });
    expect(restZumBeleg(saetzeDerPositionen([...p, brutto], {}, "brutto"), "45,90", false)).toBe(0);
    expect(restPosition(p, 1900, 1_091, "netto", offen)).toMatchObject({ betrag: "9,17", net: 917 });
    // Steuer laut Beleg steht fest: der ganze Rest ist Netto
    const steuer = { 1900: "7,33" };
    const vorher = restZumBeleg(saetzeDerPositionen(p, steuer, "brutto"), "45,90", false)!;
    const fest = restPosition(p, 1900, vorher, "brutto", () => true);
    expect(restZumBeleg(saetzeDerPositionen([...p, fest], steuer, "brutto"), "45,90", false)).toBe(0);
    const festNetto = restPosition(wechsleBasis(p, "netto"), 1900, vorher, "netto", () => true);
    expect(restZumBeleg(saetzeDerPositionen([...wechsleBasis(p, "netto"), festNetto], steuer, "netto"), "45,90", false)).toBe(0);
  });

  it("speichert ohne leere Zeilen, mit Verweis des Anteils auf den Platz seiner Position", () => {
    const [tarif] = positionenAusDetail(gespeichert.slice(0, 1), [], false, "brutto");
    const anteil: PositionState = { ...neuePosition([], 1900, "14,00"), category: "privatentnahme", parentKey: tarif!.key, tax: 224 };
    const leer = neuePosition([tarif!], 1900);
    const liste = positionenFuerSpeichern([leer, tarif!, anteil]);
    expect(liste.map((x) => [x.category, x.parentId, x.tax])).toEqual([
      ["telefon", null, null],
      ["privatentnahme", 1, 224],
    ]);
  });

  it("Fremdwährung: das Netto laut Beleg, ohne eigene Steuer des Anteils", () => {
    const p = positionenAusDetail(
      [
        { category: "software", ownAccountId: null, description: "Lizenz", taxRate: 0, net: 9_000, tax: 0, originalNet: 10_000 },
        { category: "privatentnahme", ownAccountId: null, description: "", taxRate: 0, net: 900, tax: 0, originalNet: 1_000, parentId: 1 },
      ],
      [],
      true,
      "netto",
    );
    expect(p.map((x) => [x.betrag, x.net, x.tax, x.parentKey === p[0]!.key])).toEqual([
      ["100,00", 10_000, null, false],
      ["10,00", 1_000, null, true],
    ]);
  });

  it("gibt das eigene Konto je Position weiter, leer als null", () => {
    const [a, b] = positionenAusDetail(gespeichert.slice(0, 2), [], false, "netto");
    expect(positionenFuerSpeichern([{ ...a!, ownAccountId: "konto-a" }, b!]).map((x) => x.ownAccountId)).toEqual(["konto-a", null]);
  });

  it("Kostenstellen je Position: geladen, an die neue Position weitergegeben und gespeichert (#313)", () => {
    const [a] = positionenAusDetail([{ ...gespeichert[0]!, kost1Id: "kst-1" }], [], false, "brutto");
    expect(a).toMatchObject({ kost1Id: "kst-1", kost2Id: "" });
    expect(neuePosition([a!], 1900)).toMatchObject({ kost1Id: "kst-1" });
    expect(positionenFuerSpeichern([a!]).map((p) => [p.kost1Id, p.kost2Id])).toEqual([["kst-1", null]]);
  });

  describe("Neu geöffnet (Review #2463)", () => {
    const lizenz = { category: "software", ownAccountId: null, description: "Lizenz", taxRate: 700, net: 11_121, tax: 779, originalNet: null };
    const satz = { taxRate: 700, net: 11_121, tax: 779, originalNet: null, originalTax: null };

    it("von Hand brutto erfasst (119,00 € zu 7 %): Brutto bleibt, die Steuer folgt weiter dem Betrag", () => {
      const p = positionenAusDetail([lizenz], [satz], false, "brutto");
      expect(p[0]!.betrag).toBe("119,00");
      expect(abweichendeSteuer([lizenz], [satz], false, false)).toEqual([]);
      const neu = aenderePositionen(p, p[0]!.key, { betrag: "214,00" }, "brutto");
      expect(saetzeDerPositionen(neu, {}, "brutto")![0]).toMatchObject({ net: 20_000, tax: 1_400 });
    });

    it("eine eingetippte Steuer, die weder netto noch brutto herauskommt, bleibt laut Beleg", () => {
      expect(abweichendeSteuer([{ ...lizenz, tax: 780 }], [{ ...satz, tax: 780 }], false, false)).toHaveLength(1);
      // Ausgelesen steht sie immer da
      expect(abweichendeSteuer([lizenz], [satz], false, true)).toHaveLength(1);
    });

    it("Fremdwährung brutto erfasst: 119,00 USD bleiben 119,00, die Steuer des Satzes verteilt sich nach Netto", () => {
      const usd = { ...lizenz, net: 10_000, tax: 700, originalNet: 11_121 };
      const usdSatz = { taxRate: 700, net: 10_000, tax: 700, originalNet: 11_121, originalTax: 779 };
      expect(positionenAusDetail([usd], [usdSatz], true, "brutto")[0]).toMatchObject({ betrag: "119,00", net: 11_121 });
      expect(abweichendeSteuer([usd], [usdSatz], true, false)).toEqual([]);
    });

    it("festgeschriebener Altbeleg in Fremdwährung ohne Zeilen: das Netto des Satzes statt 0", () => {
      const alt = { ...lizenz, taxRate: 1900, net: 10_000, tax: 1_900, originalNet: null };
      const altSatz = { taxRate: 1900, net: 10_000, tax: 1_900, originalNet: 11_000, originalTax: 2_090 };
      expect(positionenAusDetail([alt], [altSatz], true, "brutto")[0]).toMatchObject({ betrag: "130,90", net: 11_000 });
    });

    it("Privatanteile stehen hinter ihrer Position, auch wenn die Auslesung sie ans Ende setzt", () => {
      const anteil = (parentId: number, taxRate: number) => ({ ...lizenz, category: "privatentnahme", description: "", taxRate, net: 100, tax: 7, parentId });
      const p = positionenAusDetail([lizenz, { ...lizenz, taxRate: 1900 }, anteil(1, 700), anteil(2, 1900)], [], false, "netto");
      expect(p.map((x) => [x.category, x.taxRate])).toEqual([
        ["software", 700],
        ["privatentnahme", 700],
        ["software", 1900],
        ["privatentnahme", 1900],
      ]);
      expect(p[1]!.parentKey).toBe(p[0]!.key);
      // Seine eigene Steuer behält ein Anteil auch ohne Verweis (docs/adr/privatanteil-rundung.md)
      expect(positionenAusDetail([lizenz, { ...anteil(1, 700), parentId: null }], [], false, "netto")[1]!.tax).toBe(7);
    });
  });

  it("ein anderer Satz gilt auch für den Privatanteil der Position", () => {
    const [haupt, anteil] = positionenAusDetail(
      [
        { category: "telefon", ownAccountId: null, description: "", taxRate: 700, net: 1_000, tax: 70, originalNet: null },
        { category: "privatentnahme", ownAccountId: null, description: "", taxRate: 700, net: 200, tax: 14, originalNet: null, parentId: 1 },
      ],
      [],
      false,
      "netto",
    );
    const neu = aenderePositionen([haupt!, anteil!], haupt!.key, { taxRate: 1900 }, "netto");
    expect(neu.map((p) => [p.taxRate, p.tax])).toEqual([
      [1900, null],
      [1900, null],
    ]);
    expect(beruehrteSaetze(haupt, { taxRate: 1900 })).toEqual([700, 1900]);
    expect(beruehrteSaetze(haupt, { description: "x" })).toEqual([]);
  });

  it("Rest als Position netto: aufs Cent, wo es geht, sonst gleicht die Steuer des Satzes aus", () => {
    const offen = () => false;
    // 10,70 € zu 7 %: 10,00 € netto, 0,70 € Steuer
    const glatt = restPosition([], 700, 1_070, "netto", offen);
    expect(glatt.net).toBe(1_000);
    expect(restSteuerAusgleich([], glatt, 1_070, {}, "netto")).toBe(0);
    // 119,00 € zu 7 %: kein Netto passt (111,21 € ergeben 118,99 €), ein Cent fehlt in der Steuer
    const krumm = restPosition([], 700, 11_900, "netto", offen);
    expect(krumm.net! + 778 + restSteuerAusgleich([], krumm, 11_900, {}, "netto")).toBe(11_900);
  });
});
