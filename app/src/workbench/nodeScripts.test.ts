import { describe, expect, it } from 'vitest';
import {
  MAX_SCRIPTS,
  addScript,
  codeMark,
  defaultScripts,
  nameProblem,
  parseScripts,
  removeScript,
  serializeScripts,
  updateScript,
  type NodeScript,
} from './nodeScripts';
import { templateById } from './nodeTemplates';

const script = (id: string, name: string, code = 'print(1)\n'): NodeScript => ({ id, name, code });

describe('defaultScripts', () => {
  it('starts with one script: the template that sends', () => {
    const scripts = defaultScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatchObject({ name: 'my_node', code: templateById('talker').code });
  });
});

describe('addScript', () => {
  it('adds a script from a template, under the template\'s name', () => {
    const scripts = addScript([script('a', 'my_node')], templateById('listener'));
    expect(scripts.map((s) => s.name)).toEqual(['my_node', 'my_listener']);
    expect(scripts[1].code).toBe(templateById('listener').code);
    expect(scripts[1].id).not.toBe('a');
  });

  it('numbers the name when it is taken, and puts the new name into the code', () => {
    const template = templateById('talker');
    const scripts = addScript(addScript([script('a', 'my_node')], template), template);

    expect(scripts.map((s) => s.name)).toEqual(['my_node', 'my_node_2', 'my_node_3']);
    // Two ROS nodes with one name would be hard to tell apart in the graph.
    expect(scripts[1].code).toContain("super().__init__('my_node_2')");
    expect(scripts[2].code).toContain("super().__init__('my_node_3')");
  });

  it('gives every script its own id', () => {
    let scripts = defaultScripts();
    for (let i = 0; i < 5; i++) scripts = addScript(scripts, templateById('talker'));
    expect(new Set(scripts.map((s) => s.id)).size).toBe(6);
  });

  it('adds nothing beyond the limit', () => {
    let scripts = defaultScripts();
    for (let i = 0; i < MAX_SCRIPTS + 3; i++) scripts = addScript(scripts, templateById('talker'));
    expect(scripts).toHaveLength(MAX_SCRIPTS);
  });
});

describe('updateScript / removeScript', () => {
  const scripts = [script('a', 'one'), script('b', 'two')];

  it('changes only the script that is named', () => {
    expect(updateScript(scripts, 'b', { code: 'x' })).toEqual([script('a', 'one'), script('b', 'two', 'x')]);
    expect(updateScript(scripts, 'a', { name: 'uno' })[0].name).toBe('uno');
  });

  it('removes a script, but never the last one', () => {
    expect(removeScript(scripts, 'a')).toEqual([script('b', 'two')]);
    expect(removeScript([script('a', 'one')], 'a')).toEqual([script('a', 'one')]);
  });
});

describe('nameProblem', () => {
  const scripts = [script('a', 'one'), script('b', 'two')];

  it('accepts a valid name no other script has', () => {
    expect(nameProblem(scripts, 'a', 'one')).toBeNull();
    expect(nameProblem(scripts, 'a', 'three')).toBeNull();
  });

  it('says what a name may be', () => {
    expect(nameProblem(scripts, 'a', 'My Node')).toContain('小文字で始め');
    expect(nameProblem(scripts, 'a', '')).toContain('小文字で始め');
  });

  it('refuses a name another script has', () => {
    expect(nameProblem(scripts, 'a', 'two')).toBe('同じ名前のノードがあります');
  });
});

describe('parseScripts / serializeScripts', () => {
  it('reads back what was saved', () => {
    const scripts = [script('a', 'one'), script('b', 'two', 'print("日本語")\n')];
    expect(parseScripts(serializeScripts(scripts))).toEqual(scripts);
  });

  it.each([
    ['nothing saved', null],
    ['broken JSON', '{'],
    ['not a list', '{"a":1}'],
    ['an empty list', '[]'],
  ])('falls back to the default for %s', (_label, stored) => {
    expect(parseScripts(stored)).toEqual(defaultScripts());
  });

  it('drops entries that are not scripts, have a bad name, repeat a name or an id, or are too long', () => {
    const stored = JSON.stringify([
      script('a', 'one'),
      { id: 'b', name: 'two' },
      script('c', 'Bad Name'),
      script('d', 'one'),
      script('a', 'three'),
      script('e', 'huge', 'x'.repeat(70_000)),
      'text',
      script('f', 'four'),
    ]);
    expect(parseScripts(stored).map((s) => s.name)).toEqual(['one', 'four']);
  });

  it('keeps at most the limit', () => {
    const many = Array.from({ length: MAX_SCRIPTS + 5 }, (_, i) => script(`id${i}`, `node_${i}`));
    expect(parseScripts(JSON.stringify(many))).toHaveLength(MAX_SCRIPTS);
  });
});

describe('codeMark', () => {
  it('is six digits that stay the same for the same code, and differ for another', () => {
    const marks = ['print(1)\n', 'print(2)\n', 'print(1)', '# 日本語', ''].map(codeMark);

    for (const mark of marks) expect(mark).toMatch(/^[0-9a-f]{6}$/);
    expect(new Set(marks).size).toBe(marks.length);
    expect(codeMark('print(1)\n')).toBe(marks[0]);
  });
});
