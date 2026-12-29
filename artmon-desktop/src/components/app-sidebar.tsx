import {
  Banknote,
  ChartLine,
  Database,
  Landmark,
  Receipt,
  Scale,
  TableProperties,
  Wallet,
} from "lucide-react";
import type { HistoryView, LoginStep } from "../../electron/types";
import { DATA_PAGES, REPORT_PAGES, type AppPage } from "@/nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

const DATA_ICONS = {
  snapshot: Database,
  performance: ChartLine,
  fees: Receipt,
  contributions: Wallet,
  "public-history": Landmark,
  collection: TableProperties,
} as const;

const REPORT_ICONS = {
  "unit-prices": ChartLine,
  "cpi-adjusted": Scale,
  "rba-adjusted": Landmark,
  movements: Banknote,
} as const;

export function AppSidebar({
  page,
  view,
  busy,
  onPage,
  onOpenLogin,
  onRefresh,
}: {
  page: AppPage;
  view: HistoryView;
  busy: boolean;
  onPage: (page: AppPage) => void;
  onOpenLogin: () => void;
  onRefresh: () => void;
}) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="artmon">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                A
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">artmon</span>
                <span className="truncate text-xs text-muted-foreground">ART history</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Data</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {DATA_PAGES.map((item) => {
                const Icon = DATA_ICONS[item.id];
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={page === item.id}
                      tooltip={item.label}
                      onClick={() => onPage(item.id)}
                    >
                      <Icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Reports</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {REPORT_PAGES.map((item) => {
                const Icon = REPORT_ICONS[item.id];
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={page === item.id}
                      tooltip={item.label}
                      onClick={() => onPage(item.id)}
                    >
                      <Icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="grid gap-2 px-2 py-1 group-data-[collapsible=icon]:hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Member Online</span>
            <Badge variant={view.sessionActive ? "default" : "secondary"}>{sessionLabel(view)}</Badge>
          </div>
          {sessionAction(view.loginStep, view.sessionActive) === "login" ? (
            <Button size="sm" disabled={busy} onClick={onOpenLogin}>
              Open ART login
            </Button>
          ) : null}
          {sessionAction(view.loginStep, view.sessionActive) === "refresh" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={onRefresh}>
              Refresh from ART
            </Button>
          ) : null}
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function sessionLabel(view: HistoryView): string {
  if (view.sessionActive && view.loginStep === "authenticated") {
    return "Signed in";
  }
  switch (view.loginStep) {
    case "signed_out":
      return "Signed out";
    case "browser":
      return "Signing in";
    case "authenticated":
      return "Signed in";
    default: {
      const exhaustive: never = view.loginStep;
      throw new Error(`Unhandled login step: ${exhaustive}`);
    }
  }
}

function sessionAction(step: LoginStep, sessionActive: boolean): "login" | "refresh" | "wait" {
  if (sessionActive && step === "authenticated") {
    return "refresh";
  }
  switch (step) {
    case "signed_out":
      return "login";
    case "browser":
      return "wait";
    case "authenticated":
      return "refresh";
    default: {
      const exhaustive: never = step;
      throw new Error(`Unhandled login step: ${exhaustive}`);
    }
  }
}
