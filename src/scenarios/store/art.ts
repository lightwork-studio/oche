import * as THREE from "three";
import { NO_MODIFIERS } from "../../core/board/geometry";
import { CAST } from "../../core/content/cast";
import { MM } from "../../render/board/board-mesh";
import { createStage, type Stage } from "../../render/board-scene";
import type { CrowdMoment } from "../../render/crowd/crowd-view";
import { createDartKit, type DartKit, flightPath, poseDart } from "../../render/dart";
import { BOARD_CENTRE_HEIGHT, type VenueId } from "../../render/venue";
import type { SceneFactory, SceneView } from "../../render/view";
import { GAME_NAME } from "../../ui/game-name";
import { createPortraitFrame } from "../../ui/opponent-plate";
import { bed } from "../legs";
import { type Camera, type StorePicture, storePicture, type Title } from "./pictures";
import { TRAILER_CARDS } from "./trailer";
import "../../ui/kit.css";
import "../../ui/hud.css";
import "../../ui/cast.css";
import "./art.css";

/**
 * Draws one of the store's pictures (`pictures.ts`): the game's own room, board, darts and crowd from a
 * camera of the picture's own, or the kit's wood and the cast's portraits, with the game's name over it as the
 * title screen paints it. The room lives on as time moves, for the last shot of the trailer.
 */
export function storeArt(): SceneFactory {
  return ({ root, seed }) => {
    const picture = storePicture(seed);
    const page = element("hud store-art");
    // A see-through picture has nothing behind it, the page's own dark included.
    if (picture.clear) {
      for (const ground of [document.documentElement, document.body])
        ground.style.background = "none";
    }
    const room = picture.camera === undefined ? null : roomOf(root, picture, picture.camera);
    if (picture.scene === "regulars") page.append(everybody(picture.width));
    const card = TRAILER_CARDS.find((c) => c.name === picture.name);
    if (card !== undefined) page.append(cardOf(card.text));
    if (picture.dark !== undefined) {
      const dark = element("store-dark");
      dark.style.setProperty("--to", `${picture.dark * 100}%`);
      page.append(dark);
    }
    root.append(page);
    if (picture.title !== null) paintName(page, picture, picture.title);
    return {
      update: (dtMs) => room?.update(dtMs),
      render: (again) => room?.render(again) ?? true,
      resize: (width, height) => room?.resize(width, height),
      dispose() {
        room?.dispose();
        page.remove();
      },
    };
  };
}

interface Room {
  readonly venue: VenueId;
  /** The scene's clock as the picture is taken, which says where the smoke and the follow spots are. */
  readonly timeMs: number;
  readonly crowd: (sinceMs: number) => CrowdMoment;
}

const REST = { reactions: [], lean: 0, energy: 0.3 };

const ROOMS: Readonly<Record<"hall" | "throw", Room>> = {
  // The hall a second after the darts that won the season: arms up, and confetti all over it.
  hall: {
    venue: "league-final",
    timeMs: 3100,
    crowd: (sinceMs) => ({
      mood: {
        reactions: [{ kind: "cheer", size: 1, ageMs: 1000, endingMs: null }],
        lean: 0,
        energy: 1,
      },
      fanfares: [{ kind: "run", ageMs: 2300 + sinceMs }],
    }),
  },
  // At a minute the smoke is off to the side.
  throw: { venue: "back-room", timeMs: 60_000, crowd: () => ({ mood: REST, fanfares: [] }) },
};

function roomOf(root: HTMLElement, picture: StorePicture, view: Camera): SceneView {
  const { venue, timeMs, crowd } = ROOMS[picture.scene === "throw" ? "throw" : "hall"];
  const stage = createStage(root, NO_MODIFIERS, venue);
  const kit = createDartKit({ reflections: stage.reflections });
  const place = picture.scene === "throw" ? throwOf(stage, kit) : maximumOf(stage, kit);
  let sinceMs = 0;
  return {
    update(dtMs) {
      sinceMs += dtMs;
    },
    render() {
      stage.showRoom({
        timeMs: timeMs + sinceMs,
        level: picture.light ?? 1,
        reducedMotion: false,
        crowd: crowd(sinceMs),
      });
      stage.render();
      return true;
    },
    resize(width, height) {
      stage.resize(width, height);
      const { camera } = stage;
      const [x, y, z] = view.eye;
      camera.position.set(x, BOARD_CENTRE_HEIGHT + y, z);
      camera.lookAt(0, BOARD_CENTRE_HEIGHT, 0);
      camera.fov = view.fov;
      // The camera looks at the board's centre, and the picture is moved so that this is where it should be.
      const { aspect } = camera;
      const [bx, by] = view.board;
      camera.setViewOffset(aspect, 1, (0.5 - bx) * aspect, 0.5 - by, aspect, 1);
      camera.updateMatrixWorld();
      place();
    },
    dispose() {
      kit.dispose();
      stage.dispose();
    },
  };
}

/** Puts a dart of `kit` in the board near the treble 20, `dx` and `dy` millimetres from its middle. */
function stick(stage: Stage, kit: DartKit, dx: number, dy: number, roll: number): void {
  const { x, y } = bed("T20").aim;
  const dart = kit.create();
  const at = new THREE.Vector3((x + dx) * MM, BOARD_CENTRE_HEIGHT + (y + dy) * MM, 0);
  poseDart(dart, flightPath(new THREE.Vector3(0.1, BOARD_CENTRE_HEIGHT - 0.05, 1.8), at), 1, roll);
  stage.scene.add(dart);
}

