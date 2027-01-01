declare module 'helmet' {
  import type { RequestHandler } from 'express';
  export interface HelmetOptions {
    contentSecurityPolicy?: boolean | Record<string, unknown>;
    crossOriginResourcePolicy?: boolean | { policy: 'same-origin' | 'same-site' | 'cross-origin' };
    [key: string]: unknown;
  }
  export default function helmet(options?: HelmetOptions): RequestHandler;
}

declare module '@tailwindcss/vite' {
  import type { PluginOption } from 'vite';
  export default function tailwindcss(opts?: Record<string, unknown>): PluginOption;
}
