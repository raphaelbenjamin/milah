import { Check, ChevronDown, Settings, TrendingUp, X } from "lucide-react";
import {
  useState,
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "../Icon";
import { Menu } from "../ui";
import { t } from "../../lib/i18n";
import { formatNumber, useApp } from "../../lib/store";

export { Menu, Segmented, Sheet, Switch, Toasts, ScrollTop } from "../ui";

/* ---------- Window Drag Bar (Borderless, Traffic-Light Safe) ---------- */

export function MilaDragBar({
  title,
  leading,
  hideUtils = false,
  children,
}: {
  /** Subtle chrome title; omit when the view already displays a prominent PageHeader */
  title?: string;
  leading?: ReactNode;
  hideUtils?: boolean;
  children?: ReactNode;
}) {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const streak = useApp((s) => s.streak);

  return (
    <header className="mila-drag-bar drag" data-tauri-drag-region>
      <div className="mila-drag-bar__leading" data-tauri-drag-region>
        {leading}
        {title ? (
          <span className="mila-drag-bar__title" data-tauri-drag-region>
            {title}
          </span>
        ) : null}
      </div>
      <div className="mila-drag-bar__actions no-drag">
        {!hideUtils ? (
          <div className="mila-top-utils" role="group" aria-label={t("Utilitaires", "Utilities")}>
            <button
              type="button"
              className={`mila-icon-btn mila-top-util-btn ${streak && streak.current > 0 ? "has-badge" : ""}`}
              aria-current={view === "progress" ? "page" : undefined}
              aria-label={t("Progrès", "Progress")}
              title={t("Progrès", "Progress")}
              onClick={() => go("progress")}
            >
              <TrendingUp size={15} strokeWidth={1.6} />
              {streak && streak.current > 0 ? (
                <span className="mila-top-util-badge num">{formatNumber(streak.current)}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="mila-icon-btn mila-top-util-btn"
              aria-current={view === "settings" ? "page" : undefined}
              aria-label={t("Réglages", "Settings")}
              title={t("Réglages", "Settings")}
              onClick={() => go("settings")}
            >
              <Settings size={15} strokeWidth={1.6} />
            </button>
          </div>
        ) : null}
        {children}
      </div>
    </header>
  );
}

/* ---------- Single Page Header (Things / Apple Books Rhythm) ---------- */

export function MilaPageHeader({
  title,
  meta,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mila-page-head">
      <div className="mila-page-head__left">
        <h1 className="mila-page-head__title">{title}</h1>
        {meta ? <p className="mila-page-head__meta">{meta}</p> : null}
      </div>
      {children ? <div className="mila-page-head__right">{children}</div> : null}
    </div>
  );
}

/* ---------- Unified Buttons ---------- */

export type MilaButtonVariant = "primary" | "secondary" | "quiet" | "danger";

export interface MilaButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MilaButtonVariant;
  size?: "sm" | "md";
  pill?: boolean;
  icon?: IconName;
}

export function MilaButton({
  variant = "secondary",
  size = "md",
  pill = false,
  icon,
  className = "",
  children,
  ...props
}: MilaButtonProps) {
  const classes = [
    "mila-btn",
    `mila-btn--${variant}`,
    size === "sm" ? "mila-btn--sm" : "",
    pill ? "mila-btn--pill" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button type="button" {...props} className={classes}>
      {icon ? <Icon name={icon} size={size === "sm" ? 13 : 14} /> : null}
      {children}
    </button>
  );
}

export interface MilaIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: "sm" | "md";
  pill?: boolean;
}

export function MilaIconButton({
  size = "md",
  pill = false,
  className = "",
  ...props
}: MilaIconButtonProps) {
  const classes = [
    "mila-icon-btn",
    size === "sm" ? "mila-icon-btn--sm" : "",
    pill ? "mila-icon-btn--pill" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <button type="button" {...props} className={classes} />;
}

/* ---------- Unified Search Field ---------- */

export type MilaSearchFieldProps = Omit<
  ComponentPropsWithRef<"input">,
  "type" | "value" | "onChange" | "aria-label"
> & {
  label: string;
  icon?: IconName;
  value: string;
  onChange(value: string): void;
};

export function MilaSearchField({
  label,
  placeholder = label,
  icon = "search",
  value,
  onChange,
  className = "",
  ...inputProps
}: MilaSearchFieldProps) {
  return (
    <label className={`mila-search-field ${className}`.trim()}>
      <Icon name={icon} size={14} />
      <input
        {...inputProps}
        type="search"
        data-find
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        spellCheck={false}
      />
      {value ? (
        <button
          type="button"
          className="mila-search-clear"
          aria-label={t("Effacer la recherche", "Clear search")}
          onClick={() => onChange("")}
        >
          <X size={11} strokeWidth={2} />
        </button>
      ) : null}
    </label>
  );
}

/* ---------- Custom macOS Frosted Dropdown Select ---------- */

export interface MilaSelectOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

export function MilaSelect<T extends string>({
  value,
  options,
  onChange,
  label,
  variant = "quiet",
  align = "left",
}: {
  value: T;
  options: MilaSelectOption<T>[];
  onChange(value: T): void;
  label: string;
  variant?: "quiet" | "bordered";
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      align={align}
      anchor={
        <button
          type="button"
          className={`mila-select-trigger mila-select-trigger--${variant}`}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {current?.icon ? <Icon name={current.icon} size={14} /> : null}
          <span>{current?.label}</span>
          <ChevronDown size={13} strokeWidth={1.75} className="mila-select-chevron" />
        </button>
      }
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            className="mila-menu-item"
            onClick={() => {
              onChange(option.value);
              setOpen(false);
            }}
          >
            <span className="mila-menu-item__label">
              {option.icon ? <Icon name={option.icon} size={14} /> : null}
              <span>{option.label}</span>
            </span>
            {selected ? <Check size={13} strokeWidth={2} className="mila-menu-item__check" /> : null}
          </button>
        );
      })}
    </Menu>
  );
}

