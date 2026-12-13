// "Pre-wedding Shoot" -> "pre-wedding-shoot"; shared by the Tag schema, Bulk Upload and the seed script
export const tagSlug = (title: string) =>
  title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
