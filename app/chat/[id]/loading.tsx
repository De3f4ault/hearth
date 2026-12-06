/** Skeleton shown while a conversation RSC is streaming in. */
export default function ChatLoading() {
  return (
    <div className="flex h-full flex-col justify-between px-4 pt-8 pb-6">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex justify-end">
          <div className="h-12 w-56 animate-pulse rounded-2xl bg-muted" />
        </div>
        <div className="space-y-2.5">
          <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-muted/80" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-muted/60" />
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl">
        <div className="h-24 w-full animate-pulse rounded-2xl border border-border bg-card" />
      </div>
    </div>
  );
}
