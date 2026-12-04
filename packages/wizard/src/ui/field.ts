import type { Key } from "ink";

/** A one-line text input: its characters (code points, so emoji move as one) and the cursor. */
export type Field = { chars: string[]; cursor: number };

export type FieldKey = Pick<
  Key,
  "leftArrow" | "rightArrow" | "home" | "end" | "backspace" | "delete" | "ctrl" | "meta"
>;

export const emptyField = (): Field => ({ chars: [], cursor: 0 });

export const fieldText = (field: Field): string => field.chars.join("");

/**
 * Applies one keypress (or one pasted chunk) to `field`. Left/right, Home/End
 * and Ctrl-A/Ctrl-E move; Backspace deletes before the cursor; Ctrl-U deletes
 * everything before it. Pasted text is inserted whole, minus newlines and
 * control characters. Any other key leaves the field as it was.
 */
export function editField(field: Field, input: string, key: FieldKey): Field {
  const { chars, cursor } = field;
  if (key.leftArrow) return { chars, cursor: Math.max(0, cursor - 1) };
  if (key.rightArrow) return { chars, cursor: Math.min(chars.length, cursor + 1) };
  if (key.home || (key.ctrl && input === "a")) return { chars, cursor: 0 };
  if (key.end || (key.ctrl && input === "e")) return { chars, cursor: chars.length };
  if (key.backspace || key.delete) {
    if (cursor === 0) return field;
    return { chars: [...chars.slice(0, cursor - 1), ...chars.slice(cursor)], cursor: cursor - 1 };
  }
  if (key.ctrl && input === "u") return { chars: chars.slice(cursor), cursor: 0 };
  if (key.ctrl || key.meta || !input) return field;
  const typed = Array.from(input.replace(/[\r\n]/g, "").replace(/[\u0000-\u001f\u007f]/g, ""));
  if (typed.length === 0) return field;
  return {
    chars: [...chars.slice(0, cursor), ...typed, ...chars.slice(cursor)],
    cursor: cursor + typed.length,
  };
}
