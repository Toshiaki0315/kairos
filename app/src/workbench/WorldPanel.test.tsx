// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { WorldPanel } from './WorldPanel';

const WITH_ROVER = ['/device_manager', '/diff_drives/rover', '/safety_controller', '/world'];

function setup(nodeNames: string[] | null = WITH_ROVER, client = new FakeRosClient()) {
  client.state = 'connected';
  if (!client.params.has('/world:pillars')) client.params.set('/world:pillars', ['1.5, 0.0, 0.25']);
  client.services.set('/device_manager/add_device', () => ({ success: true, message: '' }));
  client.services.set('/device_manager/remove_device', () => ({ success: true, message: '' }));
  client.services.set('/diff_drives/rover/reset', () => ({ success: true, message: '' }));
  const onDevicesChanged = vi.fn();
  const panel = (nodes: string[] | null, connected = true) => (
    <WorldPanel client={client} connected={connected} active nodes={nodes} onDevicesChanged={onDevicesChanged} />
  );
  const utils = render(panel(nodeNames));
  return { client, onDevicesChanged, update: (nodes: string[] | null, connected = true) => utils.rerender(panel(nodes, connected)) };
}

const button = (name: string) => screen.getByRole('button', { name });
const pillars = () => screen.getAllByRole('button', { name: /^柱 \d+（/ });
const field = (name: string) => screen.getByRole('spinbutton', { name });
const setPillars = (client: FakeRosClient) =>
  client.setParameter.mock.calls.filter(([node, name]) => node === '/world' && name === 'pillars').map(([, , value]) => value);

/** jsdom has no PointerEvent, so fireEvent.pointerDown and the like lose where the pointer is. */
const pointer = (element: Element, type: string, clientX: number, clientY: number) =>
  fireEvent(element, new MouseEvent(type, { bubbles: true, clientX, clientY }));

const odometry = (x: number, y = 0, yaw = 0) => ({
  header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'rover_odom' },
  child_frame_id: 'rover_base_link',
  pose: { pose: { position: { x, y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) } }, covariance: [] },
  twist: { twist: { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }, covariance: [] },
});

describe('WorldPanel without the driving world', () => {
  it('says what it is for, and starts it with the bases at the start', async () => {
    const { client, onDevicesChanged } = setup(['/diff_drives/rover']);
    expect(screen.getByText(/ぶつからずに止まれるか/)).toBeInTheDocument();

    fireEvent.click(button('走行環境を始める'));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    const called = client.callService.mock.calls.map(([service, , request]) => [service, request]);
    expect(called).toEqual([
      ['/device_manager/add_device', { kind: 'world', name: 'world' }],
      ['/diff_drives/rover/reset', {}],
    ]);
  });

  it('cannot be started while ROS 2 is not connected', () => {
    const { update } = setup([]);

    update(null, false);

    expect(button('走行環境を始める')).toBeDisabled();
  });

  it('says why it could not be started', async () => {
    const { client } = setup([]);
    client.services.set('/device_manager/add_device', () => ({ success: false, message: 'no room' }));

    fireEvent.click(button('走行環境を始める'));

    expect(await screen.findByRole('alert')).toHaveTextContent('no room');
  });
});

