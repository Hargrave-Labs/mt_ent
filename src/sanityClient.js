import { createClient } from '@sanity/client';
import { SANITY } from './lib/heroShots';

export const client = createClient({
    ...SANITY, // Match with sanity.config.ts
    useCdn: !import.meta.env.DEV,
});
