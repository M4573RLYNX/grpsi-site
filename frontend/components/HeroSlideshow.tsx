"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { PhotoItem } from "@/lib/types";
import SafeImage from "./SafeImage";
import { Container, cn, focusRing } from "./ui";

const INTERVAL_MS = 6000;

/**
 * Crossfading background images for the home hero. Fills the (relative, isolated)
 * hero section behind its overlays. Auto-advances unless paused or the visitor
 * prefers reduced motion; dots jump to a slide and restart the timer.
 */
export default function HeroSlideshow({ slides }: { slides: PhotoItem[] }) {
    const [active, setActive] = useState(0);
    const [paused, setPaused] = useState(false);
    const count = slides.length;

    useEffect(() => {
        if (count < 2 || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const id = window.setTimeout(() => setActive((i) => (i + 1) % count), INTERVAL_MS);
        return () => window.clearTimeout(id);
    }, [active, count, paused]);

    if (count === 0) return null;

    return (
        <>
            {slides.map((slide, i) => (
                <div
                    key={`${slide.src}-${i}`}
                    aria-hidden={i !== active}
                    className={cn("absolute inset-0 -z-20 transition-opacity duration-1000 ease-in-out", i === active ? "opacity-100" : "opacity-0")}
                >
                    <SafeImage src={slide.src} alt={slide.alt} sizes="100vw" priority={i === 0} />
                </div>
            ))}

            {/* Raised above the Stats card, which overlaps the hero bottom by 4–5rem (see app/(site)/page.tsx). */}
            {count > 1 && (
                <div className="absolute bottom-20 sm:bottom-24 inset-x-0">
                    <Container className="flex items-center justify-end gap-2">
                        {slides.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                onClick={() => setActive(i)}
                                aria-label={`Show slide ${i + 1} of ${count}`}
                                aria-current={i === active}
                                className={cn(focusRing, "group h-6 flex items-center rounded-full focus-visible:ring-white")}
                            >
                                <span
                                    className={cn(
                                        "block h-1.5 rounded-full transition-all duration-500",
                                        i === active ? "w-8 bg-grpsi-gold" : "w-1.5 bg-white/50 group-hover:bg-white/80",
                                    )}
                                />
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() => setPaused((p) => !p)}
                            aria-label={paused ? "Play slideshow" : "Pause slideshow"}
                            className={cn(focusRing, "ml-1 h-8 w-8 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/10 focus-visible:ring-white")}
                        >
                            {paused ? <Play className="w-3.5 h-3.5" aria-hidden /> : <Pause className="w-3.5 h-3.5" aria-hidden />}
                        </button>
                    </Container>
                </div>
            )}
        </>
    );
}
