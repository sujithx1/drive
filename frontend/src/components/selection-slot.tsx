import { createContext, useContext, useState, type ReactNode } from 'react';

/**
 * Where a file list's selection bar shows: in place of the filter chips, as in Drive, so selecting
 * a file never pushes the list down. Pages wrap their content in the provider and put the chips in
 * the slot; a file list inside portals its bar there while something is selected.
 */
interface Slot {
  target: HTMLElement | null;
  setTarget: (el: HTMLElement | null) => void;
  active: boolean;
  setActive: (on: boolean) => void;
}
const Ctx = createContext<Slot | null>(null);
export const useSelectionSlot = () => useContext(Ctx);

export function SelectionSlotProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  return <Ctx.Provider value={{ target, setTarget, active, setActive }}>{children}</Ctx.Provider>;
}

/** Shows its children (the chips) unless a selection bar is using the space. */
export function SelectionSlot({ children }: { children: ReactNode }) {
  const slot = useContext(Ctx);
  return (
    <div className="flex min-h-10 min-w-0 flex-1 items-center">
      <div ref={slot?.setTarget} className="contents" />
      {!slot?.active && children}
    </div>
  );
}
