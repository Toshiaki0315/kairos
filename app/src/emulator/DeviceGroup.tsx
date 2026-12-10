import { Children, useId, useState, type ReactNode } from 'react';

export interface DeviceGroupProps {
  /** What the devices in the group do with data, e.g. "送る側". */
  title: string;
  /** The kinds of device the group holds, shown next to the title. */
  kinds: string;
  children: ReactNode;
}

/**
 * A foldable group of device cards. A folded group keeps its cards mounted, so they keep
 * what they show. A group without cards is not shown at all.
 */
export function DeviceGroup({ title, kinds, children }: DeviceGroupProps) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const count = Children.count(children);
  if (count === 0) return null;

  return (
    <section className="device-group" aria-label={title}>
      <button
        type="button"
        className="device-group-header"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
      >
        <span className="device-group-arrow" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
        <span className="device-group-title">{title}</span>
        <span className="device-group-kinds">{kinds}</span>
        <span className="device-group-count">{count} 台</span>
      </button>
      <div id={bodyId} className="device-group-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
