import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Menu } from "../components/ui";
import { Icon } from "../components/Icon";
import { MilahDragBar, MilahSearchField, MilahButton, type MilahSearchFieldProps } from "../components/milah";

/**
 * Unified top window drag bar.
 * Omit or keep `title` subtle when the view renders its own MilahPageHeader to avoid double titles.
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
    <MilahDragBar title={hideTitle ? undefined : title}>
      {children}
    </MilahDragBar>
  );
}

export function SearchField(props: MilahSearchFieldProps) {
  return <MilahSearchField {...props} />;
}

export function ToolButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <MilahButton variant="quiet" size="sm" {...props} />;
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
