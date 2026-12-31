import { invertedEffects } from "@codemirror/commands";
import { MapMode, StateEffect, StateField, type ChangeDesc } from "@codemirror/state";

export type BreakWidth = 1 | 2;

interface TypedBreak {
  from: number;
  width: BreakWidth;
}

function mapBreak(from: number, width: BreakWidth, changes: ChangeDesc): number | null {
  const start = changes.mapPos(from, 1, MapMode.TrackAfter);
  const end = changes.mapPos(from + width, -1, MapMode.TrackBefore);
  return start !== null && end === start + width ? start : null;
}

export const recordBreaks = StateEffect.define<readonly TypedBreak[]>({
  map(breaks, changes) {
    const mapped: TypedBreak[] = [];
    for (const { from, width } of breaks) {
      const start = mapBreak(from, width, changes);
      if (start !== null) mapped.push({ from: start, width });
    }
    return mapped.length ? mapped : undefined;
  },
});

// A run of newlines can contain both soft breaks and paragraph boundaries.
// Keep their kinds in the editor state while the corresponding text survives.
export const typedBreaks = StateField.define<ReadonlyMap<number, BreakWidth>>({
  create: () => new Map(),
  update(current, transaction) {
    const added = transaction.effects.flatMap(effect => effect.is(recordBreaks) ? effect.value : []);
    if (!added.length && (!current.size || !transaction.docChanged)) return current;

    const next = new Map<number, BreakWidth>();
    for (const [from, width] of current) {
      const start = mapBreak(from, width, transaction.changes);
      if (start !== null) next.set(start, width);
    }
    for (const { from, width } of added) {
      if (transaction.newDoc.sliceString(from, from + width) !== "\n".repeat(width)) continue;
      if (next.get(from - 1) === 2) next.delete(from - 1);
      if (width === 2) next.delete(from + 1);
      next.set(from, width);
    }
    return next;
  },
  provide: field => invertedEffects.of(transaction => {
    const previous = transaction.startState.field(field, false);
    const current = transaction.state.field(field, false);
    if (!previous?.size || !current || previous === current) return [];

    const restore: TypedBreak[] = [];
    for (const [from, width] of previous) {
      const start = mapBreak(from, width, transaction.changes);
      if (start === null || current.get(start) !== width) restore.push({ from, width });
    }
    return restore.length ? [recordBreaks.of(restore)] : [];
  }),
});
