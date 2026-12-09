export type AppMode = 'sandbox' | 'mission';

/** The mode badge in the header, which switches between free experiments and learning missions. */
export function ModeSwitch({ mode, onChange }: { mode: AppMode; onChange: (mode: AppMode) => void }) {
  const mission = mode === 'mission';
  return (
    <button
      type="button"
      className={`mode mode-${mode}`}
      aria-pressed={mission}
      title={mission ? 'クリックで自由実験モードに戻る' : 'クリックで学習ミッションを始める'}
      onClick={() => onChange(mission ? 'sandbox' : 'mission')}
    >
      {mission ? 'Mission / 学習ミッション' : 'Sandbox / 自由実験モード'}
    </button>
  );
}
