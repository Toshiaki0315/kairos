// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { GpsCard } from './GpsCard';
import { renderCard } from './testing/renderCard';

const gpsCard = (name: string) => screen.getByRole('region', { name: `GPS ${name}` });

describe('GpsCard', () => {
  it('places a GPS, picks its kind of fix, and shows the NavSatFix it sends', async () => {
    const { client } = renderCard(GpsCard, 'roof');
    const card = within(gpsCard('roof'));
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('—');
    expect(card.getByText('/gps/roof/fix')).toBeInTheDocument();

    fireEvent.change(card.getByRole('combobox', { name: 'GPS roof の測位の状態' }), { target: { value: 'gbas' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'fix', 'gbas'));

    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の緯度' }), { target: { value: '34.702485' } });
    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の経度' }), { target: { value: '135.495951' } });
    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の高度' }), { target: { value: '12.5' } });
    fireEvent.click(card.getByRole('button', { name: '位置を設定' }));
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'latitude', 34.702485));
    expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'longitude', 135.495951);
    expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'altitude', 12.5);

    act(() =>
      client.emit('/gps/roof/fix', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'roof_gps' },
        status: { status: 2, service: 1 },
        latitude: 34.702485,
        longitude: 135.495951,
        altitude: 12.5,
        position_covariance: [0.0004, 0, 0, 0, 0.0004, 0, 0, 0, 0.0025],
        position_covariance_type: 2,
      }),
    );
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('地上局からの補強つき（GBAS_FIX）');
    expect(card.getByTestId('gps-position-roof')).toHaveTextContent('緯度 34.702485°・経度 135.495951°・高度 12.5 m');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('水平 ±0.02 m・垂直 ±0.05 m（DIAGONAL_KNOWN）');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('roof_gps');
  });

  it('says a GPS without a fix sent no position, which rosbridge turned from NaN into null', () => {
    const { client } = renderCard(GpsCard, 'roof');
    const card = within(gpsCard('roof'));

    act(() =>
      client.emit('/gps/roof/fix', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'roof_gps' },
        status: { status: -1, service: 1 },
        latitude: null,
        longitude: null,
        altitude: null,
        position_covariance: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        position_covariance_type: 0,
      }),
    );
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('測位できていない（NO_FIX）');
    expect(card.getByTestId('gps-position-roof')).toHaveTextContent('位置なし（NaN → null）');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('分からない（UNKNOWN）');
  });

  it('starts the GPS fields from what the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/gps/roof:latitude', 43.068661);
    client.params.set('/gps/roof:longitude', 141.350755);
    client.params.set('/gps/roof:altitude', 20);
    client.params.set('/gps/roof:fix', 'sbas');
    renderCard(GpsCard, 'roof', { client });

    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'GPS roof の緯度' })).toHaveValue(43.068661));
    expect(screen.getByRole('spinbutton', { name: 'GPS roof の経度' })).toHaveValue(141.350755);
    expect(screen.getByRole('spinbutton', { name: 'GPS roof の高度' })).toHaveValue(20);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'GPS roof の測位の状態' })).toHaveValue('sbas'));
  });
});
