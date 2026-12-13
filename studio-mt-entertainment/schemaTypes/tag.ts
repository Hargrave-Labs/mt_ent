import { defineField, defineType } from 'sanity'
import { TagIcon } from '@sanity/icons'

// "Pre-wedding Shoot" -> "pre-wedding-shoot"; shared by Bulk Upload and the seed script
export const tagSlug = (title: string) => title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// A tag is its own document so Milan can add new ones (here, from a gallery item, or in Bulk Upload)
// and rename one everywhere at once. The starter set comes from scripts/seed-tags.ts.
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
            validation: (Rule) => Rule.required(),
        }),
        defineField({
            name: 'slug',
            title: 'Slug',
            type: 'slug',
            description: 'Used in the website filter link. Click Generate to make it from the name.',
            options: { source: 'title', maxLength: 64 },
        }),
    ],
    orderings: [{ title: 'Name', name: 'titleAsc', by: [{ field: 'title', direction: 'asc' }] }],
})
