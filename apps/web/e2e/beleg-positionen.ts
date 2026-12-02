import type { Locator, Page } from "@playwright/test";

/*
 * Positionen im Belegformular (#1975): je Zeile Kategorie, Beschreibung, Betrag und Satz, benannt über die Nummer der
 * Position („Brutto Position 2 in Euro“). Die Beträge stehen brutto oder netto, umgeschaltet über „Brutto“/„Netto“ im
 * Kopf der Karte; bei § 13b und Erwerb immer netto, dann ohne Umschalter.
 */

export const positionsKarte = (page: Page): Locator => page.locator(".positionen-karte");

export const kategorieFeld = (page: Page, n = 1): Locator => positionsKarte(page).getByLabel(`Kategorie Position ${n}`, { exact: true });

export const bruttoFeld = (page: Page, n = 1, waehrung = "Euro"): Locator =>
  positionsKarte(page).getByLabel(`Brutto Position ${n} in ${waehrung}`, { exact: true });

export const nettoFeld = (page: Page, n = 1, waehrung = "Euro"): Locator =>
  positionsKarte(page).getByLabel(`Netto Position ${n} in ${waehrung}`, { exact: true });

export const beschreibungFeld = (page: Page, n = 1): Locator => positionsKarte(page).getByLabel(`Beschreibung Position ${n}`, { exact: true });

/** Die Beträge netto zeigen, falls umschaltbar */
export async function aufNetto(page: Page): Promise<void> {
  const netto = positionsKarte(page).getByRole("button", { name: "Netto", exact: true });
  if ((await netto.count()) > 0 && (await netto.getAttribute("aria-pressed")) !== "true") await netto.click();
}

/** Netto der Position n eintragen; schaltet die Beträge dafür auf netto */
export async function nettoEintragen(page: Page, text: string, n = 1, waehrung = "Euro"): Promise<void> {
  await aufNetto(page);
  await nettoFeld(page, n, waehrung).fill(text);
}

/** Umsatzsteuer laut Beleg zu einem Satz, etwa „19“ oder „7“; leer folgt sie dem Netto der Positionen */
export const steuerLautBeleg = (page: Page, satz: string): Locator =>
  positionsKarte(page).getByLabel(new RegExp(`^Umsatzsteuer ${satz}\\s%(\\s\\(eigener Satz\\))? laut Beleg$`));

export const gesamtLautBeleg = (page: Page, waehrung = "Euro"): Locator => positionsKarte(page).getByLabel(`Gesamt laut Beleg in ${waehrung}`, { exact: true });

export async function positionHinzufuegen(page: Page): Promise<void> {
  await positionsKarte(page).getByRole("button", { name: "Position hinzufügen" }).click();
}
