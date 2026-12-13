import { defineField, defineType } from 'sanity'
import { TagIcon } from '@sanity/icons'
import { AutoSlugInput } from '../components/AutoSlugInput'
import { tagSlug } from '../lib/tagSlug'

export { tagSlug }

// A tag is its own document so Milan can add new ones (from the Tags list, from a gallery item,
// or in Bulk Upload) and rename one everywhere at once. The starter set comes from scripts/seed-tags.ts.
// Remember to Publish a new tag: the website only shows published tags.
export default defineType({
    name: 'tag',
    title: 'Tag',
    type: 'document',
    icon: TagIcon,
    fields: [
        defineField({
            name: 'title',
            title: 'Name',
            type: 'string',
            description: 'Shown on the website filter button, e.g. "Engagement".',
            validation: (Rule) => Rule.required().max(40),
        }),
        defineField({
            name: 'slug',
            title: 'Link name',
            type: 'slug',
            description: 'Fills itself in from the name until the tag is published, and is used in the filter link (…/photography?tag=engagement). Changing it later breaks links people have already shared.',
            // Generate gives the same link name as the auto-fill, Bulk Upload and the seed script
            options: { source: 'title', maxLength: 64, slugify: (input: string) => tagSlug(input).slice(0, 64) },
            components: { input: AutoSlugInput },
            validation: (Rule) => Rule.required(),
        }),
    ],
    preview: {
        select: { title: 'title', slug: 'slug.current' },
        prepare: ({ title, slug }) => ({
            title: title || 'Untitled tag',
            subtitle: slug ? `?tag=${slug}` : 'No link name yet',
        }),
    },
    orderings: [{ title: 'Name', name: 'titleAsc', by: [{ field: 'title', direction: 'asc' }] }],
})
