import type { Mark } from './library';

// Personas keep only a thumbnail, never an original picture. Modules follow the character's in activation order.
export type Persona = Mark & { name: string; description: string; picture: string | null; alias?: string; modules?: string[]; folder?: string };

// One order wherever personas are listed, so each keeps its place.
export const personaOrder = (a: Pick<Persona, 'name' | 'alias'>, b: Pick<Persona, 'name' | 'alias'>) => a.name.localeCompare(b.name, 'ko') || (a.alias ?? '').localeCompare(b.alias ?? '', 'ko');
