import { useEffect, useRef } from 'react'
import { getPublishedId, set, useEditState, useFormValue, type SlugInputProps } from 'sanity'
import { tagSlug } from '../lib/tagSlug'

// Keeps the link name in step with the name while a tag is new, so it works on the website without
// anyone clicking Generate. It stops following once the tag is published (renaming a live tag keeps
// old links working) or once someone types their own link name.
export function AutoSlugInput(props: SlugInputProps) {
  const id = useFormValue(['_id']) as string
  const title = (useFormValue(['title']) as string | undefined) ?? ''
  const { published, ready } = useEditState(getPublishedId(id), 'tag')
  const current = props.value?.current
  const { onChange, readOnly } = props

  const prevTitle = useRef(title)
  // link names this input wrote; anything else in the field was typed by hand
  const written = useRef(new Set<string>())

  useEffect(() => {
    const before = prevTitle.current
    prevTitle.current = title
    if (readOnly || !ready || published) return
    const following = !current || current === tagSlug(before) || written.current.has(current)
    const next = tagSlug(title)
    if (!following || !next || next === current) return
    written.current.add(next)
    onChange(set({ _type: 'slug', current: next }))
  }, [title, current, readOnly, ready, published, onChange])

  return props.renderDefault(props)
}
