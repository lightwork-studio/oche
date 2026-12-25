import type { CountryCode } from "../../core/career/world/types";

/** The countries somebody can come from, by their three letters. */
export const COUNTRIES: Readonly<Record<string, string>> = {
  AUS: "Australia",
  AUT: "Austria",
  BEL: "Belgium",
  CAN: "Canada",
  CHN: "China",
  CRO: "Croatia",
  CZE: "Czechia",
  DEN: "Denmark",
  ENG: "England",
  ESP: "Spain",
  FIN: "Finland",
  FRA: "France",
  GER: "Germany",
  HUN: "Hungary",
  IND: "India",
  IRL: "Ireland",
  ITA: "Italy",
  JPN: "Japan",
  KEN: "Kenya",
  NED: "Netherlands",
  NIR: "Northern Ireland",
  NZL: "New Zealand",
  PHI: "Philippines",
  POL: "Poland",
  RSA: "South Africa",
  SCO: "Scotland",
  SWE: "Sweden",
  USA: "United States",
  WAL: "Wales",
};

export function countryName(code: CountryCode): string {
  return COUNTRIES[code] ?? code;
}
