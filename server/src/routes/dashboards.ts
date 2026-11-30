import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { nowIso } from '../db/client.ts';
import { dashboards } from '../db/schema.ts';
import { mutate, type Tx } from '../events.ts';
import { HttpError, parseInput, type AppEnv } from '../http.ts';
import { requireRole } from '../lib/access.ts';
import { dashboardSchema, dashboardWire, widgetConfigSchema, type Layout, type Widget } from '../lib/dashboards.ts';
import { idSchema } from '../lib/ids.ts';

// The space's dashboard. Everyone in the space sees it; editors change it. Each save is one change
// in the log ({ entity: 'dashboard', id: spaceId }), so other members' tabs pick it up live.

function save(tx: Tx, spaceId: string, userId: string, widgets: Widget[], layout: Layout) {
  const updatedAt = nowIso();
  tx.insert(dashboards)
    .values({ spaceId, widgets, layout, updatedAt, updatedBy: userId })
    .onConflictDoUpdate({ target: dashboards.spaceId, set: { widgets, layout, updatedAt, updatedBy: userId } })
    .run();
}

export const dashboardRoutes = new Hono<AppEnv>()
  .get('/spaces/:spaceId/dashboard', (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    requireRole(c.var.user.id, spaceId, 'viewer');
    return c.json(dashboardWire(spaceId));
  })
  // The whole dashboard: added, removed, moved or resized widgets.
  .put('/spaces/:spaceId/dashboard', async (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    const userId = c.var.user.id;
    requireRole(userId, spaceId, 'editor');
    const input = parseInput(dashboardSchema, await c.req.json());
    mutate(spaceId, userId, (tx, touch) => {
      save(tx, spaceId, userId, input.widgets, input.layout);
      touch({ entity: 'dashboard', id: spaceId });
    });
    return c.json(dashboardWire(spaceId));
  })
  // One widget's settings (a to-do ticked, a city chosen), so it doesn't overwrite someone else's
  // layout change made at the same moment.
  .patch('/spaces/:spaceId/dashboard/widgets/:widgetId', async (c) => {
    const spaceId = idSchema.parse(c.req.param('spaceId'));
    const widgetId = idSchema.parse(c.req.param('widgetId'));
    const userId = c.var.user.id;
    requireRole(userId, spaceId, 'editor');
    const { config } = parseInput(z.object({ config: widgetConfigSchema }), await c.req.json());
    mutate(spaceId, userId, (tx, touch) => {
      const row = tx.select().from(dashboards).where(eq(dashboards.spaceId, spaceId)).get();
      const widgets = (row?.widgets ?? []) as Widget[];
      if (!row || !widgets.some((widget) => widget.id === widgetId)) throw new HttpError(404, 'Widget not found');
      const next = widgets.map((widget) => (widget.id === widgetId ? { ...widget, config } : widget));
      save(tx, spaceId, userId, next, row.layout as Layout);
      touch({ entity: 'dashboard', id: spaceId });
    });
    return c.json(dashboardWire(spaceId));
  });
