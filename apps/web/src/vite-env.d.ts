/// <reference types="vite/client" />
interface Window {
  dreamaticCloudDesktop?: {
    protocol: number;
    platform: string;
    copyPublicationLink(value: string): Promise<void>;
    onCommand(callback: (action: string) => void): () => void;
    clearSession(): Promise<void>;
    retry(): Promise<void>;
    updates(): Promise<void>;
    onResume(callback: () => void): () => void;
  };
}
