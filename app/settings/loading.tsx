/** Skeleton shown while the settings page RSC is streaming in. */
export default function SettingsLoading() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <div className="space-y-2">
        <div className="h-7 w-28 animate-pulse rounded-md bg-muted" />
        <div className="h-4 w-72 animate-pulse rounded-md bg-muted/70" />
      </div>

      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className="space-y-4 rounded-xl border border-border bg-card p-5"
        >
          <div className="h-5 w-40 animate-pulse rounded bg-muted" />
          <div className="h-9 w-full animate-pulse rounded-lg bg-muted/60" />
          <div className="h-9 w-2/3 animate-pulse rounded-lg bg-muted/60" />
        </div>
      ))}
    </div>
  );
}
