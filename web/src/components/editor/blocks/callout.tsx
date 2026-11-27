import { createReactBlockSpec } from '@blocknote/react';
import { Info, Lightbulb, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

// A callout: a coloured box with an icon (or an emoji), its own line of text and, below it, any
// blocks of its own. Enter in the first line starts the body inside the box; Enter on an empty last
// line of the body leaves it. Markdown: "> [!note]" (Obsidian and GitHub alerts).

export const CALLOUT_VARIANTS = ['note', 'tip', 'warning', 'danger'] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];

const LOOK: Record<CalloutVariant, { label: string; icon: LucideIcon }> = {
  note: { label: 'Note', icon: Info },
  tip: { label: 'Tip', icon: Lightbulb },
  warning: { label: 'Warning', icon: TriangleAlert },
  danger: { label: 'Danger', icon: OctagonAlert },
};

const EMOJI = ['💡', '📌', '✅', '❓', '🔥', '📚', '🧪', '⚠️'];

export const Callout = createReactBlockSpec(
  {
    type: 'callout',
    propSchema: {
      variant: { default: 'note', values: CALLOUT_VARIANTS },
      emoji: { default: '' },
    },
    content: 'inline',
  },
  {
    experimental_keyboard: { enter: 'into-children', childrenCanOutdent: false, emptyChildEnter: 'exit-at-end' },
    // The box holds the first line and the body together.
    renderFrame: ({ block, editor, slotRef }) => {
      const variant = block.props.variant as CalloutVariant;
      const Icon = LOOK[variant]?.icon ?? Info;
      const icon = block.props.emoji ? (
        <span className="text-[1.05em] leading-none">{block.props.emoji}</span>
      ) : (
        <Icon className="size-[1.1em]" />
      );
      const set = (props: { variant?: CalloutVariant; emoji?: string }) => editor.updateBlock(block, { props });
      return (
        <div className={cn('bn-callout my-1 flex gap-2 rounded-lg border px-3 py-1.5')} data-variant={variant}>
          <div contentEditable={false} className="bn-callout-icon flex h-[1.7em] shrink-0 items-center">
            {editor.isEditable ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="hover:bg-foreground/10 flex size-6 items-center justify-center rounded"
                  aria-label="Callout style"
                  title="Change the colour or icon"
                >
                  {icon}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-44">
                  {CALLOUT_VARIANTS.map((name) => {
                    const VariantIcon = LOOK[name].icon;
                    return (
                      <DropdownMenuItem key={name} onSelect={() => set({ variant: name })}>
                        <span className="bn-callout-swatch" data-variant={name}>
                          <VariantIcon />
                        </span>
                        {LOOK[name].label}
                      </DropdownMenuItem>
                    );
                  })}
                  <DropdownMenuSeparator />
                  <div className="grid grid-cols-4 gap-0.5 p-1">
                    {EMOJI.map((emoji) => (
                      <DropdownMenuItem key={emoji} className="justify-center" onSelect={() => set({ emoji })}>
                        {emoji}
                      </DropdownMenuItem>
                    ))}
                  </div>
                  {block.props.emoji && (
                    <DropdownMenuItem onSelect={() => set({ emoji: '' })}>Use the plain icon</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="flex size-6 items-center justify-center">{icon}</span>
            )}
          </div>
          <div ref={slotRef} className="min-w-0 flex-1" />
        </div>
      );
    },
    render: ({ contentRef }) => <div ref={contentRef} className="min-w-0 flex-1" />,
    toExternalHTML: ({ block, contentRef }) => (
      <blockquote data-callout={block.props.variant}>
        <p ref={contentRef} />
      </blockquote>
    ),
  }
);
