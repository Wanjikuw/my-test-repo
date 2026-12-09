/** A toggle shaped like a pill: the profile's way of picking one or several options. */
export function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-full border px-4 py-2 text-sm transition-colors ${
        selected
          ? 'border-ink bg-ink text-shell'
          : 'border-line bg-surface text-ink hover:border-muted'
      }`}
    >
      {children}
    </button>
  );
}
