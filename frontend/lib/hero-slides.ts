import type { PhotoItem } from "./types";

/**
 * Slides for the home hero slideshow. Uses `hero.slides` when set, otherwise the
 * legacy single `backgroundImage` as one slide, so content saved before the
 * slideshow existed keeps working. Shared by the public site and the admin editor.
 */
export function resolveHeroSlides(hero: { slides?: unknown; backgroundImage?: string } | undefined): PhotoItem[] {
    const slides = Array.isArray(hero?.slides) ? (hero.slides as PhotoItem[]).filter((s) => s && typeof s.src === "string") : [];
    if (slides.length > 0) return slides;
    return hero?.backgroundImage ? [{ src: hero.backgroundImage, alt: "" }] : [];
}
