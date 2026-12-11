import { Fragment } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

// The settings layout shared by Settings and Space settings: sections listed on the left, the chosen
// one on the right. Phones get the list first and drill into a section, with a back button.

export type SectionDef<Id extends string> = {
  id: Id;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  tone?: 'destructive';
  // A small heading shown above the first section of each group in the list.
  group?: string;
};

export function SettingsDialogShell<Id extends string>({
  open,
  onOpenChange,
  title,
  sections,
  active,
  drilled,
  onSelect,
  onBack,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  sections: SectionDef<Id>[];
  active: Id;
  // Phones: a section is open (otherwise the list shows).
  drilled: boolean;
  onSelect: (id: Id) => void;
  onBack: () => void;
  children: ReactNode;
}) {
  const current = sections.find((section) => section.id === active) ?? sections[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(680px,88svh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl max-sm:h-svh max-sm:max-w-none max-sm:rounded-none max-sm:ring-0"
      >
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label={`${title} sections`}
            className={cn(
              'flex w-52 shrink-0 flex-col gap-0.5 border-r p-2 max-sm:w-full max-sm:border-r-0',
              drilled && 'max-sm:hidden'
            )}
          >
            <div className="flex items-center justify-between px-2 pt-1 pb-3 sm:pb-2">
              <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
              <DialogClose asChild>
                <Button variant="ghost" size="icon" className="size-10 sm:hidden" aria-label="Close">
                  <X />
                </Button>
              </DialogClose>
            </div>
            <DialogDescription className="sr-only">{sections.map((s) => s.label).join(', ')}</DialogDescription>
            {sections.map((section, index) => {
              const Icon = section.icon;
              const selected = section.id === current.id;
              const heading = section.group && section.group !== sections[index - 1]?.group ? section.group : null;
              return (
                <Fragment key={section.id}>
                  {heading && (
                    <p className="text-muted-foreground mt-3 mb-1 px-2 text-xs font-medium first:mt-0">{heading}</p>
                  )}
                  <button
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => onSelect(section.id)}
                    className={cn(
                      'flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-(--duration-fast) max-sm:h-11',
                      'hover:bg-muted',
                      selected && 'sm:bg-muted sm:font-medium',
                      section.tone === 'destructive' && 'text-destructive'
                    )}
                  >
                    <Icon
                      className={cn('size-4 shrink-0', section.tone !== 'destructive' && 'text-muted-foreground')}
                    />
                    <span className="flex-1">{section.label}</span>
                    <ChevronRight className="text-muted-foreground size-4 sm:hidden" />
                  </button>
                </Fragment>
              );
            })}
          </nav>
          <div className={cn('flex min-w-0 flex-1 flex-col', !drilled && 'max-sm:hidden')}>
            <header className="flex shrink-0 items-start gap-1 px-6 pt-5 pb-4 max-sm:px-2 max-sm:pt-2">
              <Button variant="ghost" size="icon" className="size-10 sm:hidden" aria-label="Back" onClick={onBack}>
                <ChevronLeft />
              </Button>
              <div className="min-w-0 flex-1 max-sm:pt-1.5">
                <h2 className="text-base font-semibold">{current.label}</h2>
                <p className="text-muted-foreground mt-0.5 text-sm">{current.description}</p>
              </div>
              <DialogClose asChild>
                <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-3 max-sm:hidden" aria-label="Close">
                  <X />
                </Button>
              </DialogClose>
            </header>
            {/* A new section fades in. */}
            <div
              key={current.id}
              className="animate-in fade-in-0 min-h-0 flex-1 overflow-y-auto px-6 pb-6 duration-(--duration-base) ease-(--ease-out-soft) max-sm:px-4"
            >
              {children}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// A group of settings as a card (the mockup's Spaces screen): a header with the title, a line on
// what it's for and an optional action on the right, then rows divided by hairlines (or free
// content, given a className), and an optional footer.
export function SettingsGroup({
  title,
  description,
  action,
  footer,
  tone,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  tone?: 'destructive';
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className="bg-card mt-4 overflow-hidden rounded-xl border shadow-xs first:mt-0">
      {(title || description || action) && (
        <header className="flex items-start gap-3 px-5 pt-4">
          <div className="min-w-0 flex-1">
            {title && (
              <h2
                className={cn(
                  'text-[14.5px] font-semibold tracking-tight',
                  tone === 'destructive' && 'text-destructive'
                )}
              >
                {title}
              </h2>
            )}
            {description && <p className="text-muted-foreground mt-0.5 text-[13px]">{description}</p>}
          </div>
          {action}
        </header>
      )}
      {children && (
        <div
          className={cn(
            'px-5',
            className ?? 'divide-y [&>*:last-child]:border-b-0',
            !title && !description && !action && !className && 'pt-0'
          )}
        >
          {children}
        </div>
      )}
      {footer && (
        <footer className="text-muted-foreground flex items-center gap-2 border-t px-5 py-2.5 text-[12.5px]">
          {footer}
        </footer>
      )}
    </section>
  );
}

// One setting: what it is on the left, its control on the right. `stacked` puts a wide control
// (a form, a list) underneath instead.
export function SettingsRow({
  label,
  help,
  htmlFor,
  stacked = false,
  children,
}: {
  label: ReactNode;
  help?: ReactNode;
  htmlFor?: string;
  stacked?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'grid gap-x-6 gap-y-3 py-3.5',
        stacked ? 'grid-cols-1' : 'items-center md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]'
      )}
    >
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </label>
        ) : (
          <div className="text-sm font-medium">{label}</div>
        )}
        {help && <div className="text-muted-foreground mt-0.5 text-[13px] leading-snug">{help}</div>}
      </div>
      {children && <div className="flex min-w-0 items-center">{children}</div>}
    </div>
  );
}