/* ---------- Unified Filter Pills ---------- */

export function MilaFilterPills<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange(value: T): void;
  label: string;
}) {
  return (
    <div className="mila-filter-pills" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="mila-filter-pill"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          <span>{option.label}</span>
          {option.count !== undefined ? (
            <span className="num" style={{ opacity: 0.65, fontSize: 11.5 }}>
              {option.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/* ---------- Unified Segmented Control ---------- */

export function MilaSegmented<T extends string>({
  value,
  options,
  onChange,
  label,
  iconsOnly = false,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange(value: T): void;
  label: string;
  iconsOnly?: boolean;
}) {
  const selected = Math.max(0, options.findIndex((o) => o.value === value));

  return (
    <div
      className={`mila-segmented ${iconsOnly ? "mila-segmented--icons" : ""}`.trim()}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        const next = {
          ArrowLeft: index - 1,
          ArrowRight: index + 1,
          Home: 0,
          End: options.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = (next + options.length) % options.length;
        buttons[target]?.focus();
        onChange(options[target].value);
      }}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={index === selected ? 0 : -1}
          aria-label={option.title}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Unified Progress Bar ---------- */

export function MilaProgressBar({
  value,
  max = 100,
  accent = false,
  className = "",
}: {
  value: number;
  max?: number;
  accent?: boolean;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  return (
    <div
      className={`mila-progress ${accent ? "mila-progress--accent" : ""} ${className}`.trim()}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="mila-progress__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------- Unified Empty State ---------- */

export function MilaEmptyState({
  icon,
  title,
  description,
  actions,
}: {
  icon: IconName;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mila-empty">
      <div className="mila-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </div>
      <h2 className="mila-empty__title">{title}</h2>
      {description ? <p className="mila-empty__desc">{description}</p> : null}
      {actions ? <div className="mila-empty__actions">{actions}</div> : null}
    </div>
  );
}
