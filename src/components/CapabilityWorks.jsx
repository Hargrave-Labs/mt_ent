import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import MasonryGrid from './MasonryGrid';
import { useGalleryCache } from '../context/GalleryCacheContext';
import { client } from '../sanityClient';
import Demo from './ui/demo';
import './CapabilityWorks.css';

// only tags that something in this category uses, so every filter has work behind it
const TAGS_QUERY = `*[_type == "tag" && count(*[_type == "galleryItem" && category == $category && references(^._id)]) > 0] | order(title asc) {
    _id, title, "slug": coalesce(slug.current, _id)
}`;

const CapabilityWorks = () => {
    const { capability } = useParams();
    const { getEntry, fetchMore } = useGalleryCache();
    const loaderRef = useRef(null);
    const [params, setParams] = useSearchParams();
    const [tagList, setTagList] = useState({ category: null, list: null });

    const categoryMapping = {
        'photography': 'Photography',
        'videography': 'Videography',
        'cinematography': 'Cinematography',
    };
    const categoryName = categoryMapping[capability] || capability.replace('-', ' ');
    const filterable = capability !== 'cinematography'; // the full-screen reel has no room for a filter row

    useEffect(() => {
        if (!filterable) return;
        let live = true;
        const done = (list) => live && setTagList({ category: categoryName, list });
        client.fetch(TAGS_QUERY, { category: categoryName })
            .then(done)
            .catch((e) => { console.error('Failed to fetch tags:', e); done([]); });
        return () => { live = false; };
    }, [categoryName, filterable]);
    const tags = tagList.category === categoryName ? tagList.list : null; // null until loaded

    // ?tag=engagement. A link with a tag waits for the tag list; an unknown tag shows everything.
    const tagParam = filterable ? params.get('tag') : null;
    const activeTag = tags?.find((t) => t.slug === tagParam) ?? null;
    const ready = !tagParam || tags !== null;
    const tagId = activeTag?._id ?? '';
    const pickTag = (t) => setParams(t ? { tag: t.slug } : {}, { replace: true });

    const categoryData = getEntry(categoryName, tagId) || { items: [], hasMore: true };
    const { items: galleryItems, hasMore } = categoryData;
    const isInitialLoad = galleryItems.length === 0 && hasMore;

    // Initial fetch if empty
    useEffect(() => {
        if (ready && isInitialLoad) {
            fetchMore(categoryName, tagId);
        }
    }, [categoryName, tagId, ready, isInitialLoad, fetchMore]);

    // Intersection Observer for Infinite Scroll
    useEffect(() => {
        const observerTarget = loaderRef.current;
        if (!observerTarget) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0].isIntersecting && hasMore) {
                    fetchMore(categoryName, tagId);
                }
            },
            { rootMargin: '400px', threshold: 0.1 } // Start loading 400px before reaching the bottom
        );

        observer.observe(observerTarget);

        return () => {
            if (observerTarget) observer.unobserve(observerTarget);
        };
    }, [hasMore, fetchMore, categoryName, tagId]);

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

                    {tags?.length > 0 && (
                        <div className="tag-filter" role="group" aria-label="Filter by tag">
                            <button type="button" aria-pressed={!activeTag} onClick={() => pickTag(null)}>All</button>
                            {tags.map((t) => (
                                <button key={t._id} type="button" aria-pressed={activeTag?._id === t._id} onClick={() => pickTag(t)}>
                                    {t.title}
                                </button>
                            ))}
                        </div>
                    )}

                    {isInitialLoad ? (
                        <div style={{ color: '#888', fontStyle: 'italic', height: '50vh', display: 'flex', alignItems: 'center' }}>Loading portfolio...</div>
                    ) : (
                        <>
                            {galleryItems.length > 0 && (
                                <MasonryGrid key={tagId || 'all'} items={galleryItems} />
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
