import type { ChecklistItem, ItemResponse, ScoringScheme, Section, TemplateSnapshot } from './types';

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export type Responses = Record<string, ItemResponse>;

export function isVisible(item: ChecklistItem, responses: Responses): boolean {
  if (!item.active) return false;
  if (!item.showIfItemId) return true;
  return responses[item.showIfItemId]?.result === item.showIfValue;
}

export function isAnswered(response: ItemResponse | undefined): boolean {
  return !!response && response.result.trim() !== '';
}

/**
 * Achieved fraction (0–1) for one result, or null when the result is not scored
 * (not applicable, free text, or unanswered).
 */
export function resultFactor(item: ChecklistItem, result: string): number | null {
  if (result.trim() === '') return null;
  switch (item.responseType) {
    case 'pass_fail':
      return result === 'pass' ? 1 : 0;
    case 'yes_no_na':
      return result === 'na' ? null : result === 'yes' ? 1 : 0;
    case 'rating_1_5':
      return Number(result) / 5;
    case 'numeric': {
      const n = Number(result);
      if (!Number.isFinite(n)) return null;
      return (item.min === null || n >= item.min) && (item.max === null || n <= item.max) ? 1 : 0;
    }
    case 'text':
      return null;
  }
}

export function isNonconforming(item: ChecklistItem, result: string, scheme: ScoringScheme): boolean {
  const factor = resultFactor(item, result);
  if (factor === null) return false;
  if (item.responseType === 'rating_1_5') return Number(result) <= scheme.ratingFailAtOrBelow;
  return factor < 1;
}

export function itemPoints(item: ChecklistItem, response: ItemResponse | undefined): number | null {
  const f = resultFactor(item, response?.result ?? '');
  return f === null ? null : round2(f * item.weight);
}

export interface Score {
  earned: number;
  possible: number;
  /** null when nothing scorable has been answered. */
  percent: number | null;
}

export function scoreItems(items: ChecklistItem[], responses: Responses): Score {
  let earned = 0;
  let possible = 0;
  for (const item of items) {
    if (!isVisible(item, responses)) continue;
    const factor = resultFactor(item, responses[item.id]?.result ?? '');
    if (factor === null) continue;
    earned += factor * item.weight;
    possible += item.weight;
  }
  return { earned: round2(earned), possible: round2(possible), percent: possible > 0 ? round2((earned / possible) * 100) : null };
}

export const allItems = (sections: Section[]): ChecklistItem[] => sections.flatMap((s) => s.items);

export interface Progress {
  total: number;
  answered: number;
  percent: number;
  missing: string[];
}

/** Completion over visible items, plus every unmet required/conditional rule. */
export function checklistProgress(snapshot: TemplateSnapshot, responses: Responses): Progress {
  const visible = allItems(snapshot.sections).filter((i) => isVisible(i, responses));
  const missing: string[] = [];
  let answered = 0;
  for (const item of visible) {
    const r = responses[item.id];
    if (!isAnswered(r)) {
      if (item.required) missing.push(`${item.code}: a result is required`);
      continue;
    }
    answered++;
    if (!r || !isNonconforming(item, r.result, snapshot.scoring)) continue;
    if (item.noteRequiredOnFail && !r.note.trim()) missing.push(`${item.code}: observation note required for a nonconforming result`);
    if (item.evidenceRequiredOnFail && !r.evidenceRef.trim()) missing.push(`${item.code}: evidence reference required for a nonconforming result`);
  }
  return { total: visible.length, answered, percent: visible.length ? Math.round((answered / visible.length) * 100) : 0, missing };
}

export const RESULT_OPTIONS: Record<string, { value: string; label: string }[]> = {
  pass_fail: [
    { value: 'pass', label: 'Pass' },
    { value: 'fail', label: 'Fail' },
  ],
  yes_no_na: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
    { value: 'na', label: 'N/A' },
  ],
  rating_1_5: ['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v })),
};

export function resultLabel(item: ChecklistItem, result: string): string {
  if (!result) return 'Not answered';
  return RESULT_OPTIONS[item.responseType]?.find((o) => o.value === result)?.label ?? result;
}
