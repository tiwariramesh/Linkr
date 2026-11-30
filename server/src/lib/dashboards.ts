import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.ts';
import { dashboards } from '../db/schema.ts';

// A space's dashboard: a grid of widget boxes shared by everyone in the space. The server doesn't
// know the widget types (they live in the web app's registry); it checks the shape and the sizes.

export const MAX_WIDGETS = 50;
// A widget's settings as JSON text (a to-do list keeps its tasks here).
export const MAX_CONFIG_CHARS = 20_000;
// Grid columns per screen width: wide screens, tablets, phones (one column: boxes stack).
export const COLUMNS = { lg: 12, md: 6, xs: 1 } as const;
const MAX_ROWS = 48;

const widgetSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Invalid widget ID'),
  type: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'Invalid widget type'),
  config: z
    .record(z.string(), z.unknown())
    .default({})
    .refine((config) => JSON.stringify(config).length <= MAX_CONFIG_CHARS, 'This widget’s settings are too large'),
});

const boxSchema = (columns: number) =>
  z
    .object({
      i: z.string().max(40),
      x: z.number().int().min(0).max(columns - 1),
      y: z.number().int().min(0).max(10_000),
      w: z.number().int().min(1).max(columns),
      h: z.number().int().min(1).max(MAX_ROWS),
    })
    .refine((box) => box.x + box.w <= columns, 'A widget is wider than the grid');

const layoutSchema = z.object({
  lg: z.array(boxSchema(COLUMNS.lg)).max(MAX_WIDGETS).optional(),
  md: z.array(boxSchema(COLUMNS.md)).max(MAX_WIDGETS).optional(),
  xs: z.array(boxSchema(COLUMNS.xs)).max(MAX_WIDGETS).optional(),
});

export type Widget = z.infer<typeof widgetSchema>;
export type Layout = z.infer<typeof layoutSchema>;

export const dashboardSchema = z
  .object({
    widgets: z.array(widgetSchema).max(MAX_WIDGETS, `A dashboard holds at most ${MAX_WIDGETS} widgets`),
    layout: layoutSchema.default({}),
  })
  .superRefine((value, ctx) => {
    const ids = new Set(value.widgets.map((widget) => widget.id));
    if (ids.size !== value.widgets.length) ctx.addIssue({ code: 'custom', message: 'Widget IDs repeat' });
    for (const boxes of Object.values(value.layout)) {
      const seen = new Set<string>();
      for (const box of boxes ?? []) {
        if (!ids.has(box.i) || seen.has(box.i)) {
          ctx.addIssue({ code: 'custom', message: 'The layout doesn’t match the widgets' });
          return;
        }
        seen.add(box.i);
      }
    }
  });

export const widgetConfigSchema = widgetSchema.shape.config;

// Never set up: no widgets yet (the web app offers a starting set).
export function dashboardWire(spaceId: string) {
  const row = db.select().from(dashboards).where(eq(dashboards.spaceId, spaceId)).get();
  return {
    spaceId,
    widgets: (row?.widgets ?? []) as Widget[],
    layout: (row?.layout ?? {}) as Layout,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}