describe('WorldPanel: the pillars', () => {
  it('shows the ones the node has, and moves one by its numbers', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));
    expect(field('柱 1 の x')).toHaveValue(1.5);

    fireEvent.change(field('柱 1 の x'), { target: { value: '0.8' } });
    fireEvent.change(field('柱 1 の半径'), { target: { value: '0.1' } });

    await waitFor(() => expect(setPillars(client).at(-1)).toEqual(['0.80, 0.00, 0.10']));
    expect(pillars()[0]).toHaveAccessibleName('柱 1（x 0.80 m・y 0.00 m・半径 0.10 m）');
  });

  it('does not send a number that is not finished or outside the room, and puts the field back', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));

    fireEvent.change(field('柱 1 の x'), { target: { value: '' } });
    fireEvent.change(field('柱 1 の x'), { target: { value: '7' } });
    expect(setPillars(client)).toEqual([]);
    expect(field('柱 1 の x')).toHaveValue(7);

    fireEvent.blur(field('柱 1 の x'));

    expect(field('柱 1 の x')).toHaveValue(1.5);
  });

  it('moves one with the arrow keys', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));

    fireEvent.keyDown(pillars()[0], { key: 'ArrowUp' });
    fireEvent.keyDown(pillars()[0], { key: 'ArrowLeft' });

    await waitFor(() => expect(setPillars(client).at(-1)).toEqual(['1.45, 0.05, 0.25']));
  });

  it('moves one by dragging it', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));
    const map = screen.getByRole('group', { name: '上から見た部屋' });
    // 100 px a metre, with 0.1 m of margin around the room of 6 m by 4 m.
    map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 620, height: 420, right: 620, bottom: 420, x: 0, y: 0, toJSON: () => '' });

    // Grabbed 10 px right of its centre, which is at 460, 210.
    pointer(pillars()[0], 'pointerdown', 470, 210);
    pointer(map, 'pointermove', 370, 110);
    pointer(map, 'pointerup', 370, 110);
    pointer(map, 'pointermove', 100, 100);

    await waitFor(() => expect(setPillars(client).at(-1)).toEqual(['0.50, 1.00, 0.25']));
  });

  it('adds none before it knows which there are, as that would replace them', async () => {
    const client = new FakeRosClient();
    client.params.set('/world:pillars', ['1.5, 0.0, 0.25']);
    const answers: (() => void)[] = [];
    const read = client.getParameter.getMockImplementation()!;
    client.getParameter.mockImplementation(async (node, name) => {
      if (name === 'pillars') await new Promise<void>((resolve) => answers.push(resolve));
      return read(node, name);
    });
    const { update } = setup(WITH_ROVER, client);
    expect(button('柱を追加')).toBeDisabled();
    await act(async () => answers.forEach((answer) => answer()));
    expect(button('柱を追加')).toBeEnabled();

    // A room started anew has its own pillars, whatever the last one had.
    update(['/diff_drives/rover']);
    update(WITH_ROVER);
    expect(screen.queryAllByRole('button', { name: /^柱 \d+（/ })).toEqual([]);
    expect(button('柱を追加')).toBeDisabled();
    await act(async () => answers.forEach((answer) => answer()));
    fireEvent.click(button('柱を追加'));
    expect(pillars()).toHaveLength(2);
  });

  it('adds up to eight and removes them, down to none', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));

    for (let i = 0; i < 7; i++) fireEvent.click(button('柱を追加'));
    expect(pillars()).toHaveLength(8);
    expect(button('柱を追加')).toBeDisabled();

    for (let i = 8; i > 0; i--) fireEvent.click(button(`柱 ${i} を削除`));
    expect(screen.queryAllByRole('button', { name: /^柱 \d+（/ })).toEqual([]);
    await waitFor(() => expect(setPillars(client).at(-1)).toEqual([]));
  });

  it('goes back to what the node has when the node refuses, and says why', async () => {
    const { client } = setup();
    await waitFor(() => expect(pillars()).toHaveLength(1));
    client.setParameter.mockRejectedValueOnce(new Error('pillars: no'));

    fireEvent.click(button('柱を追加'));

    expect(await screen.findByRole('alert')).toHaveTextContent('pillars: no');
    await waitFor(() => expect(pillars()).toHaveLength(1), { timeout: 2500 });
  });
});

