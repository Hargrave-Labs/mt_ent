// Filters for the works pages (Photography, Videography). Each entry becomes a section in the
// Filters menu and a URL param. To add one later (e.g. year), add an entry here:
//   key          URL param and id, e.g. ?tag=engagement,couples
//   label        section heading in the menu
//   optionsQuery GROQ returning [{ id, value, label }] for $category; value goes in the URL,
//                id is passed to `match`. Return only options that have work behind them.
//   match(param) GROQ condition on a galleryItem that is true when it matches ANY of the ids in
//                $<param>. Picking several options in one section widens the results; picking in
//                two sections narrows them (Tags A or B, and Year X).
export const WORKS_FILTERS = [
    {
        key: 'tag',
        label: 'Tags',
        optionsQuery: `*[_type == "tag" && count(*[_type == "galleryItem" && category == $category && references(^._id)]) > 0] | order(title asc) {
            "id": _id, "value": coalesce(slug.current, _id), "label": title
        }`,
        match: (param) => `count(tags[_ref in $${param}]) > 0`,
    },
];

// URL params -> chosen option ids per filter, e.g. { tag: ['tag-engagement'] }. Unknown values are dropped.
export const readSelection = (searchParams, options) => {
    const selection = {};
    for (const f of WORKS_FILTERS) {
        const values = (searchParams.get(f.key) || '').split(',').filter(Boolean);
        const ids = values.map((v) => options?.[f.key]?.find((o) => o.value === v)?.id).filter(Boolean);
        if (ids.length) selection[f.key] = ids;
    }
    return selection;
};

// chosen ids -> URL params (keeps any params that aren't filters)
export const writeSelection = (searchParams, selection, options) => {
    const next = new URLSearchParams(searchParams);
    for (const f of WORKS_FILTERS) {
        const values = (selection[f.key] || []).map((id) => options?.[f.key]?.find((o) => o.id === id)?.value).filter(Boolean);
        if (values.length) next.set(f.key, values.join(','));
        else next.delete(f.key);
    }
    return next;
};

// true if the URL asks for any filter, so the page waits for the options before loading items
export const urlHasFilters = (searchParams) => WORKS_FILTERS.some((f) => searchParams.get(f.key));

// chosen ids -> the GROQ clause, its params and a stable cache key
export const buildFilter = (selection) => {
    const clauses = [];
    const params = {};
    const keyParts = [];
    for (const f of WORKS_FILTERS) {
        const ids = [...(selection[f.key] || [])].sort();
        if (!ids.length) continue;
        const param = `filter_${f.key}`;
        clauses.push(f.match(param));
        params[param] = ids;
        keyParts.push(`${f.key}=${ids.join(',')}`);
    }
    return { clause: clauses.map((c) => ` && ${c}`).join(''), params, key: keyParts.join('&') };
};
