import { describe, expect, it } from 'vitest';
import { DEFAULT_NODE_NAME, NODE_NAME_PATTERN, NODE_TEMPLATES, STARTER_CODE, templateById } from './nodeTemplates';

describe('node templates', () => {
  it('are three: one that sends, one that receives, one that does both', () => {
    expect(NODE_TEMPLATES.map((t) => [t.id, t.label])).toEqual([
      ['talker', '送るだけ'],
      ['listener', '受けるだけ'],
      ['converter', '受けて加工して送る'],
    ]);
  });

  it('each have a name the runner accepts, used as the ROS node name in the code', () => {
    for (const template of NODE_TEMPLATES) {
      expect(template.name).toMatch(NODE_NAME_PATTERN);
      expect(template.code).toContain(`super().__init__('${template.name}')`);
      expect(template.description).not.toBe('');
    }
    expect(new Set(NODE_TEMPLATES.map((t) => t.name)).size).toBe(3);
  });

  it('each end cleanly when stopped, and are plain ASCII-safe Python files ending in a newline', () => {
    for (const template of NODE_TEMPLATES) {
      expect(template.code).toContain('except (KeyboardInterrupt, ExternalShutdownException):');
      expect(template.code.endsWith('\nmain()\n')).toBe(true);
      expect(template.code).not.toContain('\t');
    }
  });

  it('use the topics their descriptions promise', () => {
    expect(templateById('talker').code).toContain("'/my_node/value'");
    expect(templateById('listener').code).toContain("'/sensors/front/distance'");
    const converter = templateById('converter').code;
    expect(converter).toContain("'/sensors/front/distance'");
    expect(converter).toContain("'/my_converter/near'");
    expect(converter).toContain('Bool');
  });

  it('start the editor with the one that sends', () => {
    expect(DEFAULT_NODE_NAME).toBe(templateById('talker').name);
    expect(STARTER_CODE).toBe(templateById('talker').code);
  });

  it('refuse an unknown template', () => {
    expect(() => templateById('nope')).toThrow(/unknown/);
  });
});
