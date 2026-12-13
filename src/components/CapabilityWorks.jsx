import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import MasonryGrid from './MasonryGrid';
import { useGalleryCache } from '../context/GalleryCacheContext';
import { client } from '../sanityClient';
import Demo from './ui/demo';
import FiltersMenu from './FiltersMenu';
import { WORKS_FILTERS, readSelection, writeSelection, urlHasFilters, buildFilter } from './worksFilters';
import './CapabilityWorks.css';

const CapabilityWorks = () => {
    const { capability } = useParams();
    const { getEntry, fetchMore } = useGalleryCache();
    const loaderRef = useRef(null);
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const [filterOptions, setFilterOptions] = useState({ category: null, options: null });

    const categoryMapping = {
        'photography': 'Photography',
        'videography': 'Videography',
        'cinematography': 'Cinematography',
    };
    const categoryName = categoryMapping[capability] || capability.replace('-', ' ');
    const filterable = capability !== 'cinematography'; // the full-screen reel has no room for a filter row

    // load the options for every filter in WORKS_FILTERS, e.g. { tag: [{ id, value, label }] }
    useEffect(() => {
        if (!filterable) return;
        let live = true;
        Promise.all(WORKS_FILTERS.map((f) =>
            client.fetch(f.optionsQuery, { category: categoryName })
                .catch((e) => { console.error(`Failed to fetch ${f.key} filter options:`, e); return []; })
        )).then((lists) => {
            if (live) setFilterOptions({ category: categoryName, options: Object.fromEntries(WORKS_FILTERS.map((f, i) => [f.key, lists[i]])) });
        });
        return () => { live = false; };
    }, [categoryName, filterable]);
    const options = filterOptions.category === categoryName ? filterOptions.options : null; // null until loaded

    // ?tag=engagement,couples. A filtered link waits for the options; unknown values are ignored.
    const selection = filterable ? readSelection(params, options) : {};
    const ready = !filterable || !urlHasFilters(params) || options !== null;
    const builtFilter = buildFilter(selection);
    const filter = useMemo(() => builtFilter, [builtFilter.key]); // eslint-disable-line react-hooks/exhaustive-deps
    // keep commas readable in shared links: ?tag=engagement,couples
    const setSelection = (next) => navigate({ search: writeSelection(params, next, options).toString().replace(/%2C/gi, ',') }, { replace: true });

    const categoryData = getEntry(categoryName, filter.key) || { items: [], hasMore: true };
    const { items: galleryItems, hasMore } = categoryData;
    const isInitialLoad = galleryItems.length === 0 && hasMore;

    // Initial fetch if empty
    useEffect(() => {
        if (ready && isInitialLoad) {
            fetchMore(categoryName, filter);
        }
    }, [categoryName, filter, ready, isInitialLoad, fetchMore]);

    // Intersection Observer for Infinite Scroll
    useEffect(() => {
        const observerTarget = loaderRef.current;
        if (!observerTarget) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0].isIntersecting && hasMore) {
                    fetchMore(categoryName, filter);
                }
            },
            { rootMargin: '400px', threshold: 0.1 } // Start loading 400px before reaching the bottom
        );

        observer.observe(observerTarget);

        return () => {
            if (observerTarget) observer.unobserve(observerTarget);
        };
    }, [hasMore, fetchMore, categoryName, filter]);

    return (
        <div className={`capability-works-page ${capability === 'cinematography' ? 'bg-black' : ''}`}>
            {capability === 'cinematography' ? (
                <div style={{ margin: '0', width: '100%' }}>
                    <Demo items={galleryItems} />
                </div>
            ) : (
                <div className="capability-works-content">
                    {/* Sticky Back to Studio button — always visible */}
                    <Link to="/#services" className="back-to-studio-fixed">
                        &larr; Back to Studio
                    </Link>

                    <h1 className="capability-title">
                        {capability.replace('-', ' ')} Works
                    </h1>

                    {filterable && (
                        <FiltersMenu options={options} selection={selection} onChange={setSelection} />
                    )}

                    {isInitialLoad ? (
                        <div style={{ color: '#888', fontStyle: 'italic', height: '50vh', display: 'flex', alignItems: 'center' }}>Loading portfolio...</div>
                    ) : (
                        <>
                            {galleryItems.length === 0 && filter.key && (
                                <p className="works-filters__empty">No work matches these filters yet.</p>
                            )}
                            {galleryItems.length > 0 && (
                                <MasonryGrid key={filter.key || 'all'} items={galleryItems} />
                            )}
                            
                            {/* Infinite Scroll Trigger */}
                            {hasMore && galleryItems.length > 0 && (
                                <div 
                                    ref={loaderRef} 
                                    style={{ height: '50px', display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '2rem', color: '#888' }}
                                >
                                    Loading more...
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default CapabilityWorks;
