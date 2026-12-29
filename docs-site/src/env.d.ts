// Types for the Starlight virtual modules the site imports. Starlight builds
// them at run time and ships no declarations for them (0.43.4): each one here
// says what its integrations/vite-virtual-modules.js generates.

declare module 'virtual:starlight/user-config' {
  const config: import('@astrojs/starlight/types').StarlightConfig;
  export default config;
}

declare module 'virtual:starlight/user-images' {
  // Empty when the config sets no `logo`.
  export const logos: {
    dark?: import('astro').ImageMetadata;
    light?: import('astro').ImageMetadata;
  };
}

declare module 'virtual:starlight/components/MobileMenuFooter' {
  // The site does not override this one, so it is Starlight's own.
  export { default } from '@astrojs/starlight/components/MobileMenuFooter.astro';
}
