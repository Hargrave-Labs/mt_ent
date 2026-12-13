import React, { useEffect, useId, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { WORKS_FILTERS } from './worksFilters';

// One "Filters" button that opens a panel with a section per filter (just Tags for now).
// Options are multi-select. What's chosen shows as small removable pills next to the button,
// so the page header stays short however many tags there are.
const FiltersMenu = ({ options, selection, onChange }) => {
    const [open, setOpen] = useState(false);
    const panelId = useId();

    const groups = WORKS_FILTERS.filter((f) => options?.[f.key]?.length);
    const chosen = groups.flatMap((f) =>
        (selection[f.key] || []).map((id) => ({ filter: f, option: options[f.key].find((o) => o.id === id) })).filter((c) => c.option)
    );

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    if (!groups.length) return null;

    const toggle = (key, id) => {
        const ids = selection[key] || [];
        onChange({ ...selection, [key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
    };
    const clearAll = () => onChange({});

    return (
        <div className="works-filters">
            <div className="works-filters__bar">
                <button
                    type="button"
                    className="works-filters__toggle"
                    aria-expanded={open}
                    aria-controls={panelId}
                    data-active={chosen.length > 0}
                    onClick={() => setOpen((o) => !o)}
                >
                    <SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
                    Filters
                    {chosen.length > 0 && <span className="works-filters__count">{chosen.length}</span>}
                </button>

                {chosen.map(({ filter, option }) => (
                    <button
                        key={`${filter.key}:${option.id}`}
                        type="button"
                        className="works-filters__chosen"
                        aria-label={`Remove ${option.label} filter`}
                        onClick={() => toggle(filter.key, option.id)}
                    >
                        {option.label}
                        <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                ))}

                {chosen.length > 1 && (
                    <button type="button" className="works-filters__clear" onClick={clearAll}>Clear all</button>
                )}
            </div>

            <div id={panelId} className="works-filters__panel" hidden={!open}>
                {groups.map((f) => (
                    <fieldset key={f.key} className="works-filters__group">
                        <legend>{f.label}</legend>
                        <div className="works-filters__options">
                            {options[f.key].map((o) => {
                                const on = (selection[f.key] || []).includes(o.id);
                                return (
                                    <button key={o.id} type="button" aria-pressed={on} onClick={() => toggle(f.key, o.id)}>
                                        {o.label}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
                ))}
                <div className="works-filters__actions">
                    <button type="button" className="works-filters__clear" onClick={clearAll} disabled={!chosen.length}>Clear</button>
                    <button type="button" className="works-filters__done" onClick={() => setOpen(false)}>Done</button>
                </div>
            </div>
        </div>
    );
};

export default FiltersMenu;
