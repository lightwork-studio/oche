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
