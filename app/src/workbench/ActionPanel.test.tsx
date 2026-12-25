// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ActionPanel } from './ActionPanel';

const MOVE = { name: '/servos/arm/move', type: 'kairos_interfaces/action/MoveServo' };
const OTHER = { name: '/fibonacci', type: 'example_interfaces/action/Fibonacci' };

const picker = () => screen.getByRole('combobox', { name: 'アクション' });
const goal = () => screen.getByRole('textbox', { name: 'ゴール (JSON)' });
const button = (label: string) => screen.getByRole('button', { name: label });
const status = () => screen.getByTestId('action-status');
const feedback = () => screen.getByLabelText('フィードバック');
const result = () => screen.getByLabelText('結果');
const log = () => screen.getByRole('list', { name: 'アクションのログ' });

function setup(actions = [MOVE, OTHER]) {
  const client = new FakeRosClient();
  const view = render(<ActionPanel client={client} connected actions={actions} />);
  return { client, ...view };
}

function pickAndSend(client: FakeRosClient, name = MOVE.name) {
  fireEvent.change(picker(), { target: { value: name } });
  fireEvent.click(button('ゴールを送る'));
  return client.goals.at(-1)!;
}

afterEach(() => void vi.useRealTimers());

describe('ActionPanel', () => {
  it('lists the actions in the graph and starts from an example goal for the one chosen', () => {
    setup();
    expect(button('ゴールを送る')).toBeDisabled();

    fireEvent.change(picker(), { target: { value: MOVE.name } });

    expect(screen.getByText(MOVE.type)).toBeInTheDocument();
    expect(JSON.parse((goal() as HTMLTextAreaElement).value)).toEqual({ angle: 30, speed: 30 });
    expect(status()).toHaveTextContent('待機中');
    expect(button('ゴールを送る')).toBeEnabled();

    fireEvent.change(picker(), { target: { value: OTHER.name } });
    expect(goal()).toHaveValue('{}');
  });

  it('says when there is no action to send a goal to', () => {
    setup([]);
    expect(screen.getByText(/サーボを追加すると/)).toBeInTheDocument();
  });

  it('sends the goal, shows the feedback as it arrives, and then the result', async () => {
    const { client } = setup();
    fireEvent.change(picker(), { target: { value: MOVE.name } });
    fireEvent.change(goal(), { target: { value: '{"angle": 120, "speed": 10}' } });

    fireEvent.click(button('ゴールを送る'));

    const sent = client.goals[0];
    expect(sent).toMatchObject({ action: MOVE.name, actionType: MOVE.type, goal: { angle: 120, speed: 10 } });
    expect(status()).toHaveTextContent('実行中');
    expect(screen.queryByRole('button', { name: 'ゴールを送る' })).not.toBeInTheDocument();

    act(() => sent.feedback({ angle: 95, remaining: 25 }));
    act(() => sent.feedback({ angle: 100, remaining: 20 }));
    expect(feedback()).toHaveTextContent('"angle": 100');
    expect(screen.getByText('フィードバック 2 件')).toBeInTheDocument();

    await act(async () => sent.finish({ status: 'succeeded', result: { angle: 120 } }));
    expect(status()).toHaveTextContent('成功 (SUCCEEDED)');
    expect(result()).toHaveTextContent('"angle": 120');
    expect(log()).toHaveTextContent('/servos/arm/move → 成功');
    expect(button('ゴールを送る')).toBeEnabled();
  });

  it('cancels the goal in progress and shows where it stopped', async () => {
    const { client } = setup();
    const sent = pickAndSend(client);

    fireEvent.click(button('キャンセル'));

    expect(sent.cancelRequested).toBe(true);
    expect(status()).toHaveTextContent('キャンセル中');
    await act(async () => sent.finish({ status: 'canceled', result: { angle: 97 } }));
    expect(status()).toHaveTextContent('キャンセル (CANCELED)');
    expect(result()).toHaveTextContent('"angle": 97');
    expect(log()).toHaveTextContent('/servos/arm/move → キャンセル');
  });

  it('shows a goal the server gave up on as aborted', async () => {
    const { client } = setup();
    const sent = pickAndSend(client);

    await act(async () => sent.finish({ status: 'aborted', result: { angle: 91 } }));

    expect(status()).toHaveTextContent('中断 (ABORTED)');
  });

  it('shows why a goal was not carried out', async () => {
    const { client } = setup();
    const sent = pickAndSend(client);

    await act(async () => sent.fail('Action goal was rejected'));

    expect(status()).toHaveTextContent('失敗');
    expect(screen.getByRole('alert')).toHaveTextContent('/servos/arm/move failed: Action goal was rejected');
    expect(log()).toHaveTextContent('/servos/arm/move → 失敗');
    expect(button('ゴールを送る')).toBeEnabled();
  });

  it('clears the last feedback and result when a new goal is sent', async () => {
    const { client } = setup();
    const first = pickAndSend(client);
    act(() => first.feedback({ angle: 95, remaining: 25 }));
    await act(async () => first.finish({ status: 'succeeded', result: { angle: 30 } }));

    fireEvent.click(button('ゴールを送る'));

    expect(feedback()).not.toHaveTextContent('"angle"');
    expect(result()).not.toHaveTextContent('"angle"');
    expect(screen.getByText('フィードバック 0 件')).toBeInTheDocument();
  });

  it('does not send a goal that is not valid JSON, and says what is wrong', () => {
    const { client } = setup();
    fireEvent.change(picker(), { target: { value: MOVE.name } });

    fireEvent.change(goal(), { target: { value: '{"angle": ' } });

    expect(button('ゴールを送る')).toBeDisabled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(client.goals).toHaveLength(0);
  });

  it('cannot send while disconnected', () => {
    const client = new FakeRosClient();
    render(<ActionPanel client={client} connected={false} actions={[MOVE]} />);
    fireEvent.change(picker(), { target: { value: MOVE.name } });

    expect(button('ゴールを送る')).toBeDisabled();
  });

  it('gives up on a goal whose answer cannot arrive because the connection was lost', () => {
    const { client, rerender } = setup();
    pickAndSend(client);

    rerender(<ActionPanel client={client} connected={false} actions={[MOVE, OTHER]} />);

    expect(status()).toHaveTextContent('失敗');
    expect(screen.getByRole('alert')).toHaveTextContent('接続が切れました');
  });

  it('says the connection was lost when the client gives up on the goal before the panel sees it', async () => {
    const { client } = setup();
    pickAndSend(client);

    await act(async () => client.goals[0].loseConnection());

    expect(status()).toHaveTextContent('失敗');
    expect(screen.getByRole('alert')).toHaveTextContent('接続が切れました。ゴールの結果は受け取れません。');
  });

  it.each(['running', 'canceling'])('gives up on a goal (%s) when its action has left the graph for good', (phase) => {
    vi.useFakeTimers();
    const { client, rerender } = setup();
    const sent = pickAndSend(client);
    if (phase === 'canceling') fireEvent.click(button('キャンセル'));

    rerender(<ActionPanel client={client} connected actions={[OTHER]} />);
    act(() => void vi.advanceTimersByTime(2900));
    expect(status()).not.toHaveTextContent('失敗');
    act(() => void vi.advanceTimersByTime(100));

    expect(status()).toHaveTextContent('失敗');
    expect(screen.getByRole('alert')).toHaveTextContent('/servos/arm/move がなくなりました。ゴールの結果は受け取れません。');
    expect(log()).toHaveTextContent('/servos/arm/move → 失敗');
    fireEvent.change(picker(), { target: { value: OTHER.name } });
    expect(button('ゴールを送る')).toBeEnabled();

    // An answer that comes after all is not mixed into what is shown next.
    act(() => sent.feedback({ angle: 95 }));
    expect(screen.getByText('フィードバック 0 件')).toBeInTheDocument();
  });

  it('goes on waiting when the action was missing from the graph only for a moment', async () => {
    vi.useFakeTimers();
    const { client, rerender } = setup();
    const sent = pickAndSend(client);

    rerender(<ActionPanel client={client} connected actions={[]} />);
    act(() => void vi.advanceTimersByTime(2000));
    rerender(<ActionPanel client={client} connected actions={[MOVE]} />);
    act(() => void vi.advanceTimersByTime(5000));

    expect(status()).toHaveTextContent('実行中');
    await act(async () => sent.finish({ status: 'succeeded', result: { angle: 30 } }));
    expect(status()).toHaveTextContent('成功');
  });

  it('shows the result that a removed server still sent', async () => {
    vi.useFakeTimers();
    const { client, rerender } = setup();
    const sent = pickAndSend(client);

    rerender(<ActionPanel client={client} connected actions={[]} />);
    await act(async () => sent.finish({ status: 'aborted', result: { angle: 60 } }));
    act(() => void vi.advanceTimersByTime(5000));

    expect(status()).toHaveTextContent('中断 (ABORTED)');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the choice when the action leaves the graph, but cannot send to it', () => {
    const { client, rerender } = setup();
    fireEvent.change(picker(), { target: { value: MOVE.name } });

    rerender(<ActionPanel client={client} connected actions={[OTHER]} />);

    expect(button('ゴールを送る')).toBeDisabled();
  });
});
