import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  clampShowcaseMaxCards,
  DEFAULT_HOME_SECTION_ORDER,
  getReviewMediaItems,
  normalizeStoreSettings,
} from '../../lib/catalog-utils.ts';
import { uploadProductImageFiles } from '../../lib/image-upload.ts';
import { INITIAL_STORE_SETTINGS } from '../../lib/seed-data.ts';
import type {
  HeroSlide,
  HomeSectionKey,
  Product,
  Review,
  StoreSettings,
} from '../../lib/types.ts';

interface AdminSectionCmsProps {
  settings: StoreSettings;
  reviews: Review[];
  products: Product[];
  authToken: string | null;
  onChanged: () => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const SECTION_LABELS: Record<HomeSectionKey, { title: string; desc: string }> = {
  hero: {
    title: 'Live Hero Showcase',
    desc: 'Auto-rotating spotlight slides at the top of the storefront.',
  },
  shopByVibe: {
    title: 'Shop by Vibe Carousel',
    desc: 'Auto-moving & customer-swipeable category collection cards.',
  },
  trending: {
    title: 'Trending Now Collection',
    desc: 'Curated product grid sorted by sales, featured badge, or newest.',
  },
  reviewsCarousel: {
    title: 'Customer Reviews Media Carousel',
    desc: 'Customer-uploaded photos and video clips (up to 10 cards).',
  },
  recentlyViewed: {
    title: 'Recently Viewed Section',
    desc: 'Helps shoppers retrace browsed objects across Homepage and PDPs.',
  },
  trustBar: {
    title: 'Trust & Guarantees Bar',
    desc: 'Shipping, trial, and checkout protection highlights.',
  },
};

const STUDIO_GALLERY_OPTIONS = [
  {
    label: 'Starry Night Galaxy Projector',
    url: '/src/assets/images/hero_starry_projector_1797063300249.jpg',
  },
  {
    label: 'Horizon Sunset Lamp',
    url: '/src/assets/images/product_sunset_lamp_1797063300076.jpg',
  },
  {
    label: 'Aero Levitating Planter',
    url: '/src/assets/images/product_levitating_planter_1797063299912.jpg',
  },
  {
    label: 'Equilibrium Brass Pendulum',
    url: '/src/assets/images/product_kinetic_desk_1797063300064.jpg',
  },
  {
    label: 'Chrono Nixie Desk Clock',
    url: '/src/assets/images/product_nixie_clock_1797063299945.jpg',
  },
  {
    label: 'Lumin Borosilicate Speaker',
    url: '/src/assets/images/product_aura_speaker_1797063300205.jpg',
  },
];

type CmsTab = 'layout' | 'hero' | 'vibe-trending' | 'reviews' | 'history-trust';

export function AdminSectionCms({
  settings,
  reviews,
  products,
  authToken,
  onChanged,
  toast,
}: AdminSectionCmsProps) {
  const [form, setForm] = useState<StoreSettings>(() =>
    normalizeStoreSettings(settings, INITIAL_STORE_SETTINGS),
  );
  const [activeTab, setActiveTab] = useState<CmsTab>('layout');
  const [saving, setSaving] = useState(false);
  const [uploadingSlideId, setUploadingSlideId] = useState<string | null>(null);

  useEffect(() => {
    setForm(normalizeStoreSettings(settings, INITIAL_STORE_SETTINGS));
  }, [settings]);

  const approvedReviews = reviews.filter((r) => r.status === 'approved');
  const productMap = new Map(products.map((p) => [p.id, p]));

  const heroCfg = form.heroSection!;
  const vibeCfg = form.shopByVibeSection!;
  const trendingCfg = form.trendingSection!;
  const reviewsCfg = form.reviewsSection!;
  const recentCfg = form.recentlyViewedSection!;
  const trustCfg = form.trustBarSection!;
  const sectionOrder = form.sectionOrder || DEFAULT_HOME_SECTION_ORDER;

  const isSectionEnabled = (key: HomeSectionKey): boolean => {
    switch (key) {
      case 'hero':
        return heroCfg.enabled;
      case 'shopByVibe':
        return vibeCfg.enabled;
      case 'trending':
        return trendingCfg.enabled;
      case 'reviewsCarousel':
        return reviewsCfg.enabled;
      case 'recentlyViewed':
        return recentCfg.enabled;
      case 'trustBar':
        return trustCfg.enabled;
    }
  };

  const toggleSectionEnabled = (key: HomeSectionKey) => {
    setForm((prev) => {
      const next = { ...prev };
      if (key === 'hero' && next.heroSection) {
        next.heroSection = { ...next.heroSection, enabled: !next.heroSection.enabled };
      } else if (key === 'shopByVibe' && next.shopByVibeSection) {
        next.shopByVibeSection = {
          ...next.shopByVibeSection,
          enabled: !next.shopByVibeSection.enabled,
        };
      } else if (key === 'trending' && next.trendingSection) {
        next.trendingSection = { ...next.trendingSection, enabled: !next.trendingSection.enabled };
      } else if (key === 'reviewsCarousel' && next.reviewsSection) {
        next.reviewsSection = { ...next.reviewsSection, enabled: !next.reviewsSection.enabled };
      } else if (key === 'recentlyViewed' && next.recentlyViewedSection) {
        next.recentlyViewedSection = {
          ...next.recentlyViewedSection,
          enabled: !next.recentlyViewedSection.enabled,
        };
      } else if (key === 'trustBar' && next.trustBarSection) {
        next.trustBarSection = { ...next.trustBarSection, enabled: !next.trustBarSection.enabled };
      }
      return next;
    });
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sectionOrder.length) return;
    const nextOrder = [...sectionOrder];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(target, 0, moved);
    setForm((prev) => ({ ...prev, sectionOrder: nextOrder }));
  };

