import { useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { api } from '../api/drive';
import { errText } from '../components/dialogs';
import { useToast } from '../components/ui';

/**
 * Drag items onto a folder to move them there. The dragged ids travel in their own data type, so
 * dropping files from the computer (uploads) is never mistaken for a move.
 */
export const DRAG_TYPE = 'application/x-drive-items';

let dragging: string[] = [];

/** Props for something that can be dragged: the ids to move (the selection, or just this item). */
export function dragSource(ids: () => string[]) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      dragging = ids();
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragging));
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragEnd: () => {
      dragging = [];
    },
  };
}

/** True when the drag carries Drive items that may land on this folder (not on itself). */
export const canDrop = (e: DragEvent, folderId: string | null) => e.dataTransfer.types.includes(DRAG_TYPE) && !(folderId && dragging.includes(folderId));

/** The dragged ids from a drop event. */
export function droppedIds(e: DragEvent): string[] {
  try {
    return JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as string[];
  } catch {
    return [];
  }
}

/** Moves the items one by one into the folder, then refreshes lists and says how it went. */
export async function moveItems(ids: string[], folderId: string | null, label: string, done: { refresh: () => void; toast: (msg: string, kind?: 'ok' | 'error') => void }) {
  const list = ids.filter((id) => id !== folderId);
  if (!list.length) return;
  let moved = 0;
  let failure = '';
  for (const id of list) {
    try {
      await api.move(id, folderId);
      moved++;
    } catch (err) {
      failure = errText(err);
    }
  }
  done.refresh();
  if (moved) done.toast(`Moved ${moved === 1 ? '1 item' : `${moved} items`} to ${label}`);
  if (failure) done.toast(failure, 'error');
}

/** A folder (or My Drive, folderId null) that dragged items can be dropped on. */
export function useDropTarget(folderId: string | null, label: string) {
  const qc = useQueryClient();
  const toast = useToast();
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!canDrop(e, folderId)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!canDrop(e, folderId)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        void moveItems(droppedIds(e), folderId, label, { refresh: () => void qc.invalidateQueries({ queryKey: ['list'] }), toast });
      },
    },
  };
}
