// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { Workbench } from './Workbench';

const TOPICS = [{ name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' }];

function setup(selected: (typeof TOPICS)[number] | null = null) {
  const client = new FakeRosClient();
  render(<Workbench client={client} connected topics={TOPICS} selectedTopic={selected} stats={null} />);
  return { client };
}

const tab = (name: string) => screen.getByRole('tab', { name });

describe('Workbench', () => {
  it('opens on the inspector and switches to the topic injector', () => {
    setup();
    expect(tab('インスペクタ')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/クリックすると/)).toBeInTheDocument();

    fireEvent.click(tab('トピック送信'));

    expect(tab('トピック送信')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'トピック名' })).toBeInTheDocument();
  });

  it('keeps the injector mounted while the inspector is shown, so a stream keeps running', () => {
    setup();
    fireEvent.click(tab('トピック送信'));
    fireEvent.change(screen.getByRole('combobox', { name: 'トピック名' }), {
      target: { value: '/motors/main/cmd_vel' },
    });
    fireEvent.click(tab('インスペクタ'));
    fireEvent.click(tab('トピック送信'));

    expect(screen.getByRole('combobox', { name: 'トピック名' })).toHaveValue('/motors/main/cmd_vel');
  });

  it('sends the inspected topic to the injector', () => {
    setup(TOPICS[0]);

    fireEvent.click(screen.getByRole('button', { name: 'このトピックに送信' }));

    expect(tab('トピック送信')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'トピック名' })).toHaveValue('/motors/main/cmd_vel');
    expect(screen.getByRole('combobox', { name: 'メッセージ型' })).toHaveValue('geometry_msgs/msg/Twist');
  });
});
