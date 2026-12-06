export default function ChatLoading() {
  return (
    <div className="flex h-full flex-col justify-between p-6">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4">
        <div className="size-12 animate-pulse rounded-2xl bg-muted" />
        <div className="h-6 w-32 animate-pulse rounded-md bg-muted" />
        <div className="h-4 w-72 animate-pulse rounded-md bg-muted" />
      </div>
      <div className="mx-auto h-24 w-full max-w-3xl animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
