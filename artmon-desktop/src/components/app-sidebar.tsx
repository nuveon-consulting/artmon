import {
  Banknote,
  ChartLine,
  Database,
  Download,
  Landmark,
  Receipt,
  Scale,
  TableProperties,
  Wallet,
} from "lucide-react";
import type { HistoryView, UpdateStatus } from "../../electron/types";
import { DATA_PAGES, REPORT_PAGES, type AppPage } from "@/nav";
import { updateBadgeLabel } from "@/components/update-banner";
import { Badge } from "@/components/ui/badge";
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
  export: Download,
  collection: TableProperties,
} as const;

const REPORT_ICONS = {
  "unit-prices": ChartLine,
  "cpi-adjusted": Scale,
  "rba-adjusted": Landmark,
  movements: Banknote,
  "contribution-earnings": Wallet,
  "cpi-adjusted-portfolio": Scale,
  "cpi-adjusted-earnings": Scale,
  "rba-adjusted-earnings": Landmark,
} as const;

export function AppSidebar({
  page,
  view,
  update,
  onPage,
}: {
  page: AppPage;
  view: HistoryView;
  update: UpdateStatus | null;
  onPage: (page: AppPage) => void;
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
          {update ? (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs text-muted-foreground">{update.currentVersion}</span>
              {updateBadgeLabel(update) ? <Badge>{updateBadgeLabel(update)}</Badge> : null}
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Member Online</span>
            <Badge variant={view.sessionActive ? "default" : "secondary"}>{sessionLabel(view)}</Badge>
          </div>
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
