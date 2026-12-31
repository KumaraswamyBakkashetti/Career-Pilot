import {
  BookIcon,
  BuildingIcon,
  ChartIcon,
  DashboardIcon,
  DocumentIcon,
  HelpIcon,
  MicIcon,
  RouteIcon,
  SettingsIcon,
  TargetIcon,
  UserIcon,
} from "./ui/Icons";

export const PAGES = [
  { id: "home", label: "Dashboard", Icon: DashboardIcon },
  { id: "profile", label: "My profile", Icon: UserIcon },
  { id: "resume", label: "Resume & evidence", Icon: DocumentIcon },
  { id: "gap", label: "Gap analysis", Icon: TargetIcon },
  { id: "roadmap", label: "Learning roadmap", Icon: RouteIcon },
  { id: "interviews", label: "Mock interviews", Icon: MicIcon },
  { id: "company", label: "Company prep", Icon: BuildingIcon },
  { id: "learning", label: "Learning hub", Icon: BookIcon },
  { id: "analytics", label: "Analytics", Icon: ChartIcon },
  { id: "settings", label: "Settings", Icon: SettingsIcon },
  { id: "help", label: "Help", Icon: HelpIcon },
] as const;
export type Page = (typeof PAGES)[number]["id"];

/** The dock. Phones have room for some of it, and search lists every page. */
export const DOCK_PAGES: readonly {
  id: Page;
  short: string;
  phone: boolean;
}[] = [
  { id: "home", short: "Dashboard", phone: true },
  { id: "gap", short: "Gap analysis", phone: true },
  { id: "roadmap", short: "Roadmap", phone: true },
  { id: "company", short: "Company", phone: false },
  { id: "interviews", short: "Interviews", phone: true },
  { id: "learning", short: "Learning", phone: false },
  { id: "analytics", short: "Analytics", phone: false },
];
