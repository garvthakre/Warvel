import { describe, expect, it } from 'vitest';
import characters from '../data/characters.json';
import { validateCharacters } from '../../scripts/validate-characters';

function cloneCleanDataset() {
  return characters.map((entry) => {
    const copy: Record<string, unknown> = { ...entry };
    delete copy.placeholder;
    return copy as typeof entry;
  });
}

describe('validateCharacters', () => {
  it('passes placeholder dataset in dev mode and fails in production mode', () => {
    const withPlaceholder: Array<Record<string, unknown>> = cloneCleanDataset();
    withPlaceholder[0] = { ...withPlaceholder[0], placeholder: true };

    const devResult = validateCharacters(withPlaceholder, { allowPlaceholder: true });
    expect(devResult.valid).toBe(true);
    expect(devResult.errors).toEqual([]);

    const prodResult = validateCharacters(withPlaceholder, { allowPlaceholder: false });
    expect(prodResult.valid).toBe(false);
    expect(prodResult.errors.some((e) => e.includes('placeholder=true'))).toBe(true);
  });

  it('passes production dataset in production mode', () => {
    expect(validateCharacters(characters, { allowPlaceholder: false })).toEqual({
      valid: true,
      errors: [],
    });
  });

  it('fails rule 1 when total stats are below 20 or above 24', () => {
    const low = cloneCleanDataset();
    low[0] = { ...low[0], strength: 7, intellect: 5, speed: 5, magic: 2 }; // 19
    expect(validateCharacters(low).errors.some((e) => e.includes('total stats'))).toBe(true);

    const high = cloneCleanDataset();
    high[0] = { ...high[0], strength: 10, intellect: 6, speed: 6, magic: 3 }; // 25
    expect(validateCharacters(high).errors.some((e) => e.includes('total stats'))).toBe(true);
  });

  it('fails rule 2 when highest stat is < 7 or tied', () => {
    const lowMax = cloneCleanDataset();
    lowMax[0] = { ...lowMax[0], strength: 6, intellect: 6, speed: 5, magic: 4 }; // 21, max 6
    expect(validateCharacters(lowMax).errors.some((e) => e.includes('highest stat'))).toBe(true);

    const tiedMax = cloneCleanDataset();
    tiedMax[0] = { ...tiedMax[0], strength: 8, intellect: 8, speed: 3, magic: 2 }; // tied 8
    expect(
      validateCharacters(tiedMax).errors.some((e) => e.includes('exceed second highest'))
    ).toBe(true);
  });

  it('fails rule 3 when lowest stat is < 2, > 5, or tied', () => {
    const lowMin = cloneCleanDataset();
    lowMin[0] = { ...lowMin[0], strength: 10, intellect: 6, speed: 5, magic: 1 }; // min 1
    expect(validateCharacters(lowMin).errors.some((e) => e.includes('lowest stat'))).toBe(true);

    const highMin = cloneCleanDataset();
    highMin[0] = { ...highMin[0], strength: 7, intellect: 6, speed: 6, magic: 6 }; // min 6 > 5
    expect(validateCharacters(highMin).errors.some((e) => e.includes('lowest stat'))).toBe(true);

    const minOverFive = cloneCleanDataset();
    minOverFive[0] = { ...minOverFive[0], strength: 8, intellect: 6, speed: 5, magic: 5 }; // tie at 5
    expect(
      validateCharacters(minOverFive).errors.some((e) => e.includes('below second lowest'))
    ).toBe(true);
  });

  it('fails rule 4 when one card dominates another', () => {
    const dominated = cloneCleanDataset();
    // Make hero 2 strictly <= hero 1 on all stats: hero 1 is [9, 5, 6, 2] (total 22)
    dominated[1] = { ...dominated[1], strength: 8, intellect: 5, speed: 5, magic: 2 }; // total 20, <= hero 1 everywhere
    expect(
      validateCharacters(dominated).errors.some((e) => e.includes('Dominance violation'))
    ).toBe(true);
  });

  it('fails rule 5 for hint > 48 chars, numbers in hint, or duplicate ids', () => {
    const longHint = cloneCleanDataset();
    longHint[0] = { ...longHint[0], hint: 'x'.repeat(49) };
    expect(validateCharacters(longHint).errors.some((e) => e.includes('hint must be'))).toBe(true);

    const numericHint = cloneCleanDataset();
    numericHint[0] = { ...numericHint[0], hint: 'Hits with 9 power.' };
    expect(validateCharacters(numericHint).errors.some((e) => e.includes('never contain a number'))).toBe(true);

    const dupId = cloneCleanDataset();
    dupId[1] = { ...dupId[1], id: dupId[0].id };
    expect(validateCharacters(dupId).errors.some((e) => e.includes('duplicate id'))).toBe(true);
  });

  it('fails rule 6 when fewer than 3 heroes or 3 villains exist', () => {
    const clean = cloneCleanDataset();
    const onlyTwoHeroes = [
      ...clean.filter((c) => c.side === 'hero').slice(0, 2),
      ...clean.filter((c) => c.side === 'villain'),
    ];
    expect(
      validateCharacters(onlyTwoHeroes).errors.some((e) => e.includes('At least 3 heroes'))
    ).toBe(true);

    const onlyTwoVillains = [
      ...clean.filter((c) => c.side === 'hero'),
      ...clean.filter((c) => c.side === 'villain').slice(0, 2),
    ];
    expect(
      validateCharacters(onlyTwoVillains).errors.some((e) => e.includes('At least 3 villains'))
    ).toBe(true);
  });
});
