import { HAZARD_CONTENT, HAZARD_FACTORIES } from "./hazards";
import { type ContentRegistry, loadContent } from "./registry";
import { TWIST_CONTENT, TWIST_FACTORIES } from "./twists";
import { STAPLE_CONTENT, UPGRADE_CONTENT, UPGRADE_FACTORIES } from "./upgrades";

/**
 * The game's content, checked when the game loads: the hazards, the rule twists, and the shop's
 * upgrades (the staples and the upgrades it rolls).
 */
export const GAME_CONTENT: ContentRegistry = loadContent(
  [...HAZARD_CONTENT, ...TWIST_CONTENT, ...STAPLE_CONTENT, ...UPGRADE_CONTENT],
  [...HAZARD_FACTORIES, ...TWIST_FACTORIES, ...UPGRADE_FACTORIES],
);
