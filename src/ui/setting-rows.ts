/** A settings row with a name and a switch. */
export function toggle(
  label: string,
  testId: string,
): { row: HTMLLabelElement; input: HTMLInputElement } {
  const { row } = settingRow(label);
  row.classList.add("hud-toggle");
  const input = document.createElement("input");
  input.className = "hud-switch";
  input.dataset.testid = testId;
  input.type = "checkbox";
  row.append(input);
  return { row, input };
}

/** A settings row with a name and a list to pick one of `options` from: what is kept, and what it says. */
export function choice<T extends string>(
  label: string,
  testId: string,
  options: readonly (readonly [T, string])[],
): {
  readonly row: HTMLLabelElement;
  readonly input: HTMLSelectElement;
  picked(): T | undefined;
  pick(value: T): void;
} {
  const { row } = settingRow(label);
  const input = document.createElement("select");
  input.className = "hud-select";
  input.dataset.testid = testId;
  input.append(
    ...options.map(([value, text]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      return option;
    }),
  );
  row.append(input);
  return {
    row,
    input,
    picked: () => options[input.selectedIndex]?.[0],
    pick: (value) => {
      input.selectedIndex = options.findIndex(([one]) => one === value);
    },
  };
}

/** A line under a setting that says what it does. */
export function settingNote(text: string, testId?: string): HTMLElement {
  const note = document.createElement("div");
  note.className = "hud-setting-note";
  if (testId !== undefined) note.dataset.testid = testId;
  note.textContent = text;
  return note;
}

/** A settings row with only its name. The control goes in after it. */
export function settingRow(label: string): { row: HTMLLabelElement; name: HTMLSpanElement } {
  const row = document.createElement("label");
  row.className = "hud-setting";
  const name = document.createElement("span");
  name.className = "hud-setting-name";
  name.textContent = label;
  row.append(name);
  return { row, name };
}
