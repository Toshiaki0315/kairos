import { describe, expect, it } from 'vitest';
import { DEFAULT_NODE_NAME, NODE_NAME_PATTERN, NODE_TEMPLATES, STARTER_CODE, templateById } from './nodeTemplates';

describe('node templates', () => {
  it('are six: from one that only sends to those that drive a base', () => {
    expect(NODE_TEMPLATES.map((t) => [t.id, t.label])).toEqual([
      ['talker', '送るだけ'],
      ['listener', '受けるだけ'],
      ['converter', '受けて加工して送る'],
      ['sonar', '超音波の距離を cm に直す'],
      ['stopper', '近づいたら止まる'],
      ['avoider', 'よけて走る'],
    ]);
  });

  it('each have a name the runner accepts, used as the ROS node name in the code', () => {
    for (const template of NODE_TEMPLATES) {
      expect(template.name).toMatch(NODE_NAME_PATTERN);
      expect(template.code).toContain(`super().__init__('${template.name}')`);
      expect(template.description).not.toBe('');
    }
    expect(new Set(NODE_TEMPLATES.map((t) => t.name)).size).toBe(NODE_TEMPLATES.length);
  });

  it('each end cleanly when stopped, and are plain ASCII-safe Python files ending in a newline', () => {
    for (const template of NODE_TEMPLATES) {
      expect(template.code).toContain('except (KeyboardInterrupt, ExternalShutdownException):');
      expect(template.code.endsWith("\nif __name__ == '__main__':\n    main()\n")).toBe(true);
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

  it('read an ultrasonic sensor as a Range in metres, and send it on in cm, out-of-range readings included', () => {
    const sonar = templateById('sonar').code;
    expect(sonar).toContain('from sensor_msgs.msg import Range');
    expect(sonar).toContain("self.create_subscription(Range, '/ultrasonics/rear/range'");
    expect(sonar).toContain("self.create_publisher(Float32, '/my_sonar/distance'");
    expect(sonar).toContain('message.range * 100.0');
    // +inf (no echo) and -inf (too near) are turned into the far and near ends of what it measures.
    expect(sonar).toContain('math.isinf(message.range)');
    expect(sonar).toContain('message.max_range * 100.0');
    expect(sonar).toContain('message.min_range * 100.0');
    expect(templateById('sonar').description).toContain('extra_sensor_topics');
  });

  it.each([
    ['stopper', ['STOP_M = 0.6', 'SPEED = 0.5']],
    ['avoider', ['NEAR_M = 0.6', 'CLEAR_M = 0.9', 'SPEED = 0.5', 'TURN = 1.0']],
  ])('drive the base of the sample by its ultrasonic sensor, with the numbers to try on top: %s', (id, constants) => {
    const { code } = templateById(id);
    expect(code).toContain("self.create_publisher(Twist, '/diff_drives/rover/cmd_vel', 10)");
    expect(code).toContain("self.create_subscription(Range, '/ultrasonics/front/range', self.on_range, 10)");
    for (const constant of constants) expect(code.slice(0, code.indexOf('class '))).toContain(`\n${constant}`);
  });

  it('start the editor with the one that sends', () => {
    expect(DEFAULT_NODE_NAME).toBe(templateById('talker').name);
    expect(STARTER_CODE).toBe(templateById('talker').code);
  });

  it('refuse an unknown template', () => {
    expect(() => templateById('nope')).toThrow(/unknown/);
  });
});
