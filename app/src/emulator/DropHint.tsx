import { useEffect, useState } from 'react';

const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

/**
 * While a file is dragged over the window, says it can be dropped to open it as a setup. It only
 * shows: the drop itself goes to the preload script, which reads the file.
 */
export function DropHint() {
  // dragenter and dragleave come for each element the file passes over, so they are counted.
  const [depth, setDepth] = useState(0);

  useEffect(() => {
    const enter = (event: DragEvent) => {
      if (carriesFiles(event)) setDepth((d) => d + 1);
    };
    const leave = (event: DragEvent) => {
      if (carriesFiles(event)) setDepth((d) => Math.max(0, d - 1));
    };
    const end = () => setDepth(0);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', end);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', end);
      window.removeEventListener('dragend', end);
    };
  }, []);

  if (depth === 0) return null;
  return (
    <div className="drop-hint" aria-hidden="true">
      <p>ここに落とすと組み合わせを開きます</p>
    </div>
  );
}