  const updateSlide = (slideId: string, patch: Partial<HeroSlide>) => {
    setForm((prev) => {
      const nextSlides = (prev.heroSection?.slides || []).map((s) =>
        s.id === slideId ? { ...s, ...patch } : s,
      );
      const first = nextSlides[0];
      return {
        ...prev,
        heroTitle: first ? first.title : prev.heroTitle,
        heroSubtitle: first ? first.subtitle : prev.heroSubtitle,
        heroImage: first ? first.image : prev.heroImage,
        heroCtaText: first ? first.ctaText : prev.heroCtaText,
        heroCtaLink: first ? first.ctaLink : prev.heroCtaLink,
        heroSection: {
          ...prev.heroSection!,
          slides: nextSlides,
        },
      };
    });
  };

  const addHeroSlide = () => {
    const newSlide: HeroSlide = {
      id: `slide-${Date.now()}`,
      badgeText: 'Featured Spotlight',
      title: 'Curated Studio Object — New Arrival',
      subtitle: 'Tactile craftsmanship engineered to anchor modern desks and living spaces.',
      image: '/src/assets/images/product_aura_speaker_1797063300205.jpg',
      ctaText: 'Explore Now',
      ctaLink: '/shop',
    };
    setForm((prev) => ({
      ...prev,
      heroSection: {
        ...prev.heroSection!,
        slides: [...(prev.heroSection?.slides || []), newSlide],
      },
    }));
  };

  const removeHeroSlide = (slideId: string) => {
    if (heroCfg.slides.length <= 1) {
      toast('Keep at least one hero slide.', 'info');
      return;
    }
    setForm((prev) => {
      const nextSlides = (prev.heroSection?.slides || []).filter((s) => s.id !== slideId);
      const first = nextSlides[0];
      return {
        ...prev,
        heroTitle: first ? first.title : prev.heroTitle,
        heroSubtitle: first ? first.subtitle : prev.heroSubtitle,
        heroImage: first ? first.image : prev.heroImage,
        heroCtaText: first ? first.ctaText : prev.heroCtaText,
        heroCtaLink: first ? first.ctaLink : prev.heroCtaLink,
        heroSection: {
          ...prev.heroSection!,
          slides: nextSlides,
        },
      };
    });
  };

