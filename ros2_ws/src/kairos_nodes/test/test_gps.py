import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import NavSatFix, NavSatStatus

from kairos_nodes.gps import VirtualGpsNode


class Probe(Node):
    """Records the NavSatFix messages of one topic."""

    def __init__(self, topic='/gps/roof/fix'):
        super().__init__('test_probe')
        self.fixes = []
        self.create_subscription(NavSatFix, topic, self.fixes.append, 10)

    def last(self):
        return self.fixes[-1] if self.fixes else None


def diagonal(fix):
    c = fix.position_covariance
    return (c[0], c[4], c[8])


def test_gps_has_a_plain_fix_near_tokyo_station_by_default(ros):
    gps = ros.add(VirtualGpsNode('roof'))
    probe = ros.add(Probe())
    assert gps.get_fully_qualified_name() == '/gps/roof'

    assert spin_until([gps, probe], lambda: probe.last() is not None)
    fix = probe.last()
    assert fix.header.frame_id == 'roof_gps'
    assert fix.header.stamp.sec > 0 or fix.header.stamp.nanosec > 0
    assert fix.status.status == NavSatStatus.STATUS_FIX
    assert fix.status.service == NavSatStatus.SERVICE_GPS
    assert math.isclose(fix.latitude, 35.681236)
    assert math.isclose(fix.longitude, 139.767125)
    assert math.isclose(fix.altitude, 40.0)
    # A plain fix is good to about 3 m across and 5 m up and down.
    assert fix.position_covariance_type == NavSatFix.COVARIANCE_TYPE_DIAGONAL_KNOWN
    assert diagonal(fix) == pytest.approx((9.0, 9.0, 25.0))
    assert [fix.position_covariance[i] for i in (1, 2, 3, 5, 6, 7)] == [0.0] * 6


@pytest.mark.parametrize(
    'mode, status, sigma_across, sigma_up',
    [
        ('sbas', NavSatStatus.STATUS_SBAS_FIX, 1.0, 2.0),
        ('gbas', NavSatStatus.STATUS_GBAS_FIX, 0.02, 0.05),
    ],
)
def test_augmented_fixes_are_surer_of_the_position(ros, mode, status, sigma_across, sigma_up):
    gps = ros.add(VirtualGpsNode('roof'))
    probe = ros.add(Probe())

    assert gps.set_parameters([Parameter('fix', value=mode)])[0].successful

    assert spin_until(
        [gps, probe], lambda: probe.last() is not None and probe.last().status.status == status
    )
    expected = (sigma_across ** 2, sigma_across ** 2, sigma_up ** 2)
    assert diagonal(probe.last()) == pytest.approx(expected)


def test_without_a_fix_the_position_is_nan_and_nothing_is_known_of_it(ros):
    gps = ros.add(VirtualGpsNode('roof'))
    probe = ros.add(Probe())

    assert gps.set_parameters([Parameter('fix', value='no_fix')])[0].successful

    assert spin_until(
        [gps, probe],
        lambda: probe.last() is not None
        and probe.last().status.status == NavSatStatus.STATUS_NO_FIX,
    )
    fix = probe.last()
    assert math.isnan(fix.latitude) and math.isnan(fix.longitude) and math.isnan(fix.altitude)
    assert fix.position_covariance_type == NavSatFix.COVARIANCE_TYPE_UNKNOWN


def test_gps_sends_the_position_it_is_given(ros):
    gps = ros.add(VirtualGpsNode('roof'))
    probe = ros.add(Probe())

    assert gps.set_parameters([
        Parameter('latitude', value=34.702485),
        Parameter('longitude', value=135.495951),
        Parameter('altitude', value=12.5),
    ])[0].successful

    assert spin_until(
        [gps, probe],
        lambda: probe.last() is not None and math.isclose(probe.last().latitude, 34.702485),
    )
    assert math.isclose(probe.last().longitude, 135.495951)
    assert math.isclose(probe.last().altitude, 12.5)


@pytest.mark.parametrize(
    'name, value',
    [
        ('latitude', 90.5),
        ('latitude', -91.0),
        ('longitude', 180.5),
        ('longitude', -181.0),
        ('altitude', -600.0),
        ('fix', 'rtk'),
        ('topic', 'bad name'),
    ],
)
def test_gps_rejects_positions_off_the_earth_unknown_fixes_and_bad_topics(ros, name, value):
    gps = ros.add(VirtualGpsNode('roof'))

    assert not gps.set_parameters([Parameter(name, value=value)])[0].successful


def test_gps_moves_its_output_when_the_topic_changes(ros):
    gps = ros.add(VirtualGpsNode('roof'))
    probe = ros.add(Probe(topic='/fix'))

    assert gps.set_parameters([Parameter('topic', value='/fix')])[0].successful

    assert spin_until([gps, probe], lambda: probe.last() is not None)
