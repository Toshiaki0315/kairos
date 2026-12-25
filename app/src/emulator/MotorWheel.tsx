import { useEffect, useRef } from 'react';
import { advanceAngle } from './motor';

/** A wheel that turns as fast as linearX (m/s) says. */
export function MotorWheel({ linearX }: { linearX: number }) {
  const groupRef = useRef<SVGGElement>(null);
  const speedRef = useRef(linearX);
  speedRef.current = linearX;

  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return;
    let angle = 0;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      angle = advanceAngle(angle, speedRef.current, (now - last) / 1000);
      last = now;
      groupRef.current?.setAttribute('transform', `rotate(${angle} 50 50)`);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg className="wheel" data-testid="motor-wheel" data-speed={Number.isNaN(linearX) ? undefined : linearX} viewBox="0 0 100 100" width={96} height={96} aria-hidden="true">
      <circle cx="50" cy="50" r="46" className="wheel-tire" />
      <g ref={groupRef}>
        {[0, 60, 120].map((deg) => (
          <line key={deg} x1="50" y1="10" x2="50" y2="90" className="wheel-spoke" transform={`rotate(${deg} 50 50)`} />
        ))}
        <circle cx="50" cy="12" r="5" className="wheel-marker" />
      </g>
      <circle cx="50" cy="50" r="8" className="wheel-hub" />
    </svg>
  );
}
