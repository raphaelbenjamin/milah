import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Menu } from "../components/ui";
import { Icon } from "../components/Icon";
import { MilaDragBar, MilaSearchField, MilaButton, type MilaSearchFieldProps } from "../components/mila";

/**
 * Unified top window drag bar.
 * Omit or keep `title` subtle when the view renders its own MilaPageHeader to avoid double titles.
 */
export function WindowBar({
  title,
  hideTitle = false,
  children,
}: {
  title?: string;
  hideTitle?: boolean;
  children?: ReactNode;
}) {
  return (
    <MilaDragBar title={hideTitle ? undefined : title}>
      {children}
    </MilaDragBar>
  );
}

export function SearchField(props: MilaSearchFieldProps) {
  return <MilaSearchField {...props} />;
}

export function ToolButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <MilaButton variant="quiet" size="sm" {...props} />;
}

export function ReaderActions({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Menu
      align="right"
      open={open}
      onClose={() => setOpen(false)}
      anchor={
        <ToolButton
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="more" size={16} />
        </ToolButton>
      }
    >
      <div
        className="reading-actions"
        onClick={(event) => {
          if ((event.target as Element).closest("button")) setOpen(false);
        }}
      >
        {children}
      </div>
    </Menu>
  );
}
