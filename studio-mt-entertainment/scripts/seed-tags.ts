import { getCliClient } from 'sanity/cli'
import { tagSlug } from '../schemaTypes/tag'

// Starter tags. Run once from this folder: npm run seed-tags
// Safe to re-run: fixed ids + createIfNotExists, so it never overwrites a tag Milan has renamed.
const TAGS = ['Engagement', 'Wedding', 'Birthday', 'Graduation', 'Couples', 'Portraits', 'Family', 'Corporate']

const client = getCliClient({ apiVersion: '2023-01-01' })
const tx = client.transaction()
for (const title of TAGS) {
  const slug = tagSlug(title)
  tx.createIfNotExists({ _id: `tag-${slug}`, _type: 'tag', title, slug: { _type: 'slug', current: slug } })
}
tx.commit().then(() => console.log(`Tags ready: ${TAGS.join(', ')}`))
