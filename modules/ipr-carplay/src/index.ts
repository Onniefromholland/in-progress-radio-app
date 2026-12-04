import { requireOptionalNativeModule } from 'expo';

export type CarPlayCommand = { type: 'live'; auto?: boolean } | { type: 'podcast'; url: string; title?: string };
export type CarPlayPodcast = { title: string; url: string; detail?: string; image?: string };

type CarPlayModule = {
  ready(): void;
  isConnected(): boolean;
  setPodcasts(items: CarPlayPodcast[]): void;
  setLiveInfo(title: string, subtitle: string): void;
  addListener(event: 'onCommand', listener: (command: CarPlayCommand) => void): { remove(): void };
};

// Only present in iOS builds that include the CarPlay module.
export const CarPlay = requireOptionalNativeModule<CarPlayModule>('IprCarPlay');
