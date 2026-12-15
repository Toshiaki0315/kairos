// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { UltrasonicCard } from './UltrasonicCard';
import { renderCard } from './testing/renderCard';

const ultrasonicCard = (name: string) => screen.getByRole('region', { name: `超音波距離センサー ${name}` });

describe('UltrasonicCard', () => {
  it('sets an ultrasonic sensor in metres and shows the Range it sends: the range and how it was measured', async () => {
    const { client } = renderCard(UltrasonicCard, 'front');
    const card = within(ultrasonicCard('front'));
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('—');
    expect(card.getByText('/ultrasonics/front/range')).toBeInTheDocument();

    // The slider is in cm, like the distance sensor's; the parameter is in m, like Range.
    fireEvent.change(card.getByRole('slider', { name: '超音波距離センサー front の距離' }), { target: { value: '35' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/ultrasonics/front', 'distance', 0.35));
    expect(card.getByText('35 cm')).toBeInTheDocument();

    act(() =>
      client.emit('/ultrasonics/front/range', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'front_ultrasonic' },
        radiation_type: 0,
        field_of_view: 0.2617994,
        min_range: 0.02,
        max_range: 4,
        range: 0.35,
      }),
    );
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('0.350 m');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('超音波（ULTRASOUND）');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('0.02〜4.00 m');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('15°');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('front_ultrasonic');
  });

  it('says an ultrasonic range that rosbridge sent as null is out of what the sensor measures', () => {
    const { client } = renderCard(UltrasonicCard, 'front');
    const card = within(ultrasonicCard('front'));

    // ROS sends ±inf outside min_range..max_range; JSON has no infinity, so rosbridge sends null.
    act(() =>
      client.emit('/ultrasonics/front/range', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'front_ultrasonic' },
        radiation_type: 0,
        field_of_view: 0.2617994,
        min_range: 0.02,
        max_range: 4,
        range: null,
      }),
    );
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('範囲外');
    expect(card.getByText(/±inf/)).toBeInTheDocument();
  });

  it('starts an ultrasonic slider from the distance the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/ultrasonics/front:distance', 2.5);
    renderCard(UltrasonicCard, 'front', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: '超音波距離センサー front の距離' })).toHaveValue('250'));
  });
});
