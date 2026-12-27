import { COUNTRIES, countryOf } from "../../core/career/world/names";
import type { CountryCode } from "../../core/career/world/types";

/** A country's name by its three letters. */
export function countryName(code: CountryCode): string {
  return countryOf(code).name;
}

/** All of them by name, for the page that makes a player. */
export const COUNTRY_CHOICES: readonly { readonly id: CountryCode; readonly name: string }[] =
  COUNTRIES.map(({ code, name }) => ({ id: code, name })).sort((a, b) =>
    a.name.localeCompare(b.name, "en"),
  );
