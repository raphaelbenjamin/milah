import {
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "../Icon";
import { t } from "../../lib/i18n";
import { formatNumber, useApp } from "../../lib/store";

export { Menu, Segmented, Sheet, Switch, Toasts, ScrollTop } from "../ui";

/* ---------- Window Drag Bar (Borderless, Traffic-Light Safe) ---------- */

export function MilahDragBar({
  title,
  leading,
  hideBack = false,
  hideUtils = false,
  children,
}: {
  /** Subtle chrome title; omit when the view already displays a prominent PageHeader */
  title?: string;
  leading?: ReactNode;
  hideBack?: boolean;
  hideUtils?: boolean;
  children?: ReactNode;
}) {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const streak = useApp((s) => s.streak);
  const showBack = !hideBack && view !== "library";

  return (
    <header className="milah-drag-bar drag" data-tauri-drag-region>
      <div className="milah-drag-bar__leading" data-tauri-drag-region>
        {showBack ? (
          <button
            type="button"
            className="icon-btn milah-drag-bar__back no-drag"
            onClick={() => go("library")}
            aria-label={t("Retour à la bibliothèque", "Back to the library")}
            title={t("Retour à la bibliothèque", "Back to the library")}
          >
            <Icon name="back" size={18} />
          </button>
        ) : null}
        {leading}
        {title ? (
          <span className="milah-drag-bar__title" data-tauri-drag-region>
            {title}
          </span>
        ) : null}
      </div>
      <div className="milah-drag-bar__actions no-drag">
        {!hideUtils ? (
          <div className="milah-utility-capsule milah-top-utils" role="group" aria-label={t("Utilitaires", "Utilities")}>
            <button
              type="button"
              className={`milah-icon-btn milah-top-util-btn ${streak && streak.current > 0 ? "has-badge" : ""}`}
              aria-current={view === "progress" ? "page" : undefined}
              aria-label={t("Progrès", "Progress")}
              title={t("Progrès", "Progress")}
              onClick={() => go("progress")}
            >
              <Icon name="chart" size={15} stroke={1.5} />
              {streak && streak.current > 0 ? (
                <span className="milah-top-util-badge num">{formatNumber(streak.current)}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="milah-icon-btn milah-top-util-btn"
              data-tour="settings-btn"
              aria-current={view === "settings" ? "page" : undefined}
              aria-label={t("Réglages", "Settings")}
              title={t("Réglages", "Settings")}
              onClick={() => go("settings")}
            >
              <Icon name="settings" size={15} stroke={1.5} />
            </button>
          </div>
        ) : null}
        {children ? (
          <div className="milah-utility-capsule milah-top-context">
            {children}
          </div>
        ) : null}
      </div>
    </header>
  );
}

/* ---------- Single Page Header (Things / Apple Books Rhythm) ---------- */

export function MilahPageHeader({
  title,
  meta,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="milah-page-head">
      <div className="milah-page-head__left">
        <h1 className="milah-page-head__title">{title}</h1>
        {meta ? <p className="milah-page-head__meta">{meta}</p> : null}
      </div>
      {children ? <div className="milah-page-head__right">{children}</div> : null}
    </div>
  );
}

/* ---------- Unified Buttons ---------- */

export type MilahButtonVariant = "primary" | "secondary" | "quiet" | "danger";

export interface MilahButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MilahButtonVariant;
  size?: "sm" | "md";
  pill?: boolean;
  icon?: IconName;
}

export function MilahButton({
  variant = "secondary",
  size = "md",
  pill = false,
  icon,
  className = "",
  children,
  ...props
}: MilahButtonProps) {
  const classes = [
    "milah-btn",
    `milah-btn--${variant}`,
    size === "sm" ? "milah-btn--sm" : "",
    pill ? "milah-btn--pill" : "",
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

export interface MilahIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: "sm" | "md";
  pill?: boolean;
}

export function MilahIconButton({
  size = "md",
  pill = false,
  className = "",
  ...props
}: MilahIconButtonProps) {
  const classes = [
    "milah-icon-btn",
    size === "sm" ? "milah-icon-btn--sm" : "",
    pill ? "milah-icon-btn--pill" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <button type="button" {...props} className={classes} />;
}

/* ---------- Unified Search Field ---------- */

export type MilahSearchFieldProps = Omit<
  ComponentPropsWithRef<"input">,
  "type" | "value" | "onChange" | "aria-label"
> & {
  label: string;
  icon?: IconName;
  value: string;
  onChange(value: string): void;
};

export function MilahSearchField({
  label,
  placeholder = label,
  icon = "search",
  value,
  onChange,
  className = "",
  ...inputProps
}: MilahSearchFieldProps) {
  return (
    <label className={`milah-search-field ${className}`.trim()}>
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
          className="milah-search-clear"
          aria-label={t("Effacer la recherche", "Clear search")}
          onClick={() => onChange("")}
        >
          <Icon name="close" size={11} stroke={1.5} />
        </button>
      ) : null}
    </label>
  );
}

/* ---------- Unified Filter Pills ---------- */

export function MilahFilterPills<T extends string>({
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
    <div className="milah-filter-pills" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="milah-filter-pill"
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

export function MilahSegmented<T extends string>({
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
      className={`milah-segmented ${iconsOnly ? "milah-segmented--icons" : ""}`.trim()}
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

export function MilahProgressBar({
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
      className={`milah-progress ${accent ? "milah-progress--accent" : ""} ${className}`.trim()}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="milah-progress__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------- Unified Empty State ---------- */

export function MilahEmptyState({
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
    <div className="milah-empty">
      <div className="milah-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </div>
      <h2 className="milah-empty__title">{title}</h2>
      {description ? <p className="milah-empty__desc">{description}</p> : null}
      {actions ? <div className="milah-empty__actions">{actions}</div> : null}
    </div>
  );
}

/* ---------- Opaque Grouped Settings Primitives ---------- */

export function GroupedSection({
  title,
  description,
  className = "",
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`milah-grouped-section ${className}`.trim()}>
      {title || description ? (
        <header className="milah-grouped-section__head">
          {title ? <h3 className="milah-grouped-section__title">{title}</h3> : null}
          {description ? <p className="milah-grouped-section__desc">{description}</p> : null}
        </header>
      ) : null}
      <div className="milah-grouped-section__body">{children}</div>
    </section>
  );
}

export function SettingRow({
  label,
  description,
  className = "",
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`milah-setting-row ${className}`.trim()}>
      <div className="milah-setting-row__meta">
        <div className="milah-setting-row__label">{label}</div>
        {description ? <div className="milah-setting-row__desc">{description}</div> : null}
      </div>
      <div className="milah-setting-row__control">{children}</div>
    </div>
  );
}

/* ---------- Status Notice (Info / Warn / Error) ---------- */

export function StatusNotice({
  variant = "info",
  icon,
  title,
  children,
  action,
  className = "",
}: {
  variant?: "info" | "warn" | "error";
  icon?: IconName;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const defaultIcon: IconName = variant === "error" ? "ban" : "info";
  return (
    <div
      className={`milah-status-notice milah-status-notice--${variant} ${className}`.trim()}
      role={variant === "error" ? "alert" : "status"}
    >
      <Icon name={icon ?? defaultIcon} size={15} stroke={1.5} />
      <div className="milah-status-notice__body">
        {title ? <strong className="milah-status-notice__title">{title}</strong> : null}
        {children ? <div className="milah-status-notice__text">{children}</div> : null}
      </div>
      {action ? <div className="milah-status-notice__action">{action}</div> : null}
    </div>
  );
}