/** Three darts in the treble 20. */
function maximumOf(stage: Stage, kit: DartKit): () => void {
  stick(stage, kit, -6, 0, 0.5);
  stick(stage, kit, 5, 1, 1.5);
  stick(stage, kit, 0, -2, 2.5);
  return () => {};
}

/**
 * One dart in the treble 20 and the next on its way, so near the camera that it fills the lower left. It is
 * placed where it should show: its point and its flights in the picture, with how far away each is.
 */
function throwOf(stage: Stage, kit: DartKit): () => void {
  stick(stage, kit, -5, 1, 0.5);
  const dart = kit.create();
  stage.scene.add(dart);
  const { camera } = stage;
  const at = (x: number, y: number, metres: number): THREE.Vector3 =>
    new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .setLength(metres)
      .add(camera.position);
  return () => {
    const point = at(0.6, 0.5, 0.6);
    const along = point.clone().sub(at(0.2, 0.8, 0.25));
    dart.position.copy(point);
    dart.scale.setScalar(along.length() / DART_LENGTH);
    dart.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), along.normalize());
    dart.rotateZ(0.75);
  };
}

/** From a dart's point to the end of its flights, in metres. */
const DART_LENGTH = 0.142;

/** Every portrait of the cast, six to a row, edge to edge over a picture `width` pixels wide. */
function everybody(width: number): HTMLElement {
  const wall = element("store-wall");
  wall.style.setProperty("--cell", `${width / 6}px`);
  for (const { id } of CAST.values()) {
    const frame = createPortraitFrame(`portrait-${id}`);
    frame.show(id);
    wall.append(frame.element);
  }
  return wall;
}

/** What lies under the name's letters, from the back: how far down in `em`, how soft, and its colour. */
const UNDER_THE_NAME = [
  { down: 0.15, soft: 0.35, colour: "rgba(0, 0, 0, 0.6)" },
  { down: 0.09, soft: 0, colour: "rgba(30, 16, 4, 0.8)" },
  { down: 0.045, soft: 0, colour: "#5a360c" },
];
/** How far the soft shadow reaches in a see-through picture, as a share of that: it has to end inside it. */
const SOFT_IF_CLEAR = 0.4;
/** Room round the letters for the soft shadow, in `em`. */
const NAME_MARGIN = 0.6;

/**
 * Paints the game's name on `page`, as wide as its place in the picture says. On a canvas without the GPU: the
 * browser draws letters this large a shade differently on every load when they are text on the page.
 */
function paintName(page: HTMLElement, picture: StorePicture, title: Title): void {
  const { width, height } = picture;
  const canvas = document.createElement("canvas");
  canvas.className = "store-title";
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("no 2D canvas for the store's title");
  const style = getComputedStyle(page);
  // The fonts are there before a scene starts (`boot.ts`), so the letters have their width already.
  const write = (em: number): TextMetrics => {
    ctx.font = `400 ${em}px ${style.getPropertyValue("--kit-font-sign")}`;
    ctx.letterSpacing = `${0.02 * em}px`;
    return ctx.measureText(GAME_NAME);
  };
  const em = (100 * title.width * width) / write(100).width;
  const margin = Math.ceil(NAME_MARGIN * em);
  canvas.width = Math.ceil(title.width * width) + 2 * margin;
  canvas.height = Math.ceil(em) + 2 * margin;
  const { fontBoundingBoxAscent: over, fontBoundingBoxDescent: under } = write(em);
  // Where the letters stand in a line as high as the font's size, as in a line of the page.
  const base = Math.round(margin + (em + over - under) / 2);
  for (const { down, soft, colour } of UNDER_THE_NAME) {
    // The letters themselves are painted out of sight, and only their shadow falls on the canvas.
    ctx.shadowColor = colour;
    ctx.shadowBlur = soft * em * (picture.clear === true ? SOFT_IF_CLEAR : 1);
    ctx.shadowOffsetX = 2 * canvas.width;
    ctx.shadowOffsetY = down * em;
    ctx.fillText(GAME_NAME, margin - 2 * canvas.width, base);
  }
  ctx.shadowColor = "transparent";
  ctx.fillStyle = style.getPropertyValue("--kit-brass");
  ctx.fillText(GAME_NAME, margin, base);

  const left = Math.round((title.x - title.width / 2) * width);
  const top = Math.round(title.y * height - em / 2);
  if (picture.scene === "regulars") page.append(plankFor(left, top, title.width * width, em));
  canvas.style.left = `${left - margin}px`;
  canvas.style.top = `${top - margin}px`;
  page.append(canvas);
}

/** A plank behind the name, where there is no dark behind it. */
function plankFor(left: number, top: number, width: number, em: number): HTMLElement {
  const plank = element("store-plank");
  Object.assign(plank.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${em}px`,
    fontSize: `${em}px`,
  });
  return plank;
}

function cardOf(text: string): HTMLElement {
  const card = element("hud-panel store-card");
  const line = element("store-card-line");
  line.textContent = text;
  card.append(line);
  return card;
}

function element(className: string): HTMLElement {
  const made = document.createElement("div");
  made.className = className;
  return made;
}
