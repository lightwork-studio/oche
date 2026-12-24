import { createLesson, LESSON_STEPS, type LessonTrouble } from "../core/lesson/lesson";
import { type PlaySummary, summarizePlay } from "../core/play/play";
import { hudModel } from "../ui/hud-model";
import { type HudLessonInput, withGuideOn } from "../ui/lesson-model";

const route = (...labels: string[]) => labels.map((label) => ({ label, aim: { x: 0, y: 0 } }));

/** Every line the lesson's strip can say, with its placeholders for the controls. */
export function everyLessonLine(): readonly string[] {
  const { state, config, view } = createLesson();
  const play = summarizePlay(state, config);
  const troubles: readonly (LessonTrouble | null)[] = [null, "missed", "no-breath", "time", "bust"];
  const lefts: readonly Partial<PlaySummary>[] = [
    { scores: [501] },
    { scores: [12] },
    { scores: [40] },
    { scores: [20], checkout: route("D10") },
    { scores: [35], checkout: route("3", "D16") },
    { scores: [35], checkout: null },
    { scores: [0], checkout: null },
  ];
  const lines = new Set<string>();
  for (const step of LESSON_STEPS) {
    for (const trouble of troubles) {
      for (const left of lefts) {
        for (const flags of [
          {},
          { over: true },
          { done: true },
          { done: true, treble: true },
          { answered: true },
        ]) {
          for (const tries of trouble === null ? [0] : [1, 5]) {
            const lesson: HudLessonInput = {
              ...view,
              step,
              trouble,
              tries,
              ...flags,
              number: 1,
              count: LESSON_STEPS.length,
              screen: null,
              paused: false,
              shop: null,
            };
            const hud = hudModel({ ...play, ...left });
            const text = withGuideOn(hud, { title: null, hint: null, lesson }).lesson?.text;
            if (text) lines.add(text);
          }
        }
      }
    }
  }
  return [...lines];
}
