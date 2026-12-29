import { describe, expect, it } from 'vitest';
import { SHORTCUTS, actionFor, stepId } from '../../src/web/shortcuts';

describe('shortcuts', () => {
  it('maps single keys and g-chords', () => {
    expect(actionFor({ key: 'n' }, false)).toBe('new');
    expect(actionFor({ key: '?' }, false)).toBe('help');
    expect(actionFor({ key: 'g' }, false)).toBe('g');
    expect(actionFor({ key: 'p' }, true)).toBe('portfolio');
    expect(actionFor({ key: 'n' }, true)).toBeNull();
    expect(actionFor({ key: 'x' }, false)).toBeNull();
  });
  it('stays out of the way while typing or with a modifier', () => {
    expect(actionFor({ key: 'n', target: { tagName: 'INPUT' } }, false)).toBeNull();
    expect(actionFor({ key: 'j', target: { tagName: 'TEXTAREA' } }, false)).toBeNull();
    expect(actionFor({ key: 'n', target: { tagName: 'DIV', isContentEditable: true } }, false)).toBeNull();
    expect(actionFor({ key: 'n', metaKey: true }, false)).toBeNull();
    expect(actionFor({ key: 'n', target: { tagName: 'BUTTON' } }, false)).toBe('new');
  });
  it('lists every action it can fire exactly once', () => {
    const actions = SHORTCUTS.map((s) => s.action);
    expect(new Set(actions).size).toBe(actions.length);
    for (const s of SHORTCUTS) {
      const keys = s.keys.split(' ');
      expect(actionFor({ key: keys.at(-1)! }, keys.length === 2), s.keys).toBe(s.action);
    }
  });
  it('steps through history and stops at the ends', () => {
    const ids = ['a', 'b', 'c'];
    expect(stepId(ids, 'a', 1)).toBe('b');
    expect(stepId(ids, 'c', 1)).toBe('c');
    expect(stepId(ids, 'a', -1)).toBe('a');
    expect(stepId(ids, '', 1)).toBe('a');
    expect(stepId(ids, '/portfolio', -1)).toBe('c');
    expect(stepId([], 'a', 1)).toBeNull();
  });
});
