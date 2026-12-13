import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import Viewfinder from './Viewfinder';
import MobileMenu from './MobileMenu';
import mtLogo from '../assets/MT_white.png';

// Tells the Viewfinder the studio has flooded with light: the film starts rolling and its frame flies in.
// instant = repeat visit, everything is already in place.
const lightsOn = (instant = false) => {
    window.__mtHeroLit = instant ? 'instant' : true;
    window.dispatchEvent(new CustomEvent('mt:hero-lit', { detail: { instant } }));
};

// How long the dark studio waits for the strip's photos (ms, after the 0.6s fade-up of the fixtures):
// up to SOFT for the real photos, then it goes with the blurred previews; HARD whatever happens.
const HOLD_SOFT = 2200;
const HOLD_HARD = 3500;

const NAV = [
    { href: '#portfolio', label: 'The Reel' },
    { href: '#services', label: 'Services' },
    { href: '#about', label: 'About Us' },
    { href: '#contact', label: "Let's create" },
];

const Hero = () => {
    const containerRef = useRef(null);

    const handleNavClick = (e, targetId) => {
        e?.preventDefault();

        if (targetId === '#contact') {
            // The footer is position: fixed underneath the main content reveal.
            // We just need to scroll to the absolute bottom of the document.
            if (window.lenis) {
                window.lenis.scrollTo(document.body.scrollHeight, { duration: 3.5 });
            } else {
                window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
            }
            return;
        }

        const targetElement = document.querySelector(targetId);
        if (targetElement) {
            if (window.lenis) {
                window.lenis.scrollTo(targetElement, { offset: 0, duration: 2 });
            } else {
                targetElement.scrollIntoView({ behavior: 'smooth' });
            }
        }
    };

    useEffect(() => {
        let releaseHold = () => {};
        // 2. Hero "Lights On" Cinematic Intro Animation
        const ctx = gsap.context(() => {
            const introPlayed = sessionStorage.getItem('mt_intro_played');

            if (introPlayed) {
                gsap.set('.header', { opacity: 1, y: 0 });
                gsap.set('.studio-light', { opacity: 0.4 });
                gsap.set('.left .diffuser-screen', { fill: '#ffffff' });
                gsap.set('.left .light-beam', { opacity: 0.8 });
                gsap.set('.right .diffuser-screen', { fill: '#ffffff' });
                gsap.set('.right .light-beam', { opacity: 0.8 });
                gsap.set(document.querySelector('.home-content'), { backgroundColor: 'var(--bg-light)' });
                gsap.set('.light-theme-bg', { opacity: 1, position: 'absolute' });
                gsap.set('.light-wipe', { opacity: 0, scale: 3.5 });
                gsap.set('.light-beam', { opacity: 0.02, mixBlendMode: 'normal' });
                gsap.set(document.querySelector('.void-bg'), { opacity: 0 });
                lightsOn(true);
            } else {
                gsap.set('.header', { opacity: 0, y: 30 });
                gsap.set(document.querySelector('.reveal-footer'), { opacity: 0 });

                const tl = gsap.timeline({
                    defaults: { ease: "power3.out" },
                    onComplete: () => sessionStorage.setItem('mt_intro_played', 'true')
                });

                // phones get the same studio intro as desktop: flicker, then the wipe

                tl.to('.studio-light', { opacity: 0.4, duration: 0.6, ease: "power2.inOut" });

                // Softboxes wait in the dark until the strip's photos are loaded, so the flicker has frames
                // to catch. A slow connection gets HOLD_SOFT to finish; after that the lights go up on the
                // blurred previews (the photos develop in as they land), and HOLD_HARD is the ceiling even
                // if the shot list itself hasn't arrived. Meanwhile the Viewfinder's focus reticle hunts.
                tl.call(() => {
                    if (window.__mtStripReady) return;
                    tl.pause();
                    const go = () => { releaseHold(); tl.play(); };
                    const previews = () => window.__mtStripPlaceholders;
                    const onPreviews = () => { if (softDone) go(); };
                    let softDone = false;
                    const soft = setTimeout(() => { softDone = true; if (previews()) go(); }, HOLD_SOFT);
                    const hard = setTimeout(go, HOLD_HARD);
                    releaseHold = () => {
                        clearTimeout(soft);
                        clearTimeout(hard);
                        window.removeEventListener('mt:strip-ready', go);
                        window.removeEventListener('mt:strip-placeholders', onPreviews);
                    };
                    window.addEventListener('mt:strip-ready', go);
                    window.addEventListener('mt:strip-placeholders', onPreviews);
                });

                // Realistic LED flicker
                const flickerTl = gsap.timeline();

                // Left light flicker - diffuser and beam in sync
                flickerTl.to('.left .diffuser-screen', { fill: '#ffffff', duration: 0.04 }, 0)
                    .to('.left .light-beam', { opacity: 0.8, duration: 0.04 }, 0)
                    .to('.left .diffuser-screen', { fill: '#0a0a0a', duration: 0.08 }, ">")
                    .to('.left .light-beam', { opacity: 0, duration: 0.08 }, "<")
                    .to('.left .diffuser-screen', { fill: '#ffffff', duration: 0.05 }, ">")
                    .to('.left .light-beam', { opacity: 0.9, duration: 0.05 }, "<")
                    .to('.left .diffuser-screen', { fill: '#0a0a0a', duration: 0.12 }, ">")
                    .to('.left .light-beam', { opacity: 0, duration: 0.12 }, "<")
                    .to('.left .diffuser-screen', { fill: '#ffffff', duration: 0.1 }, ">")
                    .to('.left .light-beam', { opacity: 1, duration: 0.1 }, "<");

                // Right light flicker - slightly offset for realism
                flickerTl.to('.right .diffuser-screen', { fill: '#ffffff', duration: 0.05 }, 0.08)
                    .to('.right .light-beam', { opacity: 0.8, duration: 0.05 }, 0.08)
                    .to('.right .diffuser-screen', { fill: '#0a0a0a', duration: 0.1 }, ">")
                    .to('.right .light-beam', { opacity: 0, duration: 0.1 }, "<")
                    .to('.right .diffuser-screen', { fill: '#ffffff', duration: 0.06 }, "+=0.05")
                    .to('.right .light-beam', { opacity: 0.9, duration: 0.06 }, "<")
                    .to('.right .diffuser-screen', { fill: '#0a0a0a', duration: 0.15 }, ">")
                    .to('.right .light-beam', { opacity: 0, duration: 0.15 }, "<")
                    .to('.right .diffuser-screen', { fill: '#ffffff', duration: 0.12 }, "+=0.05")
                    .to('.right .light-beam', { opacity: 1, duration: 0.12 }, "<");

                // the Viewfinder lets the flicker catch the letters from here
                tl.addLabel("flicker", "+=0.1")
                    .call(() => { window.__mtHeroDark = true; window.dispatchEvent(new Event('mt:hero-dark')); }, null, "flicker")
                    .add(flickerTl, "flicker");

                // The Reveal Wipe
                tl.addLabel("wipeStart", "-=0.2");
                tl.to('.light-wipe', { scale: 3.5, opacity: 1, duration: 2.5, ease: "expo.out" }, "wipeStart")
                    .to(document.querySelector('.home-content'), { backgroundColor: 'var(--bg-light)', duration: 0.2 }, "wipeStart+=0.5")
                    .to('.light-theme-bg', { opacity: 1, duration: 0.2 }, "wipeStart+=0.5")
                    // Move to absolute immediately after fade-in so it no longer covers the footer area as position:fixed
                    .set('.light-theme-bg', { position: 'absolute' })
                    .to('.light-wipe', { opacity: 0, duration: 1.6, ease: "power2.out" }, ">")
                    .to('.light-beam', { opacity: 0.02, mixBlendMode: 'normal', duration: 1.2 }, "-=1.2")
                    // After wipe: hide void-bg, show footer
                    .set(document.querySelector('.void-bg'), { opacity: 0 })
                    .to(document.querySelector('.reveal-footer'), { opacity: 1, duration: 0.6, ease: 'power2.out' });

                // Typography Stagger
                // the flicker already flashed the frames (Viewfinder reads the beams); the flood rolls the film
                // everything lands with the flood (the room turns white at +0.5), in one move
                tl.call(lightsOn, null, "wipeStart+=0.45")
                    .to('.header', { opacity: 1, y: 0, duration: 0.9, ease: "expo.out" }, "wipeStart+=0.45");
            }

            // 4. Parallax Hero Background Interactions
            const handleMouseMove = (e) => {
                if (window.innerWidth > 768) {
                    const mouseX = (e.clientX / window.innerWidth) - 0.5;
                    const mouseY = (e.clientY / window.innerHeight) - 0.5;

                    gsap.to('.studio-light.left', { rotation: -35 + (mouseX * 4), x: mouseX * 25, y: mouseY * 20, duration: 2.5, ease: "power3.out" });
                    gsap.to('.studio-light.right', { rotation: 35 + (mouseX * -4), x: mouseX * -25, y: mouseY * 15, duration: 2.5, ease: "power3.out" });
                    gsap.to('.bg-pattern', { x: mouseX * -20, y: mouseY * -20, duration: 2.5, ease: "power3.out" });
                }
            };

            document.addEventListener('mousemove', handleMouseMove);

            return () => {
                document.removeEventListener('mousemove', handleMouseMove);
            };
        }, containerRef);

        return () => {
            releaseHold();
            ctx.revert();
            window.__mtHeroLit = false;
            window.__mtHeroDark = false;
        };
    }, []);

    return (
        <div ref={containerRef} style={{ position: 'relative' }}>
            <div className="light-theme-bg">
                <div className="bg-pattern"></div>
            </div>
            <div className="light-wipe left-wipe"></div>
            <div className="light-wipe right-wipe"></div>

            <section className="hero-section">
                <div className="parallax-container">
                    <div className="studio-light left">
                        <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
                            <g className="fixture">
                                <rect x="98" y="0" width="4" height="60" fill="#151515" />
                                <rect x="30" y="60" width="140" height="15" rx="2" fill="#0d0d0d" />
                                <path d="M 25 75 L 175 75 L 185 95 L 15 95 Z" fill="#0a0a0a" />
                                <path d="M 27 77 L 173 77 L 181 93 L 19 93 Z" className="diffuser-screen" fill="#050505" />
                                <path d="M 15 95 L 0 130 M 185 95 L 200 130" stroke="#151515" strokeWidth="1.5" fill="none" />
                            </g>
                        </svg>
                        <div className="light-beam"></div>
                    </div>

                    <div className="studio-light right">
                        <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
                            <g className="fixture">
                                <rect x="98" y="0" width="4" height="60" fill="#151515" />
                                <rect x="30" y="60" width="140" height="15" rx="2" fill="#0d0d0d" />
                                <path d="M 25 75 L 175 75 L 185 95 L 15 95 Z" fill="#0a0a0a" />
                                <path d="M 27 77 L 173 77 L 181 93 L 19 93 Z" className="diffuser-screen" fill="#050505" />
                                <path d="M 15 95 L 0 130 M 185 95 L 200 130" stroke="#151515" strokeWidth="1.5" fill="none" />
                            </g>
                        </svg>
                        <div className="light-beam"></div>
                    </div>
                </div>

                <main className="hero-container">
                    <header className="header">
                        <div className="logo" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{
                                width: '40px',
                                height: '40px',
                                borderRadius: '50%',
                                backgroundColor: '#111', // Dark background for contrast with white logo
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden'
                            }}>
                                <img src={mtLogo} alt="MT Entertainment" style={{ height: '70%', width: 'auto' }} />
                            </div>
                            <span className="logo-text">MT Entertainment</span>
                        </div>
                        <nav className="nav-links">
                            {NAV.map((l) => (
                                <a key={l.href} href={l.href} className="nav-link" onClick={(e) => handleNavClick(e, l.href)}>{l.label}</a>
                            ))}
                        </nav>
                        <MobileMenu links={NAV} onNavigate={(target) => handleNavClick(null, target)} />
                    </header>
                </main>

                <h1 className="sr-only">MT Entertainment: cinematic craft for modern storytellers. Cinematography, photography and event films in Melbourne.</h1>
                <Viewfinder onCreate={(e) => handleNavClick(e, '#contact')} />
            </section>
        </div>
    );
};

export default Hero;