describe('WorldPanel: the bases', () => {
  const row = () => within(screen.getByRole('row', { name: /^rover/ }));
  const cells = () => row().getAllByRole('cell').map((cell) => cell.textContent);

  it('asks for a diff drive when there is none', () => {
    setup(['/world']);

    expect(screen.getByText(/差動二輪を追加すると/)).toBeInTheDocument();
  });

  it('shows where a base really is and where its odometry has it', () => {
    const { client } = setup();

    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(1, 0.5, Math.PI / 2)));
    act(() => client.emit('/diff_drives/rover/odom', odometry(1.2, 0.5)));

    expect(screen.getByTestId('world-base-rover')).toHaveAttribute('transform', 'translate(1 -0.5) rotate(-90)');
    expect(screen.getByTestId('world-odom-rover')).toHaveAttribute('transform', 'translate(1.2 -0.5) rotate(0)');
  });

  it('says how near it came and how often it ran into something, until it is put back at the start', async () => {
    const { client } = setup();
    expect(cells()).toEqual(['—', '—', '0 回']);

    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0)));
    for (const gap of [0.5, 0, 0, 0.12]) act(() => client.emit('/world/rover/clearance', { data: gap }));
    expect(cells()).toEqual(['12.0 cm', '0.0 cm', '1 回']);

    act(() => client.emit('/world/rover/clearance', { data: 0 }));
    expect(cells()).toEqual(['接触', '0.0 cm', '2 回']);

    fireEvent.click(button('最初の位置に戻す'));

    await waitFor(() => expect(cells()).toEqual(['—', '—', '0 回']));
    expect(client.callService).toHaveBeenCalledWith('/diff_drives/rover/reset', 'std_srvs/srv/Trigger', {});
  });

  it('leaves out what is no number, rather than counting it as a hit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { client } = setup();
      act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0.5)));
      vi.advanceTimersByTime(1000);
      act(() => client.emit('/world/rover/clearance', { data: 0.4 }));
      expect(cells()).toEqual(['40.0 cm', '40.0 cm', '0 回']);

      act(() => client.emit('/world/rover/clearance', { data: null }));
      act(() => client.emit('/diff_drives/rover/ground_truth', odometry(null as unknown as number)));

      expect(cells()).toEqual(['40.0 cm', '40.0 cm', '0 回']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws no scan and no cone when what it takes to place them is no number', async () => {
    const client = new FakeRosClient();
    client.params.set('/lidars/top:mount', 'rover');
    client.params.set('/ultrasonics/front:mount', 'rover');
    setup([...WITH_ROVER, '/lidars/top', '/ultrasonics/front'], client);
    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0)));
    await waitFor(() => expect(client.subscriberCount('/lidars/top/scan')).toBe(1));
    await waitFor(() => expect(client.subscriberCount('/ultrasonics/front/range')).toBe(1));

    act(() => client.emit('/lidars/top/scan', { angle_min: null, angle_increment: 1, ranges: [1, 2] }));
    act(() => client.emit('/ultrasonics/front/range', { field_of_view: null, range: 1 }));

    expect(screen.getByTestId('world-scan-top')).toHaveAttribute('d', '');
    expect(screen.queryByTestId('world-cone-front')).toBeNull();
  });

  it('draws what the sensors on a base see, from the topics they send on now', async () => {
    const client = new FakeRosClient();
    client.params.set('/lidars/top:mount', 'rover');
    client.params.set('/lidars/top:topic', '/my_scan');
    client.params.set('/ultrasonics/front:mount', 'rover');
    client.params.set('/ultrasonics/front:mount_angle', 90);
    client.params.set('/ultrasonics/front:topic', '~/range');
    client.params.set('/ultrasonics/loose:mount', '');
    setup([...WITH_ROVER, '/lidars/top', '/ultrasonics/front', '/ultrasonics/loose'], client);
    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0)));
    await waitFor(() => expect(client.subscriberCount('/my_scan')).toBe(1));
    await waitFor(() => expect(client.subscriberCount('/ultrasonics/front/range')).toBe(1));
    expect(client.subscriberCount('/ultrasonics/loose/range')).toBe(0);

    act(() =>
      client.emit('/my_scan', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'top_lidar' },
        angle_min: 0,
        angle_increment: Math.PI / 2,
        range_min: 0.12,
        range_max: 3.5,
        ranges: [1.25, null, 3],
      }),
    );
    const range = (metres: number | null) =>
      act(() =>
        client.emit('/ultrasonics/front/range', {
          header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'front_ultrasonic' },
          radiation_type: 0,
          field_of_view: 0.26,
          min_range: 0.02,
          max_range: 4,
          range: metres,
        }),
      );
    range(1.8);

    // A beam that met nothing has no point.
    expect(screen.getByTestId('world-scan-top')).toHaveAttribute('d', 'M1.250 0.000h0M-3.000 0.000h0');
    expect(screen.getByTestId('world-cone-front')).toHaveAttribute('transform', 'rotate(-90) translate(0.18 0)');

    // Nothing new for half a second: what is drawn is old. The next reading is not.
    await waitFor(() => expect(screen.getByTestId('world-cone-front')).toHaveClass('old'));
    expect(screen.getByTestId('world-scan-top')).toHaveClass('old');
    range(1.7);
    expect(screen.getByTestId('world-cone-front')).not.toHaveClass('old');

    // Too near and too far both come as null, so there is nothing to tell how far it looks.
    range(null);
    expect(screen.queryByTestId('world-cone-front')).toBeNull();
  });

  it('ends the driving world', async () => {
    const { client, onDevicesChanged } = setup();

    fireEvent.click(button('走行環境を終える'));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith('/device_manager/remove_device', 'kairos_interfaces/srv/RemoveDevice', {
      kind: 'world',
      name: 'world',
    });
  });
});