  const handleSlideImageUpload = async (
    slideId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (!authToken) {
      toast('Sign in as an admin to upload slide images.', 'error');
      return;
    }
    setUploadingSlideId(slideId);
    try {
      const results = await uploadProductImageFiles(files, authToken, 'hero-slide');
      if (!results[0]) {
        toast('Select a valid PNG, JPG, or WebP picture.', 'error');
        return;
      }
      updateSlide(slideId, { image: results[0].url });
      toast('Slide image uploaded. Click Publish Settings to apply.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not upload slide image.', 'error');
    } finally {
      setUploadingSlideId(null);
      e.target.value = '';
    }
  };

  const toggleFeaturedReview = (reviewId: string) => {
    setForm((prev) => {
      const cur = prev.reviewsSection!;
      const exists = cur.featuredReviewIds.includes(reviewId);
      let nextIds: string[];
      if (exists) {
        nextIds = cur.featuredReviewIds.filter((id) => id !== reviewId);
      } else {
        if (cur.featuredReviewIds.length >= 10) {
          toast('Maximum 10 featured reviews allowed in the carousel.', 'info');
          return prev;
        }
        nextIds = [...cur.featuredReviewIds, reviewId];
      }
      return {
        ...prev,
        reviewsSection: {
          ...cur,
          featuredReviewIds: nextIds,
        },
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        toast('Could not publish storefront settings.', 'error');
        return;
      }
      await onChanged();
      toast('All storefront sections & settings published.');
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: CmsTab; label: string }[] = [
    { id: 'layout', label: 'Sections & Operations' },
    { id: 'hero', label: 'Live Hero Slides' },
    { id: 'vibe-trending', label: 'Shop by Vibe & Trending' },
    { id: 'reviews', label: 'Reviews Carousel (Max 10)' },
    { id: 'history-trust', label: 'Recently Viewed & Trust Bar' },
  ];

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-5xl">
      <div className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-gray-900">
            Storefront CMS & Section Manager
          </h2>
          <p className="text-xs text-gray-600 mt-0.5">
            Configure, reorder, enable/hide, and customize every section displayed on Thingly.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {saving ? 'Publishing...' : 'Publish Settings'}
        </button>
      </div>

      {/* CMS Sub-tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
              activeTab === t.id
                ? 'bg-[#4F46E5] border-[#4F46E5] text-white'
                : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'layout' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Homepage Section Order & Visibility */}
          <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-gray-900">
                Homepage Section Order & Visibility
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Reorder or toggle any storefront section without writing code.
              </p>
            </div>
            <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
              {sectionOrder.map((key, idx) => {
                const meta = SECTION_LABELS[key];
                const enabled = isSectionEnabled(key);
                return (
                  <div
                    key={key}
                    className="p-3.5 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-900">{meta.title}</div>
                      <div className="text-xs text-gray-500 truncate">{meta.desc}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleSectionEnabled(key)}
                        aria-label={`${enabled ? 'Hide' : 'Show'} ${meta.title}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                          enabled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-gray-200 bg-gray-50 text-gray-500'
                        }`}
                      >
                        {enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{enabled ? 'Visible' : 'Hidden'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        aria-label={`Move ${meta.title} up`}
                        className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sectionOrder.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        aria-label={`Move ${meta.title} down`}
                        className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Announcement & Store Operations */}
          <div className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-gray-900">
              Announcement Marquee & Operations
            </h3>

            <label className="flex items-center gap-2 text-xs font-semibold text-gray-800">
              <input
                type="checkbox"
                checked={form.announcementEnabled !== false}
                onChange={(e) =>
                  setForm({ ...form, announcementEnabled: e.target.checked })
                }
                className="accent-[#4F46E5]"
              />
              <span>Show Top Announcement Marquee</span>
            </label>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Announcement Marquee Text
              </label>
              <textarea
                rows={2}
                value={form.announcementText}
                onChange={(e) => setForm({ ...form, announcementText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Shipping Rate (৳)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={form.shippingRate}
                  onChange={(e) => setForm({ ...form, shippingRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Free Shipping Over (৳)
                </label>
                <input
                  type="number"
                  step="1"
                  value={form.freeShippingThreshold}
                  onChange={(e) =>
                    setForm({ ...form, freeShippingThreshold: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Tax Rate</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.taxRate}
                  onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Support Email</label>
                <input
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'hero' && (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
            <div>
              <h3 className="font-display text-base font-bold text-gray-900">
                Live Rotating Hero Slides
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Hero automatically rotates through these spotlight slides on the homepage.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={heroCfg.autoplay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      heroSection: { ...heroCfg, autoplay: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Live Auto-Rotate</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700">
                <span>Interval (sec):</span>
                <input
                  type="number"
                  min="3"
                  max="20"
                  step="0.5"
                  value={Math.round((heroCfg.intervalMs / 1000) * 10) / 10}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      heroSection: {
                        ...heroCfg,
                        intervalMs: Math.max(2500, Math.round(Number(e.target.value) * 1000)),
                      },
                    })
                  }
                  className="w-20 px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg font-mono-num"
                />
              </label>
              <button
                type="button"
                onClick={addHeroSlide}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Slide</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {heroCfg.slides.map((slide, idx) => (
              <div
                key={slide.id}
                className="border border-gray-200 rounded-xl p-4 bg-gray-50/40 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#4F46E5]">
                    Slide #{idx + 1} {idx === 0 ? '(Primary)' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeHeroSlide(slide.id)}
                    aria-label={`Remove slide ${idx + 1}`}
                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div className="md:col-span-8 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          Eyebrow Badge
                        </label>
                        <input
                          type="text"
                          value={slide.badgeText}
                          onChange={(e) => updateSlide(slide.id, { badgeText: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          Headline
                        </label>
                        <input
                          type="text"
                          value={slide.title}
                          onChange={(e) => updateSlide(slide.id, { title: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        Subtitle
                      </label>
                      <textarea
                        rows={2}
                        value={slide.subtitle}
                        onChange={(e) => updateSlide(slide.id, { subtitle: e.target.value })}
                        className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          CTA Button Label
                        </label>
                        <input
                          type="text"
                          value={slide.ctaText}
                          onChange={(e) => updateSlide(slide.id, { ctaText: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          CTA Link
                        </label>
                        <input
                          type="text"
                          value={slide.ctaLink}
                          onChange={(e) => updateSlide(slide.id, { ctaLink: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white font-mono-num"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-4 space-y-2">
                    <div className="aspect-[4/3] rounded-lg overflow-hidden border border-gray-200 bg-gray-900">
                      <img
                        src={slide.image}
                        alt={slide.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <select
                      aria-label={`Studio preset image for slide ${idx + 1}`}
                      value={
                        STUDIO_GALLERY_OPTIONS.some((o) => o.url === slide.image)
                          ? slide.image
                          : ''
                      }
                      onChange={(e) => {
                        if (e.target.value) updateSlide(slide.id, { image: e.target.value });
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white"
                    >
                      <option value="">Choose studio photo...</option>
                      {STUDIO_GALLERY_OPTIONS.map((opt) => (
                        <option key={opt.url} value={opt.url}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-gray-300 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5 text-[#4F46E5]" />
                      <span>
                        {uploadingSlideId === slide.id ? 'Uploading...' : 'Upload Custom Image'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => void handleSlideImageUpload(slide.id, e)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'vibe-trending' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Shop by Vibe Carousel Settings */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900">
                Shop by Vibe Carousel
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={vibeCfg.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      shopByVibeSection: { ...vibeCfg, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Section Title</label>
              <input
                type="text"
                value={vibeCfg.title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    shopByVibeSection: { ...vibeCfg, title: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Section Subtitle
              </label>
              <textarea
                rows={2}
                value={vibeCfg.subtitle}
                onChange={(e) =>
                  setForm({
                    ...form,
                    shopByVibeSection: { ...vibeCfg, subtitle: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={vibeCfg.autoplay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      shopByVibeSection: { ...vibeCfg, autoplay: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Auto-Move Carousel</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700">
                <span>Step Speed (sec):</span>
                <input
                  type="number"
                  min="2"
                  max="15"
                  step="0.5"
                  value={Math.round((vibeCfg.intervalMs / 1000) * 10) / 10}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      shopByVibeSection: {
                        ...vibeCfg,
                        intervalMs: Math.max(2000, Math.round(Number(e.target.value) * 1000)),
                      },
                    })
                  }
                  className="w-20 px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg font-mono-num"
                />
              </label>
            </div>
            <p className="text-[11px] text-gray-500">
              Tip: Add, hide, or edit individual vibe cards under the Categories tab in the Admin sidebar.
            </p>
          </div>

          {/* Trending Now Settings */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900">
                Trending Now Collection
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={trendingCfg.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      trendingSection: { ...trendingCfg, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Section Title</label>
              <input
                type="text"
                value={trendingCfg.title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    trendingSection: { ...trendingCfg, title: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Section Subtitle
              </label>
              <textarea
                rows={2}
                value={trendingCfg.subtitle}
                onChange={(e) =>
                  setForm({
                    ...form,
                    trendingSection: { ...trendingCfg, subtitle: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Product Cards (3-12)
                </label>
                <input
                  type="number"
                  min="3"
                  max="12"
                  value={trendingCfg.maxItems}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      trendingSection: {
                        ...trendingCfg,
                        maxItems: Math.max(3, Math.min(12, Math.floor(Number(e.target.value) || 6))),
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Sort Mode</label>
                <select
                  value={trendingCfg.sortBy}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      trendingSection: {
                        ...trendingCfg,
                        sortBy: e.target.value as 'best-selling' | 'featured' | 'newest',
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                >
                  <option value="best-selling">Best Selling</option>
                  <option value="featured">Featured Badges First</option>
                  <option value="newest">Newest Arrivals</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'reviews' && (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
            <div>
              <h3 className="font-display text-base font-bold text-gray-900">
                Customer Media Reviews Carousel
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Displays verified customer images and videos (hard cap of 10 cards maximum).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
              <input
                type="checkbox"
                checked={reviewsCfg.enabled}
                onChange={(e) =>
                  setForm({
                    ...form,
                    reviewsSection: { ...reviewsCfg, enabled: e.target.checked },
                  })
                }
                className="accent-[#4F46E5]"
              />
              <span>Enabled</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Section Title</label>
              <input
                type="text"
                value={reviewsCfg.title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    reviewsSection: { ...reviewsCfg, title: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>
            <div>
              <label
                htmlFor="cms-reviews-max-cards"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Max Carousel Cards (1–10)
              </label>
              <input
                id="cms-reviews-max-cards"
                type="number"
                min="1"
                max="10"
                value={reviewsCfg.maxCards}
                onChange={(e) =>
                  setForm({
                    ...form,
                    reviewsSection: {
                      ...reviewsCfg,
                      maxCards: clampShowcaseMaxCards(Number(e.target.value)),
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
              />
            </div>
            <div className="flex items-end gap-4 pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={reviewsCfg.autoplay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      reviewsSection: { ...reviewsCfg, autoplay: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Auto-Move Carousel</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Section Subtitle</label>
            <input
              type="text"
              value={reviewsCfg.subtitle}
              onChange={(e) =>
                setForm({
                  ...form,
                  reviewsSection: { ...reviewsCfg, subtitle: e.target.value },
                })
              }
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-900">
                Select Reviews to Add / Remove in Carousel
              </h4>
              <span className="text-xs font-mono-num text-gray-500">
                {reviewsCfg.featuredReviewIds.length} pinned · displaying up to {reviewsCfg.maxCards}{' '}
                / 10
              </span>
            </div>

            {approvedReviews.length === 0 ? (
              <p className="text-xs text-gray-500">No approved customer reviews yet.</p>
            ) : (
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {approvedReviews.map((rev) => {
                  const media = getReviewMediaItems(rev);
                  const first = media[0];
                  const prod = productMap.get(rev.productId);
                  const inCarousel = reviewsCfg.featuredReviewIds.includes(rev.id);

                  return (
                    <div
                      key={rev.id}
                      className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {first ? (
                          first.type === 'video' ? (
                            <div className="w-14 h-12 rounded-lg bg-gray-900 text-white flex items-center justify-center shrink-0">
                              <Film className="w-4 h-4" />
                            </div>
                          ) : (
                            <img
                              src={first.url}
                              alt={rev.authorName}
                              referrerPolicy="no-referrer"
                              className="w-14 h-12 rounded-lg object-cover border border-gray-200 shrink-0"
                            />
                          )
                        ) : (
                          <div className="w-14 h-12 rounded-lg bg-gray-100 text-gray-400 flex items-center justify-center text-[10px] font-medium shrink-0">
                            Text
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-gray-900">{rev.authorName}</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-600 font-mono-num">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              {rev.rating}.0
                            </span>
                            {prod && (
                              <span className="text-gray-500 truncate">· {prod.title}</span>
                            )}
                          </div>
                          <p className="text-xs text-gray-600 truncate max-w-xl mt-0.5">
                            {rev.comment}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleFeaturedReview(rev.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          inCarousel
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {inCarousel ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>In Carousel (Remove)</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Carousel</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'history-trust' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Recently Viewed Section Settings */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900">
                Recently Viewed Section
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={recentCfg.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recentlyViewedSection: { ...recentCfg, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Section Title</label>
              <input
                type="text"
                value={recentCfg.title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    recentlyViewedSection: { ...recentCfg, title: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Section Subtitle
              </label>
              <input
                type="text"
                value={recentCfg.subtitle}
                onChange={(e) =>
                  setForm({
                    ...form,
                    recentlyViewedSection: { ...recentCfg, subtitle: e.target.value },
                  })
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-800">
                <input
                  type="checkbox"
                  checked={recentCfg.showOnHome}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recentlyViewedSection: { ...recentCfg, showOnHome: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Show on Home</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-800">
                <input
                  type="checkbox"
                  checked={recentCfg.showOnPdp}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recentlyViewedSection: { ...recentCfg, showOnPdp: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Show on PDPs</span>
              </label>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Max Cards (2–8)
                </label>
                <input
                  type="number"
                  min="2"
                  max="8"
                  value={recentCfg.maxItems}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recentlyViewedSection: {
                        ...recentCfg,
                        maxItems: Math.max(
                          2,
                          Math.min(8, Math.floor(Number(e.target.value) || 4)),
                        ),
                      },
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
          </div>

          {/* Trust & Guarantees Bar */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900">
                Trust & Guarantees Bar
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={trustCfg.enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      trustBarSection: { ...trustCfg, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#4F46E5]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div className="space-y-3">
              {trustCfg.items.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="p-3 rounded-lg border border-gray-200 bg-gray-50/40 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-gray-500">
                      Highlight #{idx + 1}
                    </span>
                    {trustCfg.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            trustBarSection: {
                              ...trustCfg,
                              items: trustCfg.items.filter((_, i) => i !== idx),
                            },
                          })
                        }
                        className="text-[11px] text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trustBarSection: {
                          ...trustCfg,
                          items: trustCfg.items.map((it, i) =>
                            i === idx ? { ...it, title: e.target.value } : it,
                          ),
                        },
                      })
                    }
                    placeholder="Title"
                    className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trustBarSection: {
                          ...trustCfg,
                          items: trustCfg.items.map((it, i) =>
                            i === idx ? { ...it, description: e.target.value } : it,
                          ),
                        },
                      })
                    }
                    placeholder="Description"
                    className="w-full px-3 py-1.5 text-xs border border-gray-300 rounded-lg bg-white"
                  />
                </div>
              ))}
              {trustCfg.items.length < 4 && (
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      trustBarSection: {
                        ...trustCfg,
                        items: [
                          ...trustCfg.items,
                          {
                            id: `trust-${Date.now()}`,
                            title: 'Dedicated Studio Support',
                            description: 'Direct assistance 7 days a week for setup questions.',
                          },
                        ],
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Guarantee Item</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
