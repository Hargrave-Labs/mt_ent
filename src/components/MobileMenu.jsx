import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion as Motion, useReducedMotion } from 'framer-motion';

// Phone navigation, shot like the site's intro: the studio floods out of the menu icon (a circular
// light wipe from the top right), the viewfinder brackets settle on the frame, and the links rise in
// as numbered shots. Closing plays it backwards and the light pulls back into the icon.

const EASE = [0.76, 0, 0.24, 1];   // in-out, the same weight as the hero's power3.inOut
const OUT = [0.16, 1, 0.3, 1];     // the site's expo-out
// The wipe grows from the menu icon's centre. Pixels only: framer can't tween a calc() origin and
// would snap the circle open and shut instead.
const iris = () => {
    const x = innerWidth - 44, y = 52;
    return { x, y, r: Math.ceil(Math.hypot(x, innerHeight - y)) + 8 };
};

const sheet = {
    closed: ({ x, y }) => ({ clipPath: `circle(0px at ${x}px ${y}px)`, transition: { duration: 0.7, ease: EASE, when: 'afterChildren', staggerChildren: 0.035, staggerDirection: -1 } }),
    open: ({ x, y, r }) => ({ clipPath: `circle(${r}px at ${x}px ${y}px)`, transition: { duration: 0.85, ease: EASE, delayChildren: 0.25, staggerChildren: 0.07 } }), // the links rise as the light lands
};
const rise = {
    closed: { y: '110%', transition: { duration: 0.35, ease: [0.7, 0, 0.84, 0] } },
    open: { y: '0%', transition: { duration: 0.9, ease: OUT } },
};
const fade = {
    closed: { opacity: 0, transition: { duration: 0.25 } },
    open: { opacity: 1, transition: { duration: 0.8, ease: OUT } },
};
const rule = {
    closed: { scaleX: 0, transition: { duration: 0.3 } },
    open: { scaleX: 1, transition: { duration: 1, ease: OUT } },
};
const scope = {
    closed: { opacity: 0, scale: 1.08, transition: { duration: 0.3 } },
    open: { opacity: 1, scale: 1, transition: { duration: 1.1, ease: OUT } },
};
const still = { closed: { opacity: 0 }, open: { opacity: 1 } }; // reduced motion: a plain fade

export function MenuIcon({ open, ...props }) {
    return (
        <span className={`menu-icon${open ? ' is-open' : ''}`} aria-hidden="true" {...props}>
            <i /><i />
        </span>
    );
}

export default function MobileMenu({ links, onNavigate }) {
    const [open, setOpen] = useState(false);
    const [origin, setOrigin] = useState(iris);
    const pending = useRef(null);
    const toggle = useRef(null);
    const closeBtn = useRef(null);
    const reduce = useReducedMotion();
    const v = (variants) => (reduce ? still : variants);

    // the page stays put behind the menu; Esc closes; the menu folds away if the phone turns wide
    useEffect(() => {
        if (!open) return;
        const html = document.documentElement;
        window.lenis?.stop();
        html.classList.add('menu-open');
        closeBtn.current?.focus({ preventScroll: true });
        const key = (e) => e.key === 'Escape' && setOpen(false);
        const wide = matchMedia('(min-width: 769px)');
        const onWide = (e) => e.matches && setOpen(false);
        addEventListener('keydown', key);
        wide.addEventListener('change', onWide);
        return () => {
            removeEventListener('keydown', key);
            wide.removeEventListener('change', onWide);
            html.classList.remove('menu-open');
            window.lenis?.start();
        };
    }, [open]);

    const go = (e, target) => {
        e.preventDefault();
        pending.current = target; // scroll once the menu has gone, so the page is unlocked and visible
        setOpen(false);
    };

    const done = () => {
        toggle.current?.focus({ preventScroll: true });
        if (pending.current) {
            const target = pending.current;
            pending.current = null;
            onNavigate(target);
        }
    };

    return (
        <>
            <button
                ref={toggle}
                type="button"
                className="menu-toggle"
                aria-label="Open menu"
                aria-expanded={open}
                aria-controls="mobile-menu"
                onClick={() => { setOrigin(iris()); setOpen(true); }}
            >
                <MenuIcon open={false} />
            </button>

            {createPortal(
                <AnimatePresence onExitComplete={done} custom={origin}>
                    {open && (
                        <Motion.div
                            id="mobile-menu"
                            className="mobile-menu"
                            role="dialog"
                            aria-modal="true"
                            aria-label="Menu"
                            variants={v(sheet)}
                            custom={origin}
                            initial="closed"
                            animate="open"
                            exit="closed"
                        >
                            {/* the softbox: a warm wash from the corner the light came from */}
                            <Motion.div className="mm-glow" variants={v(fade)} aria-hidden="true" />
                            <Motion.div className="mm-scope" variants={v(scope)} aria-hidden="true">
                                <i /><i /><i /><i />
                            </Motion.div>

                            <div className="mm-top">
                                <Motion.span className="mm-brand" variants={v(fade)}>MT Entertainment</Motion.span>
                                <button ref={closeBtn} type="button" className="menu-toggle mm-close" aria-label="Close menu" onClick={() => setOpen(false)}>
                                    <MenuIcon open />
                                </button>
                            </div>

                            <nav className="mm-nav" aria-label="Main">
                                <ul>
                                    {links.map((l, i) => (
                                        <li key={l.href}>
                                            <a href={l.href} onClick={(e) => go(e, l.href)}>
                                                <span className="mm-mask">
                                                    <Motion.span className="mm-num" variants={v(rise)}>{String(i + 1).padStart(2, '0')}</Motion.span>
                                                </span>
                                                <span className="mm-mask">
                                                    <Motion.span className="mm-label" variants={v(rise)}>{l.label}</Motion.span>
                                                </span>
                                            </a>
                                            <Motion.span className="mm-rule" variants={v(rule)} aria-hidden="true" />
                                        </li>
                                    ))}
                                </ul>
                            </nav>

                            <Motion.div className="mm-foot" variants={v(fade)}>
                                <span>Cinematography · Photography · Event films</span>
                                <span>Melbourne</span>
                            </Motion.div>
                        </Motion.div>
                    )}
                </AnimatePresence>,
                document.body,
            )}
        </>
    );
}
