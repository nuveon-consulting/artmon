import { LoaderCircle } from "lucide-react";
import { ArtmonMark } from "@/components/artmon-mark";

export function LoadingScreen({ message = "Opening local history…" }: { message?: string }) {
  return (
    <main
      className="flex min-h-svh flex-col items-center justify-center bg-background px-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex w-full max-w-xs flex-col items-center text-center">
        <ArtmonMark className="size-20 rounded-[22%] shadow-lg" />
        <h1 className="mt-5 text-2xl font-medium tracking-tight">artmon</h1>
        <p className="mt-1 text-sm text-muted-foreground">ART history</p>
        <p className="mt-1 text-xs text-muted-foreground">{window.artmon.appVersion()}</p>
        <div className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="artmon-loading-bar h-full w-1/2 rounded-full bg-foreground/70" />
        </div>
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {message}
        </p>
      </div>
    </main>
  );
}
