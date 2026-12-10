// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { STALE_AFTER_MS } from '../ros/tf';
import { REFRESH_MS, TfPanel } from './TfPanel';

function stamped(parent: string, child: string, x: number, y: number, degrees: number) {
  const half = (degrees * Math.PI) / 360;
  return {
    header: { frame_id: parent },
    child_frame_id: child,
    transform: { translation: { x, y, z: 0 }, rotation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) } },
  };
}

const servo = (name: string, degrees: number) => ({
  transforms: [stamped('base', `${name}_arm`, 0, 0, degrees), stamped(`${name}_arm`, `${name}_tip`, 0.1, 0, 0)],
});

function setup(connected = true) {
  const client = new FakeRosClient();
  const view = render(<TfPanel client={client} connected={connected} />);
  /** Delivers a /tf message and lets the panel take it in. */
  const publish = (message: unknown) =>
    act(() => {
      client.emit('/tf', message);
      vi.advanceTimersByTime(REFRESH_MS);
    });
  return { client, publish, ...view };
}

const tree = () => screen.getByRole('list', { name: '座標系の木' });
const rows = () => within(tree()).getAllByRole('listitem').map((li) => `${li.getAttribute('data-depth')}:${li.textContent}`);
const from = () => screen.getByRole('combobox', { name: '基準の座標系' });
const to = () => screen.getByRole('combobox', { name: '見る座標系' });
const value = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

describe('TfPanel', () => {
  it('says how to get frames while none are published', () => {
    setup();
    expect(screen.getByText(/サーボを追加すると/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '座標系の木' })).not.toBeInTheDocument();
  });

  it('listens to /tf and /tf_static only while connected', () => {
    const { client, rerender } = setup(false);
    expect(client.subscriberCount('/tf')).toBe(0);
    expect(client.subscriberCount('/tf_static')).toBe(0);

    rerender(<TfPanel client={client} connected />);
    expect(client.subscriberCount('/tf')).toBe(1);
    expect(client.subscriberCount('/tf_static')).toBe(1);
    // Fixed frames are sent once: a static_transform_publisher started later must still reach us.
    expect(client.latchedTopics).toEqual(new Set(['/tf_static']));

    rerender(<TfPanel client={client} connected={false} />);
    expect(client.subscriberCount('/tf')).toBe(0);
    expect(client.subscriberCount('/tf_static')).toBe(0);
  });

  it('shows a fixed frame from /tf_static in the tree, marked, and keeps it although it is sent only once', () => {
    const { client, publish } = setup();
    publish(servo('arm', 90));
    act(() => client.emit('/tf_static', { transforms: [stamped('arm_tip', 'gripper', 0.05, 0, 0)] }));

    for (let i = 0; i < 5; i++) {
      act(() => vi.advanceTimersByTime(1000));
      publish(servo('arm', 90));
    }

    expect(rows()).toEqual(['0:base', '1:arm_arm', '2:arm_tip', '3:gripper（固定）']);
  });

  it('shows the frames as a tree and, to begin with, where the tip is seen from the base', () => {
    const { publish } = setup();

    publish(servo('arm', 90));

    expect(rows()).toEqual(['0:base', '1:arm_arm', '2:arm_tip']);
    expect(from()).toHaveValue('base');
    expect(to()).toHaveValue('arm_tip');
    expect(value('tf-x')).toBe('x: 0.000 m');
    expect(value('tf-y')).toBe('y: 0.100 m');
    expect(value('tf-yaw')).toBe('向き: 90.0°');
    expect(screen.getByText('base から見ると、arm_tip は x 0.000 m、y 0.100 m の位置にあり、90.0° 回っています。')).toBeInTheDocument();
  });

  it('follows the arm as it turns', () => {
    const { publish } = setup();
    publish(servo('arm', 90));

    publish(servo('arm', 0));

    expect(value('tf-x')).toBe('x: 0.100 m');
    expect(value('tf-y')).toBe('y: 0.000 m');
    expect(value('tf-yaw')).toBe('向き: 0.0°');
  });

  it('looks from any frame to any other', () => {
    const { publish } = setup();
    publish(servo('arm', 90));

    fireEvent.change(from(), { target: { value: 'arm_tip' } });
    fireEvent.change(to(), { target: { value: 'base' } });

    expect(value('tf-x')).toBe('x: -0.100 m');
    expect(value('tf-y')).toBe('y: 0.000 m');
    expect(value('tf-yaw')).toBe('向き: -90.0°');
  });

  it('keeps the frames chosen when more frames appear', () => {
    const { publish } = setup();
    publish(servo('arm', 90));
    fireEvent.change(to(), { target: { value: 'arm_arm' } });

    publish(servo('left', 0));

    expect(to()).toHaveValue('arm_arm');
    expect(rows()).toEqual(['0:base', '1:arm_arm', '2:arm_tip', '1:left_arm', '2:left_tip']);
  });

  it('says so when no chain of frames joins the two', () => {
    const { publish } = setup();
    publish({ transforms: [stamped('base', 'arm_arm', 0, 0, 0), stamped('map', 'alone', 0, 0, 0)] });

    fireEvent.change(to(), { target: { value: 'alone' } });

    expect(screen.getByText(/つながっていない/)).toBeInTheDocument();
    expect(screen.queryByTestId('tf-x')).not.toBeInTheDocument();
  });

  it('draws the frames from above: an origin for each, joined to its parent', () => {
    const { publish } = setup();

    publish(servo('arm', 90));

    const drawing = screen.getByRole('img', { name: '上から見た図' });
    expect(within(drawing).getByText('base')).toBeInTheDocument();
    expect(within(drawing).getByText('arm_tip')).toBeInTheDocument();
    expect(drawing.querySelectorAll('[data-frame]')).toHaveLength(3);
    expect(drawing.querySelectorAll('line.tf-link')).toHaveLength(2);
  });

  it('writes the names of frames at the same place one under the other, not on top of each other', () => {
    const { publish } = setup();
    publish(servo('arm', 90));
    publish(servo('left', 0));

    const drawing = screen.getByRole('img', { name: '上から見た図' });
    // base, arm_arm and left_arm all sit on the origin.
    const heights = ['base', 'arm_arm', 'left_arm'].map((name) => within(drawing).getByText(name).getAttribute('y'));
    expect(new Set(heights).size).toBe(3);
    expect(within(drawing).getByText('arm_tip').getAttribute('y')).not.toBe(within(drawing).getByText('left_tip').getAttribute('y'));
  });

  it('drops the frames of a servo that was removed', () => {
    const { publish } = setup();
    publish(servo('arm', 90));
    act(() => vi.advanceTimersByTime(1000));
    publish(servo('left', 0));

    act(() => vi.advanceTimersByTime(STALE_AFTER_MS - 500));

    expect(rows()).toEqual(['0:base', '1:left_arm', '2:left_tip']);
    // The frame that was being looked at is gone, so the panel falls back to one that exists.
    expect(to()).toHaveValue('left_tip');
  });

  it('forgets the frames when the connection is lost', () => {
    const { client, publish, rerender } = setup();
    publish(servo('arm', 90));

    rerender(<TfPanel client={client} connected={false} />);

    expect(screen.queryByRole('list', { name: '座標系の木' })).not.toBeInTheDocument();
  });
});
