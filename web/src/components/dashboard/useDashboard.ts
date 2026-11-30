import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { WIDGETS } from './registry';

// The space's dashboard, kept in step with the server: changes show at once and are saved a moment
// later; other people's changes arrive through the change log (store.ts sends 'linkr:dashboard').

export type Box = { i: string; x: number; y: number; w: number; h: number };
export type Breakpoint = 'lg' | 'md' | 'xs';
export type Layouts = Partial<Record<Breakpoint, Box[]>>;
export type WidgetConfig = Record<string, unknown>;
export type WidgetEntry = { id: string; type: string; config: WidgetConfig };
export type Dashboard = {
  spaceId: string;
  widgets: WidgetEntry[];
  layout: Layouts;
  updatedAt: string | null;
  updatedBy: string | null;
};

export const COLUMNS: Record<Breakpoint, number> = { lg: 12, md: 6, xs: 1 };
export const MAX_WIDGETS = 50;

// What a dashboard that was never set up shows, until someone changes it.
const STARTERS: { type: string; x: number; y: number }[] = [
  { type: 'clock', x: 0, y: 0 },
  { type: 'calendar', x: 4, y: 0 },
  { type: 'todo', x: 8, y: 0 },
  { type: 'recent', x: 0, y: 6 },
  { type: 'links', x: 6, y: 6 },
];

function starter(spaceId: string): Dashboard {
  const widgets: WidgetEntry[] = [];
  const lg: Box[] = [];
  for (const { type, x, y } of STARTERS) {
    const def = WIDGETS[type];
    if (!def) continue;
    const id = newId();
    widgets.push({ id, type, config: structuredClone(def.defaultConfig) });
    lg.push({ i: id, x, y, ...def.defaultSize });
  }
  return { spaceId, widgets, layout: { lg }, updatedAt: null, updatedBy: null };
}

const showError = (error: unknown) =>
  toast.error(error instanceof ApiError ? error.message : 'The dashboard couldn’t be saved');

export function useDashboard(spaceId: string) {
  const [board, setBoard] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);
  // Local changes not yet saved: remote updates wait until they are, so typing isn't undone.
  const pending = useRef(0);
  const latest = useRef<Dashboard | null>(null);
  const saveTimer = useRef(0);
  const configTimers = useRef(new Map<string, number>());

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const data = await api.get<Dashboard>(`/spaces/${spaceId}/dashboard`);
      const next = data.updatedAt === null && data.widgets.length === 0 ? starter(spaceId) : data;
      latest.current = next;
      setBoard(next);
    } catch {
      setFailed(true);
    }
  }, [spaceId]);

  useEffect(() => {
    setBoard(null);
    void load();
  }, [load]);

  useEffect(() => {
    const onRemote = (event: Event) => {
      const data = (event as CustomEvent<Dashboard>).detail;
      if (data?.spaceId !== spaceId || pending.current > 0) return;
      latest.current = data;
      setBoard(data);
    };
    window.addEventListener('linkr:dashboard', onRemote);
    return () => window.removeEventListener('linkr:dashboard', onRemote);
  }, [spaceId]);

  useEffect(
    () => () => {
      window.clearTimeout(saveTimer.current);
      for (const timer of configTimers.current.values()) window.clearTimeout(timer);
    },
    []
  );

  const putNow = useCallback(async () => {
    const current = latest.current;
    if (!current) return;
    try {
      const saved = await api.put<Dashboard>(`/spaces/${spaceId}/dashboard`, {
        widgets: current.widgets,
        layout: current.layout,
      });
      if (latest.current === current) latest.current = { ...current, updatedAt: saved.updatedAt };
    } catch (error) {
      showError(error);
      void load();
    } finally {
      pending.current = Math.max(0, pending.current - 1);
    }
  }, [spaceId, load]);

  // The whole dashboard: widgets added, removed, moved or resized.
  const update = useCallback(
    (change: (board: Dashboard) => Dashboard) => {
      const current = latest.current;
      if (!current) return;
      const next = change(current);
      latest.current = next;
      setBoard(next);
      if (!saveTimer.current) pending.current++;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = 0;
        void putNow();
      }, 500);
    },
    [putNow]
  );

  // One widget's settings, saved on their own (see the server route) unless the board itself is
  // waiting to be saved, or was never saved (then the whole board goes).
  const setConfig = useCallback(
    (widgetId: string, config: WidgetConfig) => {
      const current = latest.current;
      if (!current) return;
      const next = {
        ...current,
        widgets: current.widgets.map((widget) => (widget.id === widgetId ? { ...widget, config } : widget)),
      };
      latest.current = next;
      setBoard(next);
      if (saveTimer.current || current.updatedAt === null) {
        update((board) => board);
        return;
      }
      const timers = configTimers.current;
      if (!timers.has(widgetId)) pending.current++;
      window.clearTimeout(timers.get(widgetId));
      timers.set(
        widgetId,
        window.setTimeout(async () => {
          timers.delete(widgetId);
          const widget = latest.current?.widgets.find((w) => w.id === widgetId);
          try {
            if (widget) await api.patch(`/spaces/${spaceId}/dashboard/widgets/${widgetId}`, { config: widget.config });
          } catch (error) {
            showError(error);
            void load();
          } finally {
            pending.current = Math.max(0, pending.current - 1);
          }
        }, 400)
      );
    },
    [spaceId, update, load]
  );

  return { board, failed, reload: load, update, setConfig };
}
