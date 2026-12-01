import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Menu } from "../components/ui";
import { Icon } from "../components/Icon";

export function WindowBar({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="mila-window-bar drag" data-tauri-drag-region>
    <strong data-tauri-drag-region>{title}</strong>
    <div className="mila-window-actions no-drag">{children}</div>
  </header>;
}

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  return <label className="mila-search">
    <Icon name="search" size={14} />
    <input type="search" data-find aria-label={label} placeholder={label} value={value}
      onChange={(event) => onChange(event.currentTarget.value)} />
  </label>;
}

export function ToolButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`mila-tool ${props.className ?? ""}`} />;
}

export function ReaderActions({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <Menu align="right" open={open} onClose={() => setOpen(false)}
    anchor={<ToolButton aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(!open)}><Icon name="more" size={16} /></ToolButton>}>
    <div className="reading-actions" onClick={event => {
      if ((event.target as Element).closest("button")) setOpen(false);
    }}>{children}</div>
  </Menu>;
}
