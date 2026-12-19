import type { SVGProps } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  AudioLines,
  Ban,
  BookMarked,
  BookOpen,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Dices,
  Download,
  Eye,
  FastForward,
  File,
  FileText,
  Flame,
  Folder,
  Globe,
  Grid3x3,
  GripVertical,
  HardDrive,
  Headphones,
  Image,
  Info,
  Keyboard,
  Languages,
  Laptop,
  Layers,
  LayoutGrid,
  Library,
  Lightbulb,
  Link,
  List,
  ListMusic,
  Maximize2,
  MessageSquare,
  MessagesSquare,
  Mic,
  Minimize2,
  Moon,
  MoreHorizontal,
  Music,
  PanelLeft,
  PanelRight,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Rewind,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  SplitSquareHorizontal,
  Square,
  Sun,
  Trash2,
  TrendingUp,
  Type,
  Upload,
  ExternalLink,
  User,
  Video,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from "lucide-react";

const LUCIDE_MAP = {
  playlist: ListMusic,
  grip: GripVertical,
  library: Library,
  book: BookOpen,
  cards: Layers,
  vocab: BookMarked,
  training: Layers,
  bigcards: LayoutGrid,
  smallcards: Grid3x3,
  rows: List,
  chart: TrendingUp,
  settings: Settings,
  plus: Plus,
  import: Download,
  search: Search,
  play: Play,
  pause: Pause,
  back: ArrowLeft,
  forward: ArrowRight,
  left: ChevronLeft,
  right: ChevronRight,
  close: X,
  check: Check,
  read: CheckCircle2,
  unread: Circle,
  repeat: Repeat,
  speaker: Volume2,
  moon: Moon,
  sun: Sun,
  more: MoreHorizontal,
  trash: Trash2,
  edit: Pencil,
  text: FileText,
  link: Link,
  file: File,
  wave: AudioLines,
  audio: Headphones,
  video: Video,
  sidebar: PanelLeft,
  panel: PanelRight,
  expand: Maximize2,
  shrink: Minimize2,
  sparkle: Sparkles,
  chunks: SplitSquareHorizontal,
  rewind: Rewind,
  ffwd: FastForward,
  back5: RotateCcw,
  fwd5: RotateCw,
  chevron: ChevronDown,
  up: ArrowUp,
  download: Download,
  cpu: Cpu,
  globe: Globe,
  type: Type,
  layers: Layers,
  flame: Flame,
  clock: Clock,
  eye: Eye,
  info: Info,
  ban: Ban,
  podcast: Mic,
  music: Music,
  export: Upload,
  external: ExternalLink,
  image: Image,
  chat: MessageSquare,
  debate: MessagesSquare,
  send: Send,
  stop: Square,
  bulb: Lightbulb,
  attach: Paperclip,
  laptop: Laptop,
  phone: Smartphone,
  cloud: Cloud,
  refresh: RefreshCw,
  copy: Copy,
  mute: VolumeX,
  lyrics: Music,
  speed: Clock,
  user: User,
  dice: Dices,
  box: Box,
  folder: Folder,
  keyboard: Keyboard,
  languages: Languages,
  sliders: SlidersHorizontal,
  disk: HardDrive,
} satisfies Record<string, LucideIcon>;

const FALLBACK_PATHS = {
  pageturn: "M6.5 3.5h7.5l4 4v13H6.5z M14 3.5v4h4 M9.5 14h5.5 M12.8 11.6l2.4 2.4-2.4 2.4",
  pagestay: "M6.5 3.5h7.5l4 4v13H6.5z M14 3.5v4h4 M9.5 14h5.5 M12.8 11.6l2.4 2.4-2.4 2.4 M3.5 4l17 16",
  youtube:
    "M3 8.5c0-1.6 1.1-2.8 2.7-2.9C7.6 5.4 9.8 5.3 12 5.3s4.4.1 6.3.3c1.6.1 2.7 1.3 2.7 2.9v7c0 1.6-1.1 2.8-2.7 2.9-1.9.2-4.1.3-6.3.3s-4.4-.1-6.3-.3C4.1 18.3 3 17.1 3 15.5z M10 9v6l5-3z",
  dropbox: "M7 3.5l5 3.2-5 3.2-5-3.2z M17 3.5l5 3.2-5 3.2-5-3.2z M2 13.1l5-3.2 5 3.2-5 3.2z M12 13.1l5-3.2 5 3.2-5 3.2z M7 17.8l5 3.2 5-3.2",
  gdrive: "M8.6 3.5h6.8l6.6 11.2-3.4 5.8H5.4L2 14.7z M8.6 3.5l6.6 11.2H22 M15.4 3.5L8.8 14.7l-3.4 5.8 M2 14.7h13.2",
  onedrive:
    "M8.6 19.5h9.9a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.6-1.2 4.2 4.2 0 0 0-.7 8.4z M5.2 15.2a3.7 3.7 0 0 1 1-7 5 5 0 0 1 8.4-2.6",
} as const;

export type IconName = keyof typeof LUCIDE_MAP | keyof typeof FALLBACK_PATHS;

export function Icon({
  name,
  size = 18,
  stroke = 1.5,
  className,
  ...rest
}: { name: IconName; size?: number; stroke?: number } & Omit<SVGProps<SVGSVGElement>, "stroke">) {
  const filled = name === "play" || name === "pause" || name === "stop";
  if (name in FALLBACK_PATHS) {
    const dPath = FALLBACK_PATHS[name as keyof typeof FALLBACK_PATHS];
    return (
      <svg
        className={className ? `icon ${className}` : "icon"}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={filled ? "currentColor" : "none"}
        stroke={filled ? "none" : "currentColor"}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...rest}
      >
        {dPath.split(" M").map((d, i) => (
          <path key={i} d={i === 0 ? d : "M" + d} />
        ))}
      </svg>
    );
  }
  const LucideGlyph = LUCIDE_MAP[name as keyof typeof LUCIDE_MAP];
  return (
    <LucideGlyph
      className={className ? `icon ${className}` : "icon"}
      size={size}
      strokeWidth={stroke}
      fill={filled ? "currentColor" : "none"}
      aria-hidden="true"
      {...rest}
    />
  );
}
