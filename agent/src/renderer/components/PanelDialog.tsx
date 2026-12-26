import { useLayoutEffect, useRef, type ReactNode } from "react";

type Props = { className: string; title: string; onClose?: () => void; children: ReactNode };

export function PanelDialog({ className, title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className={className} aria-label={title} onCancel={(event) => {
      // React owns visibility. Automation stays visible until the task ends.
      event.preventDefault();
      onClose?.();
    }}>
      {children}
    </dialog>
  );
}
