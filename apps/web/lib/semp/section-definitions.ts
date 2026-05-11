import sectionDefinitions from './section-definitions.json';
import { guidedSempInputProfiles } from './input-profiles';

export type SempSectionDefinition = {
  key: string;
  title: string;
  kind: 'front_matter' | 'section' | 'appendix';
  ordinal: number;
  generationPolicy: 'auto' | 'assisted' | 'input_required';
  inputProfiles: string[];
  description: string;
};

export const sempSectionDefinitions = sectionDefinitions as SempSectionDefinition[];

export const defaultSempInputProfiles = Array.from(
  new Map<string, { slug: string; label: string }>([
    ...sempSectionDefinitions
      .flatMap((definition) => definition.inputProfiles)
      .map((slug) => [slug, { slug, label: formatInputProfileLabel(slug) }] as const),
    ...guidedSempInputProfiles.map((profile) => [profile.slug, { slug: profile.slug, label: profile.label }] as const),
  ]).values(),
);

export function formatInputProfileLabel(slug: string) {
  return slug
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}
