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

/** The bottom menu on phones. Every other page is behind the menu button. */
export const PHONE_PAGES: readonly { id: Page; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "interviews", label: "Practice" },
  { id: "analytics", label: "Analytics" },
  { id: "learning", label: "Learn" },
  { id: "profile", label: "Profile" },
];
