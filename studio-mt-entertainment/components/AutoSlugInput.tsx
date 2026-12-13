import { useEffect } from 'react'
import { set, useFormValue, type SlugInputProps } from 'sanity'
import { tagSlug } from '../lib/tagSlug'

// Fills the slug from the name while it is still empty, so a new tag works on the website
// without anyone clicking Generate. Once set, it stays put: renaming a tag keeps old links working.
export function AutoSlugInput(props: SlugInputProps) {
  const title = useFormValue(['title']) as string | undefined
  const current = props.value?.current
  const { onChange, readOnly } = props

  useEffect(() => {
    if (readOnly || current || !title?.trim()) return
    const slug = tagSlug(title)
    if (slug) onChange(set({ _type: 'slug', current: slug }))
  }, [title, current, readOnly, onChange])

  return props.renderDefault(props)
}
