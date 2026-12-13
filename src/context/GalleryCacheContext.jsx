import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { client } from '../sanityClient';
import imageUrlBuilder from '@sanity/image-url';

// Initialize the Sanity image builder
export const urlFor = (source) => imageUrlBuilder(client).image(source);

const GalleryCacheContext = createContext();

export const useGalleryCache = () => useContext(GalleryCacheContext);

// filter comes from buildFilter() in components/worksFilters.js; no filter = the whole category
const NO_FILTER = { clause: '', params: {}, key: '' };
const galleryKey = (category, filterKey) => (filterKey ? `${category}|${filterKey}` : category);

export const GalleryCacheProvider = ({ children }) => {
    // Cache structure:
    // {
    //    'Photography': { items: [], hasMore: true },
    //    'Videography': { items: [], hasMore: true },
    //    ...
    // }
    const [cache, setCache] = useState({});
    
    // Track categories currently being fetched so we don't trigger simultaneous redundant loaders
    const fetchingStates = useRef({});

    // each category + filter combination pages and caches on its own
    const fetchMore = useCallback(async (category, filter = NO_FILTER) => {
        const key = galleryKey(category, filter.key);
        // Prevent concurrent fetching for the exact same block of items
        if (fetchingStates.current[key]) return;
        
        const cachedData = cache[key] || { items: [], hasMore: true };
        
        if (!cachedData.hasMore) return;

        fetchingStates.current[key] = true;

        const currentCount = cachedData.items.length;
        const limitSize = 15; // The number of items to fetch per 'page'

        try {
            // Only pull native galleryItem entries, sorted newest-first
            // We slice the exact portion of the paginated list we want [start...end]
            const query = `*[_type == "galleryItem" && category == $category${filter.clause}] | order(orderRank asc, _createdAt desc) [$start...$end] {
                _id,
                _type,
                title,
                category,
                mediaType,
                image {
                    asset->{
                        url,
                        metadata { lqip, dimensions }
                    }
                },
                video {
                    asset->{
                        url
                    }
                },
                youtubeUrl,
                videoThumbnail {
                    asset->{
                        url,
                        metadata { lqip, dimensions }
                    }
                }
            }`;

            const params = {
                ...filter.params,
                category,
                start: currentCount,
                end: currentCount + limitSize
            };

            const data = await client.fetch(query, params);

            setCache(prev => ({
                ...prev,
                [key]: {
                    items: [...(prev[key]?.items || []), ...data],
                    // If we get fewer items back than we requested, we've hit the exact end of the list
                    hasMore: data.length === limitSize
                }
            }));
            
        } catch (error) {
            console.error(`Failed to fetch gallery items for ${category}:`, error);
            // On hard fail, assume there is theoretically more to grab later rather than disabling
        } finally {
            fetchingStates.current[key] = false;
        }
    }, [cache]);

    return (
        <GalleryCacheContext.Provider value={{ cache, fetchMore, getEntry: (category, filterKey = '') => cache[galleryKey(category, filterKey)] }}>
            {children}
        </GalleryCacheContext.Provider>
    );
};
