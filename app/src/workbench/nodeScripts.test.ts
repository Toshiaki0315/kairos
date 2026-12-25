import { describe, expect, it } from 'vitest';
import { MAX_CODE_BYTES as RUNNER_LIMIT } from '../../electron/nodes/PythonNodeRunner';
import {
  MAX_CODE_BYTES,
  MAX_SCRIPTS,
  addFile,
  addScript,
  canRunCode,
  codeMark,
  defaultScripts,
  lengthProblem,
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

describe('addFile', () => {
  const named = (path: string, scripts: NodeScript[] = [script('a', 'my_node')]) => addFile(scripts, path, 'x').at(-1)!.name;

  it('adds the code of a file under the name of the file, and leaves the other scripts as they are', () => {
    const before = [script('a', 'my_node')];
    const scripts = addFile(before, '/robot/my_stopper.py', 'print(2)\n');

    expect(scripts).toEqual([...before, { id: expect.any(String), name: 'my_stopper', code: 'print(2)\n' }]);
    expect(scripts[1].id).not.toBe('a');
  });

  it('numbers a name that is taken, and does not touch the code for that', () => {
    const scripts = addFile([script('a', 'my_stopper')], '/robot/my_stopper.py', "super().__init__('my_stopper')");

    expect(scripts[1]).toMatchObject({ name: 'my_stopper_2', code: "super().__init__('my_stopper')" });
  });

  it.each([
    ['/robot/MyStopper.py', 'mystopper'],
    ['/robot/my-stopper v2.py', 'my_stopper_v2'],
    ['/robot/archive.tar.PY', 'archive_tar'],
    ['/robot/2wheels.py', 'node_2wheels'],
    ['/robot/_private.py', 'private'],
    ['/robot/止まる.py', 'my_node_2'],
    ['C:\\robot\\stopper.py', 'stopper'],
    [`/robot/${'a'.repeat(60)}.py`, 'a'.repeat(40)],
  ])('makes a name a node can have out of %s', (path, name) => {
    expect(named(path)).toBe(name);
  });

  it('keeps a name within its length also with a number', () => {
    const long = 'a'.repeat(40);
    expect(named(`/robot/${long}.py`, [script('a', long)])).toBe(`${'a'.repeat(38)}_2`);
  });

  it('ends the lines as the editor does, so that opening the file does not count as a change', () => {
    expect(addFile([], '/a.py', 'a\r\nb\rc\n').at(-1)!.code).toBe('a\nb\nc\n');
  });

  it('adds nothing beyond the limit', () => {
    const full = Array.from({ length: MAX_SCRIPTS }, (_, i) => script(`id${i}`, `node_${i}`));
    expect(addFile(full, '/a.py', 'x')).toEqual(full);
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

  it('drops entries that are not scripts, have a bad name, or repeat a name or an id', () => {
    const stored = JSON.stringify([
      script('a', 'one'),
      { id: 'b', name: 'two' },
      script('c', 'Bad Name'),
      script('d', 'one'),
      script('a', 'three'),
      'text',
      script('f', 'four'),
    ]);
    expect(parseScripts(stored).map((s) => s.name)).toEqual(['one', 'four']);
  });

  it('keeps a script that is too long to run: it can still be shortened or saved to a file', () => {
    const scripts = [script('a', 'huge', 'x'.repeat(MAX_CODE_BYTES + 1)), script('b', 'small')];
    expect(parseScripts(serializeScripts(scripts))).toEqual(scripts);
  });

  it('keeps at most the limit', () => {
    const many = Array.from({ length: MAX_SCRIPTS + 5 }, (_, i) => script(`id${i}`, `node_${i}`));
    expect(parseScripts(JSON.stringify(many))).toHaveLength(MAX_SCRIPTS);
  });
});

describe('lengthProblem / canRunCode', () => {
  it('has the limit of what runs the code', () => {
    expect(MAX_CODE_BYTES).toBe(RUNNER_LIMIT);
  });

  it('accepts code up to the limit', () => {
    const fits = 'x'.repeat(MAX_CODE_BYTES);
    expect(lengthProblem(fits)).toBeNull();
    expect(canRunCode(fits)).toBe(true);
  });

  it('says how long code beyond the limit is, never as if it were within it', () => {
    const over = 'x'.repeat(MAX_CODE_BYTES + 1);
    expect(lengthProblem(over)).toBe('コードが長すぎて実行できません（いま 64.1 KiB。64 KiB まで）');
    expect(canRunCode(over)).toBe(false);
  });

  it('counts bytes, as the runner does', () => {
    expect(lengthProblem('あ'.repeat(MAX_CODE_BYTES / 2))).toContain('いま 96 KiB');
  });

  it('does not run code with nothing in it', () => {
    expect(canRunCode(' \n')).toBe(false);
    expect(lengthProblem(' \n')).toBeNull();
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
