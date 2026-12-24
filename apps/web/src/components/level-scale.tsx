interface Level {
  code: string;
  label: string;
}

/**
 * The diagnostic levels in order, with the student's own marked. The names and
 * their order come from the API; blue, not gold: a level is measured here, not
 * proven (UI_BRAND.md, "Gold is earned").
 */
export function LevelScale({ levels, current }: { levels: readonly Level[]; current: string }) {
  const position = levels.findIndex((level) => level.code === current);
  if (position < 0) return null;
  return (
    <ol className="level-scale" aria-label="سلّم المستويات التشخيصية من الأدنى إلى الأعلى">
      {levels.map((level, index) => (
        <li
          key={level.code}
          data-state={index === position ? "current" : index < position ? "passed" : "ahead"}
          aria-current={index === position ? "true" : undefined}
        >
          <span className="level-scale__bar" aria-hidden="true" />
          <span className="level-scale__label">{level.label}</span>
          {index === position ? <span className="level-scale__you">مستواك الآن</span> : null}
        </li>
      ))}
    </ol>
  );
}
