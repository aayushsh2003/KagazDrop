import type { AppView } from '../shared/types.ts';

const OG_IMAGE_PATH = '/src/assets/images/kagazdrop_og_card_1798109118037.jpg';

interface ViewSeoConfig {
  title: string;
  description: string;
}

const VIEW_SEO: Record<AppView, ViewSeoConfig> = {
  queue: {
    title: 'KagazDrop — QR-to-Print for Indian Xerox Shops',
    description:
      'Scan a counter QR to upload PDFs, auto-crop Aadhaar or PAN ID cards onto A4, pay via UPI or cash, and track live printing with KagazDrop.',
  },
  upload: {
    title: 'Upload & Print Files — KagazDrop',
    description:
      'Upload up to 10 PDFs or photos, auto-crop front and back ID cards onto A4, create 8-up passport sheets, and calculate exact print pricing.',
  },
  qr: {
    title: 'Counter QR Standee — KagazDrop',
    description:
      'Print a ready-to-display QR standee for your Xerox shop counter so walk-in customers can send documents directly from their phones.',
  },
  track: {
    title: 'Track Pickup Order — KagazDrop',
    description:
      'Check live print queue progress, counter notes, estimated pickup time, and UPI payment QR using your KagazDrop pickup token.',
  },
  pricing: {
    title: 'Pricing & Shop Settings — KagazDrop',
    description:
      'Configure B&W, colour, duplex, ID card, and passport photo sheet rates, UPI ID, promo codes, and auto-delete privacy rules.',
  },
};

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(href: string): void {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/**
 * Keeps page title, description, OpenGraph/Twitter tags, canonical URL,
 * and robots indexing rules synced with the active KagazDrop view.
 */
export function applyRouteSeo(view: AppView, hasPrivateTrackCode: boolean): void {
  const seo = VIEW_SEO[view] ?? VIEW_SEO.queue;
  const origin = window.location.origin;
  const pathname = window.location.pathname;
  const canonicalUrl =
    view === 'queue'
      ? `${origin}${pathname}`
      : `${origin}${pathname}?view=${encodeURIComponent(view)}`;
  const absoluteOgImage = `${origin}${OG_IMAGE_PATH}`;

  document.title = seo.title;
  setMetaTag('name', 'description', seo.description);
  setMetaTag(
    'name',
    'robots',
    view === 'track' && hasPrivateTrackCode
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large',
  );

  setMetaTag('property', 'og:title', seo.title);
  setMetaTag('property', 'og:description', seo.description);
  setMetaTag('property', 'og:url', canonicalUrl);
  setMetaTag('property', 'og:image', absoluteOgImage);

  setMetaTag('name', 'twitter:title', seo.title);
  setMetaTag('name', 'twitter:description', seo.description);
  setMetaTag('name', 'twitter:image', absoluteOgImage);

  setCanonicalLink(canonicalUrl);
}
