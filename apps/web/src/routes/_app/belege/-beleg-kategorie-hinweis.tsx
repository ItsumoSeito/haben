import { formatDate } from "../../../lib/format.ts";
import { istAnteil } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/**
 * Wie Belege des Lieferanten bisher gebucht wurden (#295), über den Positionen. „Übernehmen“ setzt die Kategorie in jede
 * Position ohne Kategorie.
 */
export function KategorieHinweis({ f, data }: { f: DocumentFormState; data: Detail }) {
  const hint = data.categoryHint;
  if (!hint || f.readOnly) return null;
  const ohne = f.positionen.filter((p) => !istAnteil(p) && p.category === "");
  const label = data.categories.find((c) => c.value === hint.category)?.label ?? hint.category;
  return (
    <p className="small muted" style={{ margin: 0 }}>
      Bisher {hint.count === hint.total ? `${hint.count}×` : `${hint.count} von ${hint.total} Belegen`} als {label} gebucht, zuletzt am {formatDate(hint.last)}
      {ohne.length > 0 && (
        <>
          {", "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              for (const p of ohne) f.updatePosition(p.key, { category: hint.category as typeof p.category });
            }}
          >
            für Positionen ohne Kategorie übernehmen
          </button>
        </>
      )}
      .
    </p>
  );
}
