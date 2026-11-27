import { confirmAction } from '@/components/ConfirmHost';
import { Check, ChevronsUpDown, ExternalLink, KeyRound, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  loadAi,
  PROVIDERS,
  setAiSettings,
  useAi,
  type AiProvider,
  type AiSettings,
  type KeyedProvider,
} from '@/store/ai';

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-3 rounded-xl border p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>}
      </div>
      {children}
    </section>
  );
}

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong');

async function save(patch: Record<string, unknown>) {
  try {
    setAiSettings(await api.put<AiSettings>('/ai/settings', patch));
    return true;
  } catch (error) {
    toast.error(errorText(error));
    return false;
  }
}

type Model = { id: string; name: string };

// Search the provider's models, or type any model name.
function ModelPicker({ settings }: { settings: AiSettings }) {
  const provider = settings.provider!;
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<Model[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    setModels(null);
    setError('');
  }, [provider, settings.keys, settings.ollamaUrl]);

  useEffect(() => {
    if (!open || models) return;
    let cancelled = false;
    api
      .post<{ models: Model[] }>('/ai/models', { provider })
      .then((result) => !cancelled && setModels(result.models))
      .catch((failure) => {
        if (cancelled) return;
        setModels([]);
        setError(errorText(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [open, models, provider]);

  const choose = async (model: string) => {
    setOpen(false);
    setQuery('');
    if (model !== settings.model) await save({ model });
  };
  const typed = query.trim();

  return (
    <div className="grid gap-1.5">
      <Label>Model</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full justify-between font-normal" role="combobox" aria-expanded={open}>
            <span className={cn('truncate', !settings.model && 'text-muted-foreground')}>
              {settings.model ?? 'Choose a model'}
            </span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command>
            <CommandInput placeholder="Search models, or type a name" value={query} onValueChange={setQuery} />
            <CommandList>
              {models === null ? (
                <p className="text-muted-foreground flex items-center gap-2 p-3 text-sm">
                  <Loader2 className="size-4 animate-spin" /> Loading models…
                </p>
              ) : (
                <>
                  <CommandEmpty>{error || 'No models match.'}</CommandEmpty>
                  {typed && !models.some((model) => model.id === typed) && (
                    <CommandGroup>
                      <CommandItem value={`use ${typed}`} onSelect={() => void choose(typed)}>
                        Use “{typed}”
                      </CommandItem>
                    </CommandGroup>
                  )}
                  <CommandGroup>
                    {models.map((model) => (
                      <CommandItem
                        key={model.id}
                        value={`${model.name} ${model.id}`}
                        onSelect={() => void choose(model.id)}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {model.name}
                          {model.name !== model.id && (
                            <span className="text-muted-foreground ml-1.5 text-xs">{model.id}</span>
                          )}
                        </span>
                        {model.id === settings.model && <Check />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {error && <p className="text-destructive text-xs">{error}</p>}
    </div>
  );
}

function KeyField({ provider, settings }: { provider: KeyedProvider; settings: AiSettings }) {
  const info = PROVIDERS[provider];
  const hint = settings.keys[provider];
  const [value, setValue] = useState('');
  const [replacing, setReplacing] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    if (await save({ keys: { [provider]: value.trim() } })) {
      setValue('');
      setReplacing(false);
      toast.success(`${info.name} key saved`);
    }
  };

  return (
    <div className="grid gap-1.5">
      <Label htmlFor="ai-key">{info.name} API key</Label>
      {hint && !replacing ? (
        <div className="flex items-center gap-2">
          <span className="bg-muted flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-3 font-mono text-sm">
            <KeyRound className="text-muted-foreground size-4 shrink-0" />
            <span className="truncate">{hint}</span>
          </span>
          <Button variant="outline" onClick={() => setReplacing(true)}>
            Replace
          </Button>
          <Button
            variant="ghost"
            className="text-destructive"
            onClick={async () => {
              const ok = await confirmAction({
                title: `Remove your ${info.name} key?`,
                description: 'AI features using it stop working until you add a key again.',
                confirmLabel: 'Remove key',
              });
              if (ok) void save({ keys: { [provider]: null } });
            }}
          >
            Remove
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex gap-2">
          <Input
            id="ai-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={info.keyPlaceholder}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoFocus={replacing}
          />
          <Button type="submit" variant="outline" disabled={!value.trim()}>
            Save key
          </Button>
          {replacing && (
            <Button type="button" variant="ghost" onClick={() => setReplacing(false)}>
              Cancel
            </Button>
          )}
        </form>
      )}
      {info.keyUrl && (
        <a
          href={info.keyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs underline"
        >
          Get a {info.name} key <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  );
}

function OllamaField({ settings }: { settings: AiSettings }) {
  const [value, setValue] = useState(settings.ollamaUrl);
  useEffect(() => setValue(settings.ollamaUrl), [settings.ollamaUrl]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await save({ ollamaUrl: value.trim() })) toast.success('Ollama address saved');
  };
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="ai-ollama">Ollama address</Label>
      <form onSubmit={submit} className="flex gap-2">
        <Input
          id="ai-ollama"
          value={value}
          spellCheck={false}
          onChange={(event) => setValue(event.target.value)}
          placeholder="http://localhost:11434"
        />
        <Button type="submit" variant="outline" disabled={!value.trim() || value.trim() === settings.ollamaUrl}>
          Save
        </Button>
      </form>
      <p className="text-muted-foreground text-xs">
        {settings.localAllowed
          ? 'The address as seen from the computer running Linkr. Install a model first, e.g. “ollama pull llama3.2”. Ollama models can’t search the web, so suggested resources come from what the model knows.'
          : 'On this Linkr server, only its owner can use a model on the server’s own network. Use an Ollama address on the internet, or another provider.'}
      </p>
    </div>
  );
}

export function AiSettingsTab() {
  const settings = useAi((state) => state.settings);
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    void loadAi();
  }, []);
  if (!settings) return <p className="text-muted-foreground p-4 text-sm">Loading…</p>;
  const provider = settings.provider;

  const chooseProvider = (next: AiProvider) => {
    if (next === provider) return;
    void save({ provider: next, model: PROVIDERS[next].defaultModel ?? null });
  };
  const test = async () => {
    setTesting(true);
    try {
      const result = await api.post<{ provider: string; model: string }>('/ai/test');
      toast.success(`${result.provider} is ready (${result.model})`);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="grid gap-4">
      <Section
        title="AI features"
        description="Write and summarise notes, ask questions about anything you’ve saved, and find good resources on a topic."
      >
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Use AI in Linkr</span>
          <Switch checked={settings.enabled} onCheckedChange={(enabled) => void save({ enabled })} />
        </label>
        {settings.enabled && !settings.ready && (
          <p className="text-muted-foreground text-xs">Choose a provider and model below to start.</p>
        )}
      </Section>

      <Section
        title="Provider"
        description="Linkr uses your own account with the provider. You pay them directly, if at all."
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="AI provider">
          {(Object.keys(PROVIDERS) as AiProvider[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={provider === id}
              onClick={() => chooseProvider(id)}
              className={cn(
                'hover:bg-muted/60 rounded-lg border p-3 text-left transition-colors duration-(--duration-fast)',
                provider === id && 'border-primary ring-primary/30 bg-primary/5 ring-2'
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {PROVIDERS[id].name}
                {provider === id && <Check className="text-primary size-4" />}
              </span>
              <span className="text-muted-foreground mt-0.5 block text-xs">{PROVIDERS[id].blurb}</span>
            </button>
          ))}
        </div>
        {provider && provider !== 'ollama' && <KeyField key={provider} provider={provider} settings={settings} />}
        {provider === 'ollama' && <OllamaField settings={settings} />}
        {provider && <ModelPicker settings={settings} />}
        {provider && (
          <Button variant="outline" className="justify-self-start" disabled={!settings.ready || testing} onClick={test}>
            {testing ? <Loader2 className="animate-spin" /> : <Sparkles />} Check it works
          </Button>
        )}
      </Section>

      <p className="text-muted-foreground flex gap-2 px-1 text-xs">
        <ShieldCheck className="size-4 shrink-0" />
        <span>
          Keys are stored encrypted on your Linkr server and never shown again. Nothing goes to the provider until you
          use an AI action, and then only what that action needs: the page or note you’re working on and your request.
        </span>
      </p>
    </div>
  );
}
