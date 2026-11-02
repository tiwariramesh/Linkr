import { create } from 'zustand';
import { api } from '@/lib/api';

// The account's AI setup (Settings → AI). AI buttons appear across the app only when it's turned on
// and set up enough to use.

export type AiProvider = 'anthropic' | 'openai' | 'openrouter' | 'ollama';
export type KeyedProvider = Exclude<AiProvider, 'ollama'>;

export type AiSettings = {
  enabled: boolean;
  provider: AiProvider | null;
  model: string | null;
  // A hint of each saved key ("sk-ant…WXYZ"), or null.
  keys: Record<KeyedProvider, string | null>;
  ollamaUrl: string;
  // Whether this account may use a model on the server's own network.
  localAllowed: boolean;
  ready: boolean;
  webSearch: boolean;
};

export const PROVIDERS: Record<
  AiProvider,
  { name: string; maker: string; blurb: string; keyUrl?: string; keyPlaceholder?: string; defaultModel?: string }
> = {
  anthropic: {
    name: 'Claude',
    maker: 'Anthropic',
    blurb: 'Careful writing; searches the web for resources',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-…',
    defaultModel: 'claude-sonnet-5-5',
  },
  openai: {
    name: 'OpenAI',
    maker: 'OpenAI',
    blurb: 'GPT models; searches the web for resources',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-…',
  },
  openrouter: {
    name: 'OpenRouter',
    maker: 'OpenRouter',
    blurb: 'Hundreds of models with one key, some free',
    keyUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-…',
  },
  ollama: {
    name: 'Ollama',
    maker: 'Ollama',
    blurb: 'Models on your own computer: free and private',
  },
};

export const useAi = create<{ settings: AiSettings | null }>(() => ({ settings: null }));

export async function loadAi() {
  try {
    useAi.setState({ settings: await api.get<AiSettings>('/ai/settings') });
  } catch {
    useAi.setState({ settings: null });
  }
}

export const setAiSettings = (settings: AiSettings | null) => useAi.setState({ settings });

// Whether AI features show: turned on, with a provider, model and key.
export const useAiOn = () => useAi((state) => !!state.settings?.enabled && state.settings.ready);
