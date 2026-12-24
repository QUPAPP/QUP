/** A plan's length in days. On its own so that public pages do not load the admin form's rules. */
export function durationText(days: number | null): string {
  if (days === null) return "بلا نهاية";
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومان";
  if (days <= 10) return `${days} أيام`;
  return `${days} يومًا`;
}
