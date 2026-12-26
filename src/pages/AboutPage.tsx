import { SHIPPING_NOTICE } from '../lib/shipping.ts';
import { ArrowRight, Compass, Layers, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductVisual } from '../components/ProductVisual.tsx';

export function AboutPage() {
  const { navigate, settings } = useStore();

  return (
    <main className="studio-story max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24 space-y-12">
      {/* Hero Story */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-gray-200/80 rounded-2xl overflow-hidden">
        <div className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4F46E5] mb-3">
            About Thingly Studio
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-gray-900 leading-tight text-balance">
            Tactile lighting and kinetic objects built to make every room feel intentional.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-gray-600 leading-relaxed">
            Thingly started with a simple frustration: most desk gadgets and mood lamps looked great
            in short clips but felt plasticky in person. We partner directly with industrial
            designers and lighting workshops to curate optical-glass projectors, solid-brass
            pendulums, and sculptural room accents built for everyday living.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              <span>Shop All Objects</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop?category=ambient-lighting')}
              className="px-5 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-900 text-sm font-medium hover:bg-gray-50 transition-colors whitespace-nowrap"
            >
              Explore Ambient Lighting
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 min-h-[280px] lg:min-h-[420px] bg-gray-950">
          <ProductVisual
            src="/src/assets/images/product_kinetic_desk_1797063300064.jpg"
            alt="Thingly kinetic brass pendulum and studio lighting craft"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* Design Pillars */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-gray-200/80 rounded-xl p-6 space-y-3">
          <Sparkles className="w-6 h-6 text-[#4F46E5]" />
          <h2 className="font-display text-lg font-semibold text-gray-900">Calibrated Optics</h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Every sunset, aurora, and galaxy lamp is tested for flicker-free projection, warm-white
            balance, and low-noise motor rotation in quiet bedrooms.
          </p>
        </div>

        <div className="bg-white border border-gray-200/80 rounded-xl p-6 space-y-3">
          <Layers className="w-6 h-6 text-[#4F46E5]" />
          <h2 className="font-display text-lg font-semibold text-gray-900">Honest Materials</h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            We favor borosilicate glass, weighted aluminum bases, machined brass, and matte ceramic
            finishes that anchor your desk instead of sliding across it.
          </p>
        </div>

        <div className="bg-white border border-gray-200/80 rounded-xl p-6 space-y-3">
          <Compass className="w-6 h-6 text-[#4F46E5]" />
          <h2 className="font-display text-lg font-semibold text-gray-900">Small-Batch Drops</h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Rather than stocking thousands of generic SKUs, we maintain a focused catalog where each
            release passes hands-on bench inspection before dispatch.
          </p>
        </div>
      </section>

      {/* Studio Commitments */}
      <section className="bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-10 grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="space-y-4">
          <h2 className="font-display text-2xl font-bold text-gray-900">
            Backed by our 30-Day Studio Trial
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            Lighting only makes sense once you see it against your own walls at dusk. Try any Thingly
            piece in your room for 30 days—if the throw, scale, or warmth isn&apos;t right, our team
            handles exchanges and returns cleanly.
          </p>
          <p className="text-xs text-gray-500 font-mono-num">
            Direct Studio Concierge: {settings.contactEmail}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-1.5">
            <Truck className="w-5 h-5 text-[#4F46E5]" />
            <div className="text-sm font-semibold text-gray-900">24h Insured Dispatch</div>
            <p className="text-xs text-gray-600">
              {SHIPPING_NOTICE}.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-1.5">
            <ShieldCheck className="w-5 h-5 text-[#4F46E5]" />
            <div className="text-sm font-semibold text-gray-900">Protected Checkout</div>
            <p className="text-xs text-gray-600">
              Online Payment and Cash on Delivery options with real-time tracking.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
