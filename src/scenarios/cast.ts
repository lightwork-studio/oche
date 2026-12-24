import { CAST } from "../core/content/cast";
import { opponentAt } from "../core/content/ladder";
import { HUMAN_SEAT } from "../core/play/play";
import { createThrowScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { createPortraitFrame } from "../ui/opponent-plate";
import { bed, STEADY } from "./legs";
import { scripted } from "./scripted-input";
import "../ui/kit.css";
import "../ui/hud.css";
import "../ui/cast.css";

/**
 * How the gallery lays out `count` portraits in the shot's window of 1280 by 720: the columns that
 * give the largest portraits, five or more, and the portraits' width. Fifteen are 176 wide in five
 * columns, and a bigger cast gets smaller ones.
 */
export function galleryGrid(count: number): { readonly columns: number; readonly size: number } {
  let best = { columns: 5, size: 0 };
  for (let columns = 5; columns <= Math.max(5, count); columns++) {
    const rows = Math.ceil(count / columns);
    const wide = (1280 - 2 * GALLERY.margin + GALLERY.gapX) / columns - GALLERY.gapX;
    const high = (720 - 2 * GALLERY.margin + GALLERY.gapY) / rows - GALLERY.gapY - GALLERY.name;
    const size = Math.floor(Math.min(176, wide, high));
    if (size > best.size) best = { columns, size };
  }
  return best;
}

/** The gallery's sizes: the edge it keeps free, the gaps, and the height of a name. */
const GALLERY = { margin: 24, gapX: 44, gapY: 14, name: 23 };

/** Every portrait of the cast at once, with its name, on the kit's wood. There is no game behind it. */
export function gallery(): SceneFactory {
  return ({ root }) => {
    const page = document.createElement("div");
    page.className = "hud hud-panel";
    page.dataset.testid = "gallery";
    const { columns, size } = galleryGrid(CAST.size);
    page.style.cssText = `display:grid;grid-template-columns:repeat(${columns},calc(${size} * var(--u)));place-content:center;gap:calc(${GALLERY.gapY} * var(--u)) calc(${GALLERY.gapX} * var(--u));text-align:center`;
    for (const { id, name } of CAST.values()) {
      const item = document.createElement("div");
      const frame = createPortraitFrame(`portrait-${id}`);
      frame.element.style.cssText = `width:calc(${size} * var(--u));height:calc(${size} * var(--u))`;
      frame.show(id);
      const label = document.createElement("div");
      label.className = "hud-rival-name";
      label.textContent = name;
      item.append(frame.element, label);
      page.append(item);
    }
    root.append(page);
    return {
      update() {},
      render: () => true,
      resize() {},
      dispose: () => page.remove(),
    };
  };
}

/**
 * A leg of 301 against Berta the piste basher. The player opens with a 180, and she has something to
 * say about it: the shot has her line over her portrait, with the callout still up. Played on, the
 * player busts on 121 with their second visit and checks it out with their third.
 */
export function banter(): SceneFactory {
  const berta = opponentAt("piste-basher", { average: 76, checkoutRate: 0.35 });
  return scripted(
    createThrowScene({
      throw: STEADY,
      seats: [HUMAN_SEAT, { kind: "ai", ...berta }],
      match: { startScore: 301 },
    }),
    {
      aims: [
        { fromMs: 0, at: bed("T20").aim },
        { fromMs: 15_600, at: bed("T15").aim },
        { fromMs: 16_600, at: bed("D8").aim },
      ],
      // Her visits take from about 3.3 s to 7.5 s and from 10.2 s to 14.4 s, with the shot's seed.
      throwsAtMs: [500, 1000, 1500, 8000, 8500, 15_200, 16_200, 17_200],
    },
  );
}
