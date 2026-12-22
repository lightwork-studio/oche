import { HAZARD_CONTENT, HAZARD_FACTORIES } from "./hazards";
import { type ContentRegistry, loadContent } from "./registry";
import { BONUS_CONTENT } from "./traits";
import { TWIST_CONTENT, TWIST_FACTORIES } from "./twists";
import { UPGRADE_FACTORIES } from "./upgrade-factories";
import { STAPLE_CONTENT, UPGRADE_CONTENT } from "./upgrades";

/**
 * The game's content, checked when the game loads: the hazards, the rule twists, the shop's
 * upgrades (the staples and the upgrades it rolls), and the set bonuses.
 */
export const GAME_CONTENT: ContentRegistry = loadContent(
  [...HAZARD_CONTENT, ...TWIST_CONTENT, ...STAPLE_CONTENT, ...UPGRADE_CONTENT, ...BONUS_CONTENT],
  [...HAZARD_FACTORIES, ...TWIST_FACTORIES, ...UPGRADE_FACTORIES],
);
