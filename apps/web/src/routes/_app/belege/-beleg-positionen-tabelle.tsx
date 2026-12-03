import { formatTaxRate, isCustomRate, PRIVATENTNAHME } from "@haben/core";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { CategoryCombobox } from "../../../components/CategoryCombobox.tsx";
import { EigenesKontoWahl, passendesKonto } from "../../../components/EigenesKontoWahl.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { KostenstelleWahl } from "../../../components/KostenstelleWahl.tsx";
import { MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { PositionGriff } from "../../../components/PositionGriff.tsx";
import { Segmented } from "../../../components/Segmented.tsx";
import { TaxRateField } from "../../../components/TaxRateField.tsx";
import { taxRateDate } from "../../../lib/tax-rate-field.ts";
import { SortableBlock, SortableList, useSortableList } from "../../../lib/use-sortable-list.tsx";
import { AnlageFelder } from "./-beleg-anlage.tsx";
import { BelegSummen } from "./-beleg-summen.tsx";
import { type Basis, istAnteil, neuePosition, type PositionState } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import { KategorieHinweis } from "./-beleg-kategorie-hinweis.tsx";

/*
 * Karte „Positionen“ (#1975): je Zeile Kategorie, Beschreibung, Betrag und Satz, darunter die Summen gegen den Beleg.
 * Ein Privatanteil steht als Zeile unter seiner Position und wandert mit ihr. Verschieben am Griff oder über dessen Menü.
 */

const BASEN: { value: Basis; label: string; name: string }[] = [
  { value: "brutto", label: "Brutto", name: "Beträge brutto" },
  { value: "netto", label: "Netto", name: "Beträge netto" },
];

export function Positionen({ f, data }: { f: DocumentFormState; data: Detail }) {
  const { fieldsDisabled, reverseCharge, basis, chooseBasis, category, readOnly } = f;
  return (
    <fieldset className="card positionen-karte" disabled={fieldsDisabled}>
      <legend className="card-legend">
        <span>Positionen</span>
        {/* Bei § 13b und Erwerb zahlt man netto, dann gibt es nichts umzuschalten */}
        {!reverseCharge && !readOnly && (
          <span className="positionen-basis">
            <span className="small muted" aria-hidden="true">
              Beträge
            </span>
            <Segmented label="Beträge der Positionen" options={BASEN} value={basis} onChange={chooseBasis} disabled={fieldsDisabled} />
          </span>
        )}
      </legend>
      <KategorieHinweis f={f} data={data} />
      {f.locked && !data.cancellation && data.cancellationIssues.length === 0 && (
        // Ein gebuchter Beleg ist gesperrt; statt die Felder stillschweigend zu sperren, sagt die Seite warum (#1112). Nur, wenn
        // er sich stornieren lässt: Bei einem Anlagegut oder einem übernommenen Beleg nennt die Seite den Grund
        <p className="small muted">Gebucht: Positionen ändern geht vor dem Buchen. Ein gebuchter Beleg lässt sich stornieren und die Kopie danach ändern.</p>
      )}
      <PositionsListe f={f} data={data} />
      {!readOnly && (
        <div className="positionen-hinzufuegen">
          <button
            type="button"
            className="btn btn-dashed positionen-neu"
            onClick={() => positionHinzufuegen(f)}
            aria-describedby={nurEineKategorie(f) ? "nur-eine-kategorie" : undefined}
          >
            <Icon name="plus" size={16} />
            Position hinzufügen
          </button>
          <span className="small muted">
            {nurEineKategorie(f) && (
              <span id="nur-eine-kategorie">Mit {nurEineKategorie(f)} bucht Haben alle Positionen auf eine Kategorie; mehrere gehen noch nicht. </span>
            )}
            Gutschriften mit Minus eingeben.
          </span>
        </div>
      )}
      {category === "anlage" && <AnlageFelder f={f} data={data} />}
      <BelegSummen f={f} data={data} />
    </fieldset>
  );
}

/** Innergemeinschaftlicher Erwerb und Fremdwährung buchen mit einer Kategorie (splitBookingIssues); null, wenn mehrere gehen */
const nurEineKategorie = (f: DocumentFormState): string | null =>
  f.reverseCharge === "ig_erwerb" ? "innergemeinschaftlichem Erwerb" : f.foreign ? "Fremdwährung" : null;

/** Neue Zeile mit Kategorie, Konto und Satz der vorigen; der Fokus springt in ihr Kategoriefeld */
function positionHinzufuegen(f: DocumentFormState) {
  const neu = neuePosition(f.positionen, 1900);
  flushSync(() => f.setPositionen((prev) => [...prev, neu]));
  f.setDirty(true);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/** Neue Position direkt unter einer (und ihrem Privatanteil), mit ihrer Kategorie, ihrem Konto und Satz */
function positionDarunter(f: DocumentFormState, key: number) {
  const index = f.positionen.findIndex((x) => x.key === key);
  let ende = index + 1;
  while (ende < f.positionen.length && istAnteil(f.positionen[ende]!)) ende++;
  const neu = neuePosition(f.positionen.slice(0, index + 1), 1900);
  flushSync(() => f.setPositionen((prev) => [...prev.slice(0, ende), neu, ...prev.slice(ende)]));
  f.setDirty(true);
  document.querySelector<HTMLInputElement>(`[data-position="${neu.key}"] .position-kategorie input`)?.focus();
}

/**
 * Nach dem Entfernen bleibt der Fokus in der Liste (WCAG 2.4.3): am Mülleimer der nächsten Position, sonst der vorigen;
 * steht nur noch eine da, in ihrer Kategorie; sonst an „Position hinzufügen“
 */
function entfernenUndFokus(f: DocumentFormState, weg: (p: PositionState) => boolean) {
  const vorher = f.positionen;
  const index = vorher.findIndex(weg);
  const bleiben = vorher.filter((p) => !weg(p));
  const betrieblich = bleiben.filter((p) => !istAnteil(p));
  const ziel = betrieblich.find((p) => vorher.indexOf(p) > index) ?? betrieblich.findLast((p) => vorher.indexOf(p) < index);
  flushSync(() => f.setPositionen(bleiben));
  f.setDirty(true);
  const zeile = ziel ? document.querySelector(`[data-position="${ziel.key}"]`) : null;
  const knopf =
    zeile?.querySelector<HTMLElement>(".position-aktionen .btn-danger") ??
    zeile?.querySelector<HTMLElement>(".position-kategorie input") ??
    document.querySelector<HTMLElement>(".positionen-neu");
  knopf?.focus();
}

/** Einfuhrumsatzsteuer und Entnahme tragen keine Kostenstelle (wie DocumentSplits vor #1975) */
const ohneKostenstelle = (category: string) => category === "einfuhrumsatzsteuer" || category === PRIVATENTNAHME;

/** Ein Privatanteil gehört zum Block der Position davor */
const anteilFolgt = (list: PositionState[], i: number) => istAnteil(list[i]!);

function PositionsListe({ f, data }: { f: DocumentFormState; data: Detail }) {
  const { positionen, setPositionen, setDirty, basis, reverseCharge } = f;
  const list = useSortableList({
    items: positionen,
    keyOf: (p) => p.key,
    setItems: (update) => {
      setPositionen(update);
      setDirty(true);
    },
    continuesBlock: anteilFolgt,
  });
  // Verschieben erst ab zwei Positionen; ein Anteil zählt nicht mit
  const mitGriff = list.blocks.length > 1 && !f.readOnly;
  return (
    <div className={mitGriff ? "positionen mit-griff" : "positionen"}>
      <div className="position-row head" aria-hidden="true">
        <div className="position-griff" />
        <div className="position-kategorie">Kategorie</div>
        <div className="position-text">Beschreibung</div>
        <div className="position-betrag num">
          {reverseCharge || basis === "netto" ? "Netto" : "Brutto"}
          {f.foreign ? `\u00a0${f.currencyCode}` : ""}
        </div>
        <div className="position-satz">Satz</div>
        <div className="position-aktionen" />
      </div>
      <SortableList list={list}>
        {list.blocks.map((block) => (
          <SortableBlock key={block.id} list={list} block={block}>
            {(griff) =>
              positionen.slice(block.start, block.start + block.length).map((p, offset) => {
                const nummer = block.start + offset + 1;
                return istAnteil(p) ? (
                  <AnteilZeile key={p.key} f={f} p={p} nummer={nummer} />
                ) : (
                  <PositionsZeile
                    key={p.key}
                    f={f}
                    data={data}
                    p={p}
                    nummer={nummer}
                    griff={mitGriff ? <PositionGriff list={list} block={block} griff={griff} name={`Position ${nummer}`} /> : null}
                  />
                );
              })
            }
          </SortableBlock>
        ))}
      </SortableList>
    </div>
  );
}

/** Meldungen einer Zelle unter der Zeile, je mit eigener ID für aria-describedby */
function zelle(f: DocumentFormState, key: number, feld: "kategorie" | "betrag" | "satz") {
  const id = `position-${feld}-${key}`;
  const meldung = f.error(id);
  return { id, meldung, attribute: meldung ? { "aria-invalid": true as const, "aria-describedby": `${id}-fehler` } : {} };
}

function PositionsZeile({ f, data, p, nummer, griff }: { f: DocumentFormState; data: Detail; p: PositionState; nummer: number; griff: ReactNode }) {
  const { updatePosition, positionen, setPositionen, setDirty, basis, reverseCharge, foreign, currencyCode, readOnly } = f;
  const betrieblich = positionen.filter((x) => !istAnteil(x)).length;
  const kategorie = zelle(f, p.key, "kategorie");
  const betrag = zelle(f, p.key, "betrag");
  const satz = zelle(f, p.key, "satz");
  // Höchstens ein eigener Satz je Beleg (#696): Trägt eine andere Position schon einen, steht er zur Wahl, ein neuer nicht
  const eigeneSaetze = [...new Set(positionen.filter((x) => x.key !== p.key && isCustomRate(x.taxRate, taxRateDate(f))).map((x) => x.taxRate))];
  const betragName = `${reverseCharge || basis === "netto" ? "Netto" : "Brutto"} Position ${nummer}${foreign ? ` in ${currencyCode}` : " in Euro"}`;
  // Mit der Position geht ihr Privatanteil
  const entfernen = () => entfernenUndFokus(f, (x) => x.key === p.key || x.parentKey === p.key);
  return (
    <>
      <div className="position-row" data-position={p.key}>
        <div className="position-griff">{griff}</div>
        <div className="position-kategorie">
          <CategoryCombobox
            id={kategorie.id}
            label={`Kategorie Position ${nummer}`}
            aria-describedby={kategorie.meldung ? `${kategorie.id}-fehler` : undefined}
            aria-invalid={kategorie.meldung ? true : undefined}
            categories={data.categories}
            value={p.category}
            onChoose={(next) =>
              updatePosition(p.key, {
                category: next as PositionState["category"],
                ownAccountId: passendesKonto(data.ownAccounts, next, p.ownAccountId),
                // Einfuhrumsatzsteuer ist kein Aufwand, eine Entnahme keiner des Betriebs: ohne Kostenstelle (#313)
                ...(ohneKostenstelle(next) ? { kost1Id: "", kost2Id: "" } : {}),
              })
            }
          />
        </div>
        <input
          className="zeilen-feld position-text"
          name={`beschreibung-${p.key}`}
          autoComplete="off"
          aria-label={`Beschreibung Position ${nummer}`}
          value={p.description}
          maxLength={200}
          placeholder="Beschreibung (optional)"
          onChange={(e) => updatePosition(p.key, { description: e.target.value })}
        />
        <input
          id={betrag.id}
          className="zeilen-feld num position-betrag"
          inputMode="decimal"
          aria-label={betragName}
          value={p.betrag}
          placeholder="0,00"
          onChange={(e) => updatePosition(p.key, { betrag: e.target.value })}
          {...betrag.attribute}
        />
        <TaxRateField
          label={`Satz Position ${nummer}`}
          className="position-satz"
          value={p.taxRate}
          date={taxRateDate(f)}
          onChange={(taxRate) => updatePosition(p.key, { taxRate })}
          error={satz.meldung}
          withoutZero={Boolean(reverseCharge)}
          allowCustom={!reverseCharge && !foreign && eigeneSaetze.length === 0}
          extra={eigeneSaetze}
        />
        <div className="position-aktionen">
          {betrieblich > 1 && !readOnly ? (
            <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Position ${nummer} entfernen`} onClick={entfernen}>
              <Icon name="trash" size={16} />
            </button>
          ) : (
            <span className="btn-icon" aria-hidden="true" />
          )}
          {!readOnly && (
            <MoreActionsMenu
              label={`Mehr zu Position ${nummer}`}
              ghost
              schwebend
              items={[{ key: "darunter", label: "Position darunter einfügen", icon: "plus", onSelect: () => positionDarunter(f, p.key) }]}
            />
          )}
        </div>
      </div>
      <EigenesKontoWahl
        accounts={data.ownAccounts}
        category={p.category}
        value={p.ownAccountId}
        onChange={(id) => updatePosition(p.key, { ownAccountId: id })}
      />
      {p.category !== "" && !ohneKostenstelle(p.category) && (
        <KostenstelleWahl
          kostenstellen={data.kostenstellen}
          value={p.kost1Id}
          label={`Kostenstelle Position ${nummer}`}
          onChange={(kost1Id) => updatePosition(p.key, { kost1Id })}
        />
      )}
      {(kategorie.meldung || betrag.meldung) && (
        <div className="position-meldungen">
          {[kategorie, betrag].map(
            (z) =>
              z.meldung && (
                <span key={z.id} id={`${z.id}-fehler`} className="field-error">
                  {z.meldung}
                </span>
              ),
          )}
        </div>
      )}
    </>
  );
}

/**
 * Privatanteil unter seiner Position (#1975): in diesem Schritt nur zu sehen und zu entfernen; eingeben lässt er sich
 * mit der Unterzeile „davon privat“ (PR 3, #2274)
 */
function AnteilZeile({ f, p, nummer }: { f: DocumentFormState; p: PositionState; nummer: number }) {
  const { readOnly } = f;
  return (
    <div className="position-row position-anteil" data-position={p.key}>
      <div className="position-griff" />
      <div className="position-kategorie">davon privat</div>
      <div className="position-text small muted">{p.description}</div>
      <div className="position-betrag num">{p.betrag}</div>
      <div className="position-satz small muted">{formatTaxRate(p.taxRate)}</div>
      <div className="position-aktionen">
        {!readOnly && (
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-danger"
            aria-label={`Privatanteil Position ${nummer} entfernen`}
            onClick={() => entfernenUndFokus(f, (x) => x.key === p.key)}
          >
            <Icon name="trash" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
