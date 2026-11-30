// Parts of the app each person can turn off (Settings). Placeholder until the settings work lands:
// everything is on.
export type Feature = 'dashboard' | 'graph' | 'daily';

export function useFeature(name: Feature): boolean {
  void name;
  return true;
}
