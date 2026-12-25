// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { TopicInjector, type InjectorPreset } from './TopicInjector';

const TOPICS = [
  { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
  { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' },
  { name: '/chatter', type: 'std_msgs/msg/String' },
];

function setup(options: { connected?: boolean; preset?: InjectorPreset | null } = {}) {
  const client = new FakeRosClient();
  const props = { client, connected: options.connected ?? true, topics: TOPICS };
  const utils = render(<TopicInjector {...props} preset={options.preset ?? null} />);
  const rerender = (preset: InjectorPreset | null) => utils.rerender(<TopicInjector {...props} preset={preset} />);
  return { ...utils, client, rerender };
}

const topicInput = () => screen.getByRole('combobox', { name: 'トピック名' });
const typeSelect = () => screen.getByRole('combobox', { name: 'メッセージ型' });
const button = (name: string) => screen.getByRole('button', { name });
const setTopic = (name: string) => fireEvent.change(topicInput(), { target: { value: name } });
const log = () => within(screen.getByRole('list', { name: '送信ログ' })).queryAllByRole('listitem');

afterEach(() => vi.useRealTimers());

describe('TopicInjector', () => {
  it('disables sending while ROS is not connected', () => {
    setup({ connected: false });
    setTopic('/sensors/front/distance');
    expect(button('単発送信')).toBeDisabled();
    expect(button('連続送信')).toBeDisabled();
  });

  it('suggests the topics in the graph and takes the type of the one picked', () => {
    setup();
    const options = [...document.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(TOPICS.map((t) => t.name));

    setTopic('/motors/main/cmd_vel');
    expect(typeSelect()).toHaveValue('geometry_msgs/msg/Twist');
  });

  it('sends a Float32 once and logs it', () => {
    const { client } = setup();
    setTopic('/sensors/front/distance');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'data' }), { target: { value: '15' } });

    fireEvent.click(button('単発送信'));

    expect(client.published).toEqual([
      { topic: '/sensors/front/distance', messageType: 'std_msgs/msg/Float32', message: { data: 15 } },
    ]);
    expect(log()[0]).toHaveTextContent(/\/sensors\/front\/distance ← \{"data":15\}/);
  });

  // What the browser reports as a number is typed: "" while there is no number yet, as after "-".
  it.each([
    [['', '-5'], -5],
    [['', '-0', '-0.', '-0.3'], -0.3],
    [['0', '0.', '0.0', '0.05'], 0.05],
    [['1', '', '1e-3'], 0.001],
  ])('leaves what is typed alone until it is a number: %j', (typed, sent) => {
    const { client } = setup();
    setTopic('/sensors/front/distance');
    const field = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'data' });

    for (const text of typed) {
      fireEvent.change(field, { target: { value: text } });
      // jsdom, like a browser, has no value for a number that is not finished ("0.").
      expect(field.value).toBe(text.endsWith('.') ? '' : text);
    }
    fireEvent.click(button('単発送信'));

    expect(client.published.map((p) => p.message)).toEqual([{ data: sent }]);
  });

  it('keeps the last number while the field is empty, and shows it again when it is left like that', () => {
    const { client } = setup();
    setTopic('/sensors/front/distance');
    const field = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'data' });
    fireEvent.change(field, { target: { value: '15' } });

    fireEvent.change(field, { target: { value: '' } });
    expect(field.value).toBe('');
    expect(screen.getByTestId('message-preview')).toHaveTextContent('"data": 15');
    fireEvent.blur(field);
    expect(field.value).toBe('15');

    fireEvent.click(button('単発送信'));
    expect(client.published[0].message).toEqual({ data: 15 });
  });

  it('sends a Twist built from the linear.x and angular.z sliders', () => {
    const { client } = setup();
    setTopic('/motors/main/cmd_vel');
    fireEvent.change(screen.getByRole('slider', { name: 'linear.x' }), { target: { value: '0.5' } });
    fireEvent.change(screen.getByRole('slider', { name: 'angular.z' }), { target: { value: '-1' } });

    fireEvent.click(button('単発送信'));

    expect(client.published[0].message).toEqual({ linear: { x: 0.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: -1 } });
    expect(screen.getByTestId('message-preview')).toHaveTextContent('"linear": { "x": 0.5, "y": 0, "z": 0 }');
  });

  it('sends a Bool, for example to /emergency_stop', () => {
    const { client } = setup();
    setTopic('/emergency_stop');
    fireEvent.change(typeSelect(), { target: { value: 'std_msgs/msg/Bool' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'data' }));

    fireEvent.click(button('単発送信'));

    expect(client.published[0]).toMatchObject({ topic: '/emergency_stop', message: { data: true } });
  });

  it('takes other message types as JSON and refuses to send invalid JSON', () => {
    const { client } = setup();
    setTopic('/chatter');
    const editor = screen.getByRole('textbox', { name: 'メッセージ (JSON)' });

    fireEvent.change(editor, { target: { value: '{data: hi}' } });
    expect(screen.getByRole('alert')).toHaveTextContent('JSON');
    expect(button('単発送信')).toBeDisabled();

    fireEvent.change(editor, { target: { value: '{"data": "hi"}' } });
    fireEvent.click(button('単発送信'));
    expect(client.published[0]).toMatchObject({ messageType: 'std_msgs/msg/String', message: { data: 'hi' } });
  });

  it('explains what is wrong with an invalid topic name', () => {
    setup();
    setTopic('cmd_vel');
    expect(screen.getByRole('alert')).toHaveTextContent('/ で始めて');
    expect(button('単発送信')).toBeDisabled();
  });

  it('streams at the chosen rate, following slider changes, until stopped', () => {
    vi.useFakeTimers();
    const { client } = setup();
    setTopic('/motors/main/cmd_vel');
    fireEvent.change(screen.getByRole('combobox', { name: '送信レート' }), { target: { value: '10' } });

    fireEvent.click(button('連続送信'));
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(screen.getByRole('slider', { name: 'linear.x' }), { target: { value: '0.3' } });
    act(() => vi.advanceTimersByTime(100));

    const xs = client.published.map((p) => (p.message as { linear: { x: number } }).linear.x);
    expect(xs).toEqual([0, 0, 0, 0.3]);
    expect(log()[0]).toHaveTextContent('10 Hz で連続送信を開始');

    fireEvent.click(button('停止'));
    act(() => vi.advanceTimersByTime(1000));
    expect(client.published).toHaveLength(4);
    expect(button('連続送信')).toBeInTheDocument();
  });

  it('stops streaming when the topic changes', () => {
    vi.useFakeTimers();
    const { client } = setup();
    setTopic('/motors/main/cmd_vel');
    fireEvent.click(button('連続送信'));

    setTopic('/sensors/front/distance');
    act(() => vi.advanceTimersByTime(1000));

    expect(client.published).toHaveLength(1);
    expect(button('連続送信')).toBeInTheDocument();
  });

  it('stops streaming when the connection drops', () => {
    vi.useFakeTimers();
    const client = new FakeRosClient();
    const props = { client, topics: TOPICS, preset: null };
    const { rerender } = render(<TopicInjector {...props} connected />);
    setTopic('/motors/main/cmd_vel');
    fireEvent.click(button('連続送信'));

    rerender(<TopicInjector {...props} connected={false} />);
    act(() => vi.advanceTimersByTime(1000));

    expect(client.published).toHaveLength(1);
  });

  it('withdraws its publisher when it goes away', () => {
    const { client, unmount } = setup();
    setTopic('/sensors/front/distance');
    fireEvent.click(button('単発送信'));
    expect(client.openPublishers.size).toBe(1);

    unmount();

    expect(client.openPublishers.size).toBe(0);
  });

  it('fills in the topic and type it is asked to target', () => {
    const { rerender } = setup();
    rerender({ topic: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist', seq: 1 });
    expect(topicInput()).toHaveValue('/motors/main/cmd_vel');
    expect(typeSelect()).toHaveValue('geometry_msgs/msg/Twist');
  });
});
