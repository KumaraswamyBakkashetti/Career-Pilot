import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Icon({
  children,
  size = 18,
  ...props
}: IconProps & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SparkleIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M12 3l1.9 5.3L19.2 10l-5.3 1.9L12 17.2l-1.9-5.3L4.8 10l5.3-1.7L12 3z" />
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
    </Icon>
  );
}

export function DashboardIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="8" height="9" rx="2" />
      <rect x="13" y="3" width="8" height="5" rx="2" />
      <rect x="13" y="10" width="8" height="11" rx="2" />
      <rect x="3" y="14" width="8" height="7" rx="2" />
    </Icon>
  );
}

export function CompassIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.8 13.8 8.5 15.5 10.2 10.2 15.5 8.5" />
    </Icon>
  );
}

export function MicIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21" />
      <line x1="9" y1="21" x2="15" y2="21" />
    </Icon>
  );
}

export function HistoryIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function UserIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </Icon>
  );
}

export function DocumentIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <polyline points="14 3 14 8 19 8" />
      <line x1="9" y1="13" x2="15" y2="13" />
      <line x1="9" y1="17" x2="13" y2="17" />
    </Icon>
  );
}

export function ShieldIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z" />
      <path d="M9.5 12l1.8 1.8 3.4-3.6" />
    </Icon>
  );
}

export function CheckCircleIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.8 12.2l2.2 2.2 4.4-4.6" />
    </Icon>
  );
}

export function ArrowRightIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </Icon>
  );
}

export function ArrowUpRightIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <line x1="7" y1="17" x2="17" y2="7" />
      <polyline points="8 7 17 7 17 16" />
    </Icon>
  );
}

export function TrashIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <polyline points="4 7 20 7" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </Icon>
  );
}

export function RefreshIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M21 12a9 9 0 0 0-15.4-6.4L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 15.4 6.4L21 16" />
      <path d="M16 16h5v5" />
    </Icon>
  );
}

export function UploadIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </Icon>
  );
}

export function ChevronDownIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <polyline points="6 9 12 15 18 9" />
    </Icon>
  );
}

export function TargetIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </Icon>
  );
}

export function RouteIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="5" r="2.5" />
      <path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" />
    </Icon>
  );
}

export function BuildingIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 8h1M14 8h1M9 12h1M14 12h1M10 21v-4h4v4" />
    </Icon>
  );
}

export function BookIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2z" />
      <path d="M12 6v14" />
    </Icon>
  );
}

export function ChartIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M4 4v16h16" />
      <path d="M8 15l4-5 3 3 5-7" />
    </Icon>
  );
}

export function SettingsIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </Icon>
  );
}

export function HelpIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8" />
      <path d="M12 17h.01" />
    </Icon>
  );
}

export function SearchIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </Icon>
  );
}

export function BookmarkIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M6 4h12v17l-6-4-6 4z" />
    </Icon>
  );
}

export function MenuIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  );
}

export function PeopleIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 5a3.5 3.5 0 0 1 0 6.5M18.5 15a6.5 6.5 0 0 1 3 5" />
    </Icon>
  );
}

export function CodeIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
    </Icon>
  );
}

export function PencilIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M4 20l1-5L16 4l4 4L9 19z" />
    </Icon>
  );
}

export function SignOutIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />
    </Icon>
  );
}

export function SunIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1" />
    </Icon>
  );
}

export function MoonIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </Icon>
  );
}

export function FlameIcon(props: IconProps & { size?: number }) {
  return (
    <Icon {...props}>
      <path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-2.5 1.5-4 2.5-5.5.5 1.5 1 2 2 2.5C10.5 8 11 5.5 12 3z" />
    </Icon>
  );
}
