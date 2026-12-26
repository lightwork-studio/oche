import { BOSS_RULE_CONTENT, BOSS_RULE_FACTORIES } from "./boss-rules";
import { HAZARD_CONTENT, HAZARD_FACTORIES } from "./hazards";
import { QUIRK_CONTENT, QUIRK_FACTORIES } from "./quirks";
import { type ContentRegistry, loadContent } from "./registry";
import { BONUS_CONTENT } from "./traits";
import { TWIST_CONTENT, TWIST_FACTORIES } from "./twists";
import { UPGRADE_FACTORIES } from "./upgrade-factories";
import { STAPLE_CONTENT, UPGRADE_CONTENT } from "./upgrades";
import { VISIT_FACTORIES } from "./visit-factories";

/**
 * The game's content, checked when the game loads: the hazards, the rule twists, the shop's
 * upgrades (the staples and the upgrades it rolls), the set bonuses, and the opponents' quirks.
 */
export const GAME_CONTENT: ContentRegistry = loadContent(
  [
    ...HAZARD_CONTENT,
    ...TWIST_CONTENT,
    ...STAPLE_CONTENT,
    ...UPGRADE_CONTENT,
    ...BONUS_CONTENT,
    ...QUIRK_CONTENT,
    ...BOSS_RULE_CONTENT,
  ],
  [
    ...HAZARD_FACTORIES,
    ...TWIST_FACTORIES,
    ...UPGRADE_FACTORIES,
    ...VISIT_FACTORIES,
    ...QUIRK_FACTORIES,
    ...BOSS_RULE_FACTORIES,
  ],
);
