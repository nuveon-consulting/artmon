import { useEffect, useState } from "react";
import type { ExportFormat, ExportResult, HistoryQuery, HistoryView, UpdateStatus } from "../electron/types";
import { AppSidebar } from "@/components/app-sidebar";
import { ArtmonMark } from "@/components/artmon-mark";
import { LoadingScreen } from "@/components/loading-screen";
import { ThemeToggle } from "@/components/theme-toggle";
import { UpdateBanner } from "@/components/update-banner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isReportPage, pageTitle, type AppPage } from "@/nav";
import { DataPageView } from "@/views/data-pages";
import { ReportPageView } from "@/views/report-pages";

export function App() {
  const [view, setView] = useState<HistoryView | null>(null);
  const [range, setRange] = useState<HistoryQuery>({ fromDate: "2000-01-01", toDate: today() });
  const [page, setPage] = useState<AppPage>("snapshot");
  const [busy, setBusy] = useState(false);
  const [bootError, setBootError] = useState("");
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await window.artmon.startup();
        const nextRange = { fromDate: "2000-01-01", toDate: today() };
        const nextView = await window.artmon.query(nextRange);
        if (!cancelled) {
          setRange(nextRange);
          setView(nextView);
        }
      } catch (error) {
        if (!cancelled) {
          setBootError(error instanceof Error ? error.message : "artmon failed to start");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.artmon.updateStatus().then((status) => {
      if (!cancelled) {
        setUpdate(status);
      }
    });
    const unsubscribe = window.artmon.onUpdateChanged((status) => {
      setUpdate(status);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (
      !view ||
      (view.loginStep !== "browser" && !view.collecting && !(view.sessionActive && !view.snapshot))
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void pollLogin();
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [view, range]);

  async function pollLogin(): Promise<void> {
    const result = await window.artmon.checkLogin();
    const nextView = await window.artmon.query(range);
    setBusy(result.collecting || nextView.collecting);
    setView({
      ...nextView,
      loginStep: result.step,
      collecting: result.collecting || nextView.collecting,
      collectionError: result.collecting ? "" : result.error || nextView.collectionError,
      sessionActive: result.step === "authenticated",
    });
  }

  async function applyRange(next: HistoryQuery): Promise<void> {
    setBusy(true);
    try {
      setRange(next);
      setView(await window.artmon.query(next));
    } finally {
      setBusy(false);
    }
  }

  async function openLogin(): Promise<void> {
    setBusy(true);
    try {
      const started = await window.artmon.beginLogin();
      const nextView = await window.artmon.query(range);
      setView({
        ...nextView,
        loginStep: started.step,
        collecting: started.collecting,
        collectionError: started.error,
        sessionActive: started.step === "authenticated",
      });
    } finally {
      setBusy(false);
    }
  }

  async function refresh(): Promise<void> {
    setBusy(true);
    setView((current) => (current ? { ...current, collecting: true, collectionError: "" } : current));
    try {
      setView(await window.artmon.refresh());
    } catch {
      setView(await window.artmon.query(range));
    } finally {
      setBusy(false);
    }
  }

  async function downloadPublicHistory(): Promise<void> {
    setBusy(true);
    try {
      setView(await window.artmon.downloadPublicHistory());
    } finally {
      setBusy(false);
    }
  }

  async function exportHistory(format: ExportFormat): Promise<ExportResult> {
    setBusy(true);
    try {
      const result = await window.artmon.exportHistory({
        format,
        fromDate: range.fromDate,
        toDate: range.toDate,
      });
      setExportResult(result.canceled ? null : result);
      return result;
    } catch (error) {
      const failed: ExportResult = {
        canceled: false,
        format,
        fileName: "",
        tableCount: 0,
        rowCount: 0,
        error: error instanceof Error ? error.message : "Export failed",
      };
      setExportResult(failed);
      return failed;
    } finally {
      setBusy(false);
    }
  }

  async function installUpdate(): Promise<void> {
    setUpdate(await window.artmon.installUpdate());
  }

  async function dismissUpdate(): Promise<void> {
    setUpdate(await window.artmon.dismissUpdate());
  }

  async function openReleases(): Promise<void> {
    await window.artmon.openReleases();
  }

  if (bootError) {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center bg-background px-6">
        <div className="flex w-full max-w-md flex-col items-center text-center">
          <ArtmonMark className="size-20 rounded-[22%] shadow-lg" />
          <h1 className="mt-5 text-2xl font-medium tracking-tight">artmon</h1>
          <p className="mt-1 text-xs text-muted-foreground">{window.artmon.appVersion()}</p>
          <Alert variant="destructive" className="mt-8 text-left">
            <AlertTitle>artmon could not start</AlertTitle>
            <AlertDescription>{bootError}</AlertDescription>
          </Alert>
        </div>
      </main>
    );
  }

  if (!view) {
    return <LoadingScreen />;
  }

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar
          page={page}
          view={view}
          update={update}
          onPage={setPage}
          onInstallUpdate={() => {
            void installUpdate();
          }}
          onOpenReleases={() => {
            void openReleases();
          }}
        />
        <SidebarInset>
          <header className="flex h-14 items-center gap-3 border-b px-4">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-6" />
            <div>
              <p className="text-xs text-muted-foreground">{isReportPage(page) ? "Reports" : "Data"}</p>
              <h1 className="text-sm font-medium">{pageTitle(page)}</h1>
            </div>
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </header>
          <div className="grid gap-4 p-4">
            {update ? (
              <UpdateBanner
                status={update}
                onInstall={() => {
                  void installUpdate();
                }}
                onDismiss={() => {
                  void dismissUpdate();
                }}
                onOpenReleases={() => {
                  void openReleases();
                }}
              />
            ) : null}
            {exportResult && page === "export" ? (
              <Alert variant={exportResult.error ? "destructive" : "default"}>
                <AlertTitle>{exportResult.error ? "Export failed" : "History exported"}</AlertTitle>
                <AlertDescription>
                  {exportResult.error
                    ? exportResult.error
                    : `Saved ${exportResult.fileName} with ${exportResult.rowCount} ${
                        exportResult.rowCount === 1 ? "row" : "rows"
                      } across ${exportResult.tableCount} tables.`}
                </AlertDescription>
              </Alert>
            ) : null}
            {isReportPage(page) ? (
              <ReportPageView
                page={page}
                view={view}
                range={range}
                onRange={(next) => {
                  void applyRange(next);
                }}
              />
            ) : (
              <DataPageView
                page={page}
                view={view}
                range={range}
                busy={busy}
                onRange={(next) => {
                  void applyRange(next);
                }}
                onOpenLogin={() => {
                  void openLogin();
                }}
                onRefresh={() => {
                  void refresh();
                }}
                onDownloadPublicHistory={() => {
                  void downloadPublicHistory();
                }}
                onExport={exportHistory}
              />
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
