import type { HudBoss, HudHabit, HudQuirk } from "./hud-model";
import { createPortraitFrame } from "./opponent-plate";
import "./quirk.css";

/**
 * What somebody does their own way, wherever the HUD says it: beside the leg, on their card, and on
 * the screen that announces a boss. The look is in `quirk.css`.
 */

/** Beside the leg: the habit or the house rule, what to do about it, and what it is doing now. */
export interface QuirkPanel {
  readonly element: HTMLElement;
  update(quirk: HudQuirk | null): void;
}

export function createQuirkPanel(): QuirkPanel {
  const element = div("hud-panel hud-quirk", "quirk");
  const head = div("hud-hazards-head hud-quirk-head", "quirk-label");
  const name = div("hud-quirk-name", "quirk-name");
  const about = div("hud-quirk-about", "quirk-about");
  const detail = div("hud-quirk-detail", "quirk-detail");
  const status = div("hud-quirk-status", "quirk-status");
  element.append(head, name, about, detail, status);
  return {
    element,
    update(quirk) {
      element.hidden = quirk === null;
      if (quirk === null) return;
      element.dataset.rule = String(quirk.rule);
      head.textContent = quirk.label;
      name.textContent = quirk.name;
      about.textContent = quirk.description;
      detail.textContent = quirk.detail;
      status.hidden = quirk.status.length === 0;
      status.replaceChildren(...quirk.status.map((line) => withText(div(""), line)));
    },
  };
}

/** On an opponent card: the habit in a line of its own, or nothing for somebody without one. */
export function createHabitLine(testId: string): {
  readonly element: HTMLElement;
  show(habit: HudHabit | null): void;
} {
  const element = div("hud-habit", testId);
  return {
    element,
    show(habit) {
      element.hidden = habit === null;
      if (habit === null) return;
      const name = document.createElement("strong");
      name.textContent = `${habit.label}: ${habit.name}. `;
      element.replaceChildren(name, habit.description);
    },
  };
}

/** The screen that announces a boss: who they are, their house rule and what beating them pays. */
export interface BossCard {
  readonly element: HTMLElement;
  draw(boss: HudBoss): void;
}

export function createBossCard(): BossCard {
  const element = div("hud-boss", "boss-card");
  const who = div("hud-cardstock hud-boss-who");
  const face = createPortraitFrame("boss-portrait");
  const words = div("");
  const name = div("hud-opponent-name", "boss-name");
  const role = div("hud-opponent-role", "boss-role");
  const about = div("hud-opponent-about", "boss-about");
  const stats = div("hud-opponent-stats", "boss-stats");
  words.append(name, role, about, stats);
  who.append(face.element, words);
  const rule = div("hud-boss-rule", "boss-rule");
  const label = div("hud-hazards-head");
  const ruleName = div("hud-boss-rule-name", "boss-rule-name");
  const ruleAbout = div("hud-boss-rule-about", "boss-rule-about");
  const detail = div("hud-boss-rule-detail", "boss-rule-detail");
  rule.append(label, ruleName, ruleAbout, detail);
  const reward = div("hud-opponent-reward hud-boss-reward", "boss-reward");
  element.append(who, rule, reward);
  return {
    element,
    draw(boss) {
      face.show(boss.character?.id ?? null);
      name.textContent = boss.opponent;
      role.textContent = boss.character?.role ?? "";
      about.textContent = boss.character?.about ?? "";
      stats.replaceChildren(
        ...boss.stats.map((s) => {
          const stat = document.createElement("span");
          stat.className = "hud-opponent-stat";
          stat.append(withText(span("hud-opponent-stat-label"), s.label), s.value);
          return stat;
        }),
      );
      label.textContent = boss.rule.label;
      ruleName.textContent = boss.rule.name;
      ruleAbout.textContent = boss.rule.description;
      detail.textContent = boss.rule.detail;
      reward.textContent = boss.reward;
    },
  };
}

function div(className: string, testId?: string): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}

function span(className: string): HTMLElement {
  const element = document.createElement("span");
  element.className = className;
  return element;
}

function withText(element: HTMLElement, text: string): HTMLElement {
  element.textContent = text;
  return element;
}
