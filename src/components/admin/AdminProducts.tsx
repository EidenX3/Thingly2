import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  ImagePlus,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateProfitMargin,
  computeTotalStock,
  DEFAULT_TAG_RULES,
  formatCurrency,
  getMediaDisplayLabel,
  isSafeProductImageSource,
  normalizeTagRules,
  resolveProductBadge,
  slugify,
} from '../../lib/catalog-utils.ts';
import { renameUploadedProductMedia, uploadProductImageFiles } from '../../lib/image-upload.ts';
import type {
  Category,
  Product,
  ProductVariant,
  StoreSettings,
  TagRulesSettings,
} from '../../lib/types.ts';
import { ProductVisual } from '../ProductVisual.tsx';

interface AdminProductsProps {
  products: Product[];
  categories: Category[];
  settings?: StoreSettings | null;
  authToken: string | null;
  onChanged: () => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminProducts({
  products,
  categories,
  settings,
  authToken,
  onChanged,
  toast,
}: AdminProductsProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Tag rules panel states
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tagRulesDraft, setTagRulesDraft] = useState<TagRulesSettings>(() =>
    normalizeTagRules(settings?.tagRules, DEFAULT_TAG_RULES),
  );
  const [newPresetTag, setNewPresetTag] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');

  useEffect(() => {
    setTagRulesDraft(normalizeTagRules(settings?.tagRules, DEFAULT_TAG_RULES));
  }, [settings?.tagRules]);

  // Form states
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [productTags, setProductTags] = useState<string[]>([]);
  const [newProductTagInput, setNewProductTagInput] = useState('');
  const [badgeMode, setBadgeMode] = useState<'auto' | 'manual' | 'none'>('auto');
  const [manualBadge, setManualBadge] = useState('');
  const [basePrice, setBasePrice] = useState(79);
  const [compareAtPrice, setCompareAtPrice] = useState<string>('');
  const [costPerItem, setCostPerItem] = useState(25);
  const [sku, setSku] = useState('');
  const [stock, setStock] = useState(10);
  const [preorder, setPreorder] = useState(false);
  const [status, setStatus] = useState<'active' | 'draft'>('active');
  const [images, setImages] = useState<string[]>([]);
  const [imageNames, setImageNames] = useState<Record<string, string>>({});
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadStemInput, setUploadStemInput] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [renamingIdx, setRenamingIdx] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [variants, setVariants] = useState<ProductVariant[]>([]);

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setSlug('');
    setDescription('');
    setCategoryId(categories[0]?.id || '');
    setProductTags(['Giftable']);
    setNewProductTagInput('');
    setBadgeMode('auto');
    setPreorder(false);
    setManualBadge('');
    setBasePrice(65);
    setCompareAtPrice('');
    setCostPerItem(22);
    setSku(`TH-OBJ-${Math.floor(100 + Math.random() * 900)}`);
    setStock(15);
    setStatus('active');
    setImages(['/products/product_sunset_lamp_1797063300076.jpg']);
    setImageNames({});
    setNewImageUrl('');
    setUploadStemInput('');
    setRenamingIdx(null);
    setRenameDraft('');
    setVariants([]);
    setModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditing(product);
    setTitle(product.title);
    setSlug(product.slug);
    setDescription(product.description);
    setCategoryId(product.categoryId);
    setProductTags([...product.tags]);
    setNewProductTagInput('');
    const inferredMode: 'auto' | 'manual' | 'none' =
      product.badgeMode ??
      (product.badge && product.badge !== 'Trending' && product.badge !== 'Viral' ? 'manual' : 'auto');
    setBadgeMode(inferredMode);
    setManualBadge(product.badge || '');
    setBasePrice(product.basePrice);
    setCompareAtPrice(product.compareAtPrice ? String(product.compareAtPrice) : '');
    setCostPerItem(product.costPerItem);
    setSku(product.sku);
    setStock(product.stock);
    setPreorder(Boolean(product.preorder));
    setStatus(product.status);
    setImages([...product.images]);
    setImageNames({ ...(product.imageNames || {}) });
    setNewImageUrl('');
    setUploadStemInput('');
    setRenamingIdx(null);
    setRenameDraft('');
    setVariants(product.variants.map((v) => ({ ...v })));
    setModalOpen(true);
  };

  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

  const toggleProductTag = (tag: string) => {
    const cleaned = tag.trim().slice(0, 40);
    if (!cleaned) return;
    setProductTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === cleaned.toLowerCase());
      return exists ? prev.filter((t) => t.toLowerCase() !== cleaned.toLowerCase()) : [...prev, cleaned];
    });
  };

  const addCustomTagToProduct = () => {
    const cleaned = newProductTagInput.trim().slice(0, 40);
    if (!cleaned) return;
    setProductTags((prev) =>
      prev.some((t) => t.toLowerCase() === cleaned.toLowerCase()) ? prev : [...prev, cleaned],
    );
    setNewProductTagInput('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedStock = computeTotalStock(Number(stock), variants);
    const cleanedImageNames: Record<string, string> = {};
    for (const url of images) {
      const custom = imageNames[url]?.trim();
      if (custom) cleanedImageNames[url] = custom;
    }
    const payload = {
      title,
      slug: slug || slugify(title),
      description,
      categoryId,
      tags: productTags,
      badgeMode,
      badge: badgeMode === 'manual' ? manualBadge.trim() || undefined : badgeMode === 'none' ? undefined : editing?.badge,
      basePrice: Number(basePrice),
      compareAtPrice: compareAtPrice ? Number(compareAtPrice) : undefined,
      costPerItem: Number(costPerItem),
      sku,
      stock: resolvedStock,
      preorder,
      status,
      images,
      imageNames: Object.keys(cleanedImageNames).length > 0 ? cleanedImageNames : undefined,
      variants,
    };

    const url = editing ? `/api/admin/products/${editing.id}` : '/api/admin/products';
    const method = editing ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Could not save product.', 'error');
      return;
    }
    setModalOpen(false);
    await onChanged();
    toast(editing ? 'Product updated.' : 'Product created.');
  };

  const handleQuickStockAdjust = async (product: Product, delta: number) => {
    const currentTotal = computeTotalStock(product.stock, product.variants);
    const nextStock = Math.max(0, currentTotal + delta);
    setStockBusyId(product.id);
    try {
      const res = await fetch(`/api/admin/products/${product.id}/stock`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ stock: nextStock }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not update stock.', 'error');
        return;
      }
      await onChanged();
      toast(`${product.title} stock set to ${data.product.stock}.`);
    } finally {
      setStockBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/admin/products/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      await onChanged();
      toast('Product deleted.');
    }
  };

  const handleBulkAction = async (
    action:
      | 'active'
      | 'draft'
      | 'delete'
      | 'badge-auto'
      | 'badge-trending'
      | 'badge-viral'
      | 'badge-limited'
      | 'badge-none'
      | 'add-tag'
      | 'remove-tag',
    tag?: string,
  ) => {
    if (selectedIds.length === 0) return;
    const res = await fetch('/api/admin/products/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ ids: selectedIds, action, tag }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setSelectedIds([]);
      setBulkTagInput('');
      await onChanged();
      toast(tag ? `Applied tag "${tag}" to selected products.` : `Updated selected products.`);
    } else {
      toast(data.error || 'Bulk action failed.', 'error');
    }
  };

  const handleSaveTagRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      const res = await fetch('/api/admin/tag-rules', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(tagRulesDraft),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || 'Could not save tag rules.', 'error');
        return;
      }
      await onChanged();
      toast('Automatic Trending & Viral thresholds updated.');
    } finally {
      setSavingRules(false);
    }
  };

  const addPresetTagToLibrary = () => {
    const cleaned = newPresetTag.trim().slice(0, 40);
    if (!cleaned) return;
    if (tagRulesDraft.customTagPresets.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setNewPresetTag('');
      return;
    }
    setTagRulesDraft((prev) => ({
      ...prev,
      customTagPresets: [...prev.customTagPresets, cleaned],
    }));
    setNewPresetTag('');
  };

  const filtered = products.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return p.title.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
  });

  const margin = calculateProfitMargin(basePrice, costPerItem);

  const moveImage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    [next[idx], next[target]] = [next[target], next[idx]];
    setImages(next);
    if (renamingIdx === idx) setRenamingIdx(target);
    else if (renamingIdx === target) setRenamingIdx(idx);
  };

  const handleAddMediaUrl = () => {
    const trimmed = newImageUrl.trim();
    if (!trimmed) return;
    const persistable =
      /^https:\/\//i.test(trimmed) ||
      /^\/products\/[a-z0-9._/-]+$/i.test(trimmed) && !trimmed.includes('..') ||
      /^svg:[a-z0-9-]+$/i.test(trimmed);
    if (!isSafeProductImageSource(trimmed) || !persistable) {
      toast('Use an HTTPS image URL, a Thingly product image, or a studio graphic.', 'error');
      return;
    }
    if (images.includes(trimmed)) {
      toast('This image is already in the gallery.', 'info');
      return;
    }
    setImages((prev) => [...prev, trimmed]);
    setNewImageUrl('');
  };

  const handleUploadProductFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (!authToken) {
      toast('Sign in as an admin to upload product images.', 'error');
      return;
    }
    setUploadingMedia(true);
    try {
      const results = await uploadProductImageFiles(
        files,
        authToken,
        uploadStemInput.trim() || undefined,
      );
      if (results.length > 0) {
        const uploadedUrls = results.map((r) => r.url);
        setImages((prev) => [...prev, ...uploadedUrls.filter((u) => !prev.includes(u))]);
        setUploadStemInput('');
        toast(
          results.length === 1
            ? `Uploaded ${results[0].fileName}`
            : `Uploaded ${results.length} product images.`,
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not upload product image.', 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const startRenamingImage = (idx: number, img: string) => {
    setRenamingIdx(idx);
    if (/^https:\/\//i.test(img)) {
      const base = img.split('/').pop() || '';
      const stem = base.replace(/\.(png|jpe?g|webp|gif)$/i, '');
      setRenameDraft(stem);
    } else {
      setRenameDraft(getMediaDisplayLabel(img, imageNames));
    }
  };

  const confirmRenameImage = async (idx: number) => {
    const img = images[idx];
    const trimmed = renameDraft.trim();
    if (!img || !trimmed) {
      toast('Enter a file or display name.', 'error');
      return;
    }

    if (authToken && editing && editing.images.includes(img)) {
      setRenamingBusy(true);
      try {
        const result = await renameUploadedProductMedia(img, trimmed, authToken);
        const { oldUrl, newUrl, fileName } = result;
        setImages((prev) => prev.map((u, i) => (i === idx || u === oldUrl ? newUrl : u)));
        setImageNames((prev) => {
          const next = { ...prev };
          if (oldUrl !== newUrl) delete next[oldUrl];
          next[newUrl] = fileName;
          return next;
        });
        setVariants((prev) =>
          prev.map((v) => (v.imageUrl === oldUrl ? { ...v, imageUrl: newUrl } : v)),
        );
        setRenamingIdx(null);
        setRenameDraft('');
        if (editing && oldUrl !== newUrl) {
          await onChanged();
        }
        toast(oldUrl !== newUrl ? `Renamed file to ${fileName}.` : 'Updated image label.');
        return;
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Could not update the media display name.',
          'error',
        );
        return;
      } finally {
        setRenamingBusy(false);
      }
    }

    setImageNames((prev) => ({ ...prev, [img]: trimmed }));
    setRenamingIdx(null);
    setRenameDraft('');
    toast('Updated image label.');
  };

  const removeImageAt = (idx: number) => {
    const removedUrl = images[idx];
    const nextImages = images.filter((_, i) => i !== idx);
    setImages(nextImages);
    if (renamingIdx === idx) {
      setRenamingIdx(null);
      setRenameDraft('');
    }
    if (removedUrl && !nextImages.includes(removedUrl)) {
      setImageNames((prev) => {
        const next = { ...prev };
        delete next[removedUrl];
        return next;
      });
      setVariants((prev) =>
        prev.map((v) => (v.imageUrl === removedUrl ? { ...v, imageUrl: undefined } : v)),
      );
    }
  };

  const addVariantRow = () => {
    setVariants((prev) => [
      ...prev,
      {
        id: `var-${Date.now()}`,
        name: 'Warm White / USB-C',
        colorOption: 'Warm White',
        plugOption: 'USB-C',
        sku: `${sku || 'TH'}-V${prev.length + 1}`,
        price: Number(basePrice),
        stock: 10,
        imageUrl: images[0],
      },
    ]);
  };

  const activePresetOptions = Array.from(
    new Set([
      'Trending',
      'Viral',
      'Limited Run',
      ...tagRulesDraft.customTagPresets,
      ...productTags,
    ]),
  );

  const previewAutoBadge = resolveProductBadge(
    {
      salesCount: editing?.salesCount ?? 0,
      badgeMode: 'auto',
      badge: editing?.badge,
    },
    tagRulesDraft,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter products by title or SKU..."
            aria-label="Filter admin products"
            className="w-full max-w-sm px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-lg"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setRulesOpen((o) => !o)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-semibold transition-colors ${
              rulesOpen
                ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5]'
                : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>Tags & Auto-Rules</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* Automatic Trending/Viral Rules & Custom Tag Library */}
      {rulesOpen && (
        <form
          onSubmit={handleSaveTagRules}
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-gray-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#4F46E5]" />
                <span>Automatic Trending & Viral Rules + Custom Tag Library</span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Products set to Auto mode update automatically between Trending and Viral as customer orders increase or cancel.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800 cursor-pointer">
              <input
                type="checkbox"
                checked={tagRulesDraft.autoBadgesEnabled}
                onChange={(e) =>
                  setTagRulesDraft((prev) => ({
                    ...prev,
                    autoBadgesEnabled: e.target.checked,
                  }))
                }
                className="accent-[#4F46E5]"
              />
              <span>Enable Auto Trending / Viral</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Trending Min Orders
              </label>
              <input
                type="number"
                min={1}
                value={tagRulesDraft.trendingMinOrders}
                onChange={(e) =>
                  setTagRulesDraft((prev) => ({
                    ...prev,
                    trendingMinOrders: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                  }))
                }
                aria-label="Trending minimum orders threshold"
                className="w-full min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Viral Min Orders
              </label>
              <input
                type="number"
                min={1}
                value={tagRulesDraft.viralMinOrders}
                onChange={(e) =>
                  setTagRulesDraft((prev) => ({
                    ...prev,
                    viralMinOrders: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                  }))
                }
                aria-label="Viral minimum orders threshold"
                className="w-full min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
              />
            </div>

            <div className="md:col-span-6 space-y-2">
              <label className="block text-xs font-medium text-gray-700">
                Custom Tag Library (available across products & bulk actions)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPresetTag}
                  onChange={(e) => setNewPresetTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addPresetTagToLibrary();
                    }
                  }}
                  placeholder="Add custom tag (e.g. Studio Pick, Gift Boxed)"
                  aria-label="New preset tag"
                  className="flex-1 min-w-0 px-3 py-2 text-xs border border-gray-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={addPresetTagToLibrary}
                  className="px-3 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold shrink-0"
                >
                  Add Preset
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tagRulesDraft.customTagPresets.map((preset) => (
                  <span
                    key={preset}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 bg-gray-50 text-[11px] font-medium text-gray-800"
                  >
                    <span>{preset}</span>
                    {!['Trending', 'Viral', 'Limited Run'].includes(preset) && (
                      <button
                        type="button"
                        aria-label={`Remove preset ${preset}`}
                        onClick={() =>
                          setTagRulesDraft((prev) => ({
                            ...prev,
                            customTagPresets: prev.customTagPresets.filter((t) => t !== preset),
                          }))
                        }
                        className="text-gray-400 hover:text-red-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-gray-100">
            <span className="text-xs text-gray-500">
              Auto products: Trending at ≥{tagRulesDraft.trendingMinOrders} orders · Viral at ≥
              {Math.max(tagRulesDraft.trendingMinOrders, tagRulesDraft.viralMinOrders)} orders.
            </span>
            <button
              type="submit"
              disabled={savingRules}
              className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingRules ? 'Applying Rules...' : 'Save Tag Rules'}
            </button>
          </div>
        </form>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-indigo-950 mr-1">
              {selectedIds.length} selected:
            </span>
            <button
              type="button"
              onClick={() => void handleBulkAction('badge-auto')}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
            >
              Auto (Orders)
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('badge-trending')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
            >
              Set Trending
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('badge-viral')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
            >
              Set Viral
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('badge-limited')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
            >
              Set Limited Run
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('badge-none')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-600 hover:bg-gray-50"
            >
              Clear Badge
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                placeholder="Custom tag..."
                aria-label="Bulk custom tag"
                className="w-32 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
              />
              <button
                type="button"
                disabled={!bulkTagInput.trim()}
                onClick={() => void handleBulkAction('add-tag', bulkTagInput.trim())}
                className="px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold disabled:opacity-40"
              >
                Add Tag
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleBulkAction('active')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold hover:bg-gray-50"
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('draft')}
              className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold hover:bg-gray-50"
            >
              Draft
            </button>
            <button
              type="button"
              onClick={() => void handleBulkAction('delete')}
              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all products"
                    checked={selectedIds.length === filtered.length && filtered.length > 0}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((p) => p.id) : [])
                    }
                  />
                </th>
                <th className="p-3 font-medium">Product</th>
                <th className="p-3 font-medium">SKU</th>
                <th className="p-3 font-medium">Badge & Tags</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium text-right">Stock</th>
                <th className="p-3 font-medium text-right">Price</th>
                <th className="p-3 font-medium text-right">Margin</th>
                <th className="p-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((p) => {
                const cat = categories.find((c) => c.id === p.categoryId);
                const pm = calculateProfitMargin(p.basePrice, p.costPerItem);
                const totalStock = computeTotalStock(p.stock, p.variants);
                const busy = stockBusyId === p.id;
                const resolvedBadge = resolveProductBadge(p, settings);
                const rowMode =
                  p.badgeMode ??
                  (p.badge && p.badge !== 'Trending' && p.badge !== 'Viral' ? 'manual' : 'auto');
                return (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.title}`}
                        checked={selectedIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                          )
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-md bg-gray-100 overflow-hidden shrink-0">
                          <ProductVisual src={p.images[0]} alt={p.title} className="w-full h-full" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-gray-900 truncate max-w-[200px]">
                            {p.title}
                          </div>
                          <div className="text-xs text-gray-500">
                            {cat?.name} · {p.salesCount} orders
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 font-mono-num text-xs text-gray-600">{p.sku}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1 max-w-[210px]">
                        {p.preorder && <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Preorder</span>}
                        {resolvedBadge && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                              resolvedBadge === 'Viral'
                                ? 'bg-[#FF6B6B] text-white'
                                : resolvedBadge === 'Trending'
                                  ? 'bg-[#4F46E5] text-white'
                                  : resolvedBadge === 'Low Stock'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-gray-900 text-white'
                            }`}
                          >
                            <span>{resolvedBadge}</span>
                            {rowMode === 'auto' && <span className="opacity-80">·Auto</span>}
                          </span>
                        )}
                        {p.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded border border-gray-200 bg-gray-50 text-[10px] font-medium text-gray-700"
                          >
                            {tag}
                          </span>
                        ))}
                        {p.tags.length > 3 && (
                          <span className="text-[10px] text-gray-500">+{p.tags.length - 3}</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-xs font-semibold">
                      <span className={p.status === 'active' ? 'text-emerald-700' : 'text-gray-500'}>
                        {p.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono-num">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy || totalStock <= 0}
                          onClick={() => void handleQuickStockAdjust(p, -1)}
                          aria-label={`Decrease stock for ${p.title}`}
                          className="w-6 h-6 rounded border border-gray-200 bg-white flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span
                          className={`min-w-[2.25rem] text-center font-semibold ${
                            totalStock <= 0
                              ? 'text-red-600'
                              : totalStock <= 6
                                ? 'text-amber-700'
                                : 'text-gray-900'
                          }`}
                        >
                          {totalStock}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleQuickStockAdjust(p, 1)}
                          aria-label={`Increase stock for ${p.title}`}
                          className="w-6 h-6 rounded border border-gray-200 bg-white flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                    <td className="p-3 text-right font-mono-num font-medium text-gray-900">
                      {formatCurrency(p.basePrice)}
                    </td>
                    <td className="p-3 text-right font-mono-num text-xs text-gray-600">
                      {pm}%
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          aria-label={`Edit ${p.title}`}
                          className="p-1.5 rounded text-gray-500 hover:text-gray-900 hover:bg-gray-100"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(p.id)}
                          aria-label={`Delete ${p.title}`}
                          className="p-1.5 rounded text-gray-500 hover:text-red-600 hover:bg-gray-100"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Editor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/45" onClick={() => setModalOpen(false)} />
          <div className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white rounded-xl shadow-2xl border border-gray-200 p-6">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-gray-200">
              <h2 className="font-display text-xl font-bold text-gray-900">
                {editing ? 'Edit Product' : 'Create Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close product editor"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Title *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (!editing) setSlug(slugify(e.target.value));
                    }}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">URL Slug</label>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'draft')}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="active">Active (Visible)</option>
                    <option value="draft">Draft (Hidden)</option>
                  </select>
                </div>
              </div>

              {/* Spotlight Badge & Custom Product Tags */}
              <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div>
                    <label className="block text-xs font-semibold text-gray-900 mb-1">
                      Spotlight Tag Mode
                    </label>
                    <select
                      value={badgeMode}
                      onChange={(e) =>
                        setBadgeMode(e.target.value as 'auto' | 'manual' | 'none')
                      }
                      aria-label="Spotlight tag mode"
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white"
                    >
                      <option value="auto">Automatic (Trending / Viral by orders)</option>
                      <option value="manual">Manual Highlight (Trending, Viral, Limited Run, Custom)</option>
                      <option value="none">None (Hide spotlight tag)</option>
                    </select>
                    {badgeMode === 'auto' && (
                      <p className="mt-1.5 text-[11px] text-gray-600">
                        {editing ? `${editing.salesCount} orders · ` : '0 orders · '}
                        Resolves to:{' '}
                        <span className="font-semibold text-gray-900">
                          {previewAutoBadge || 'No auto badge yet'}
                        </span>
                      </p>
                    )}
                  </div>

                  {badgeMode === 'manual' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-900 mb-1">
                        Manual Spotlight Tag
                      </label>
                      <input
                        type="text"
                        value={manualBadge}
                        onChange={(e) => setManualBadge(e.target.value)}
                        placeholder="e.g. Limited Run or Studio Pick"
                        aria-label="Manual spotlight tag"
                        className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {['Trending', 'Viral', 'Limited Run', 'Low Stock'].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setManualBadge(opt)}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                              manualBadge === opt
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-gray-200 pt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-gray-900">
                      Product Custom Tags (filterable in catalog & displayed on product page)
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {productTags.length === 0 ? (
                      <span className="text-[11px] text-gray-500">No tags assigned yet.</span>
                    ) : (
                      productTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gray-900 text-white text-xs font-medium"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            aria-label={`Remove tag ${tag}`}
                            onClick={() => toggleProductTag(tag)}
                            className="text-gray-300 hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newProductTagInput}
                      onChange={(e) => setNewProductTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTagToProduct();
                        }
                      }}
                      placeholder="Add customized tag for this product..."
                      aria-label="Custom product tag input"
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={addCustomTagToProduct}
                      className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold shrink-0"
                    >
                      Add Tag
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-gray-500 mr-1">Quick toggles:</span>
                    {activePresetOptions.map((preset) => {
                      const active = productTags.some(
                        (t) => t.toLowerCase() === preset.toLowerCase(),
                      );
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => toggleProductTag(preset)}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            active
                              ? 'bg-indigo-50 text-[#4F46E5] border-indigo-300'
                              : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          {active ? `✓ ${preset}` : `+ ${preset}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Base Price</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={basePrice}
                    onChange={(e) => setBasePrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Compare At</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={compareAtPrice}
                    onChange={(e) => setCompareAtPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Cost ({margin}% margin)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={costPerItem}
                    onChange={(e) => setCostPerItem(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">SKU</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    {preorder ? (variants.length ? 'Total preorder slots (variants)' : 'Preorder slots') : (variants.length ? 'Total stock (variants)' : 'Stock')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    readOnly={variants.length > 0}
                    value={variants.length > 0 ? computeTotalStock(stock, variants) : stock}
                    onChange={(e) => setStock(Number(e.target.value))}
                    className={`w-full px-3 py-2 text-sm border rounded-lg font-mono-num ${
                      variants.length > 0
                        ? 'border-gray-200 bg-gray-50 text-gray-600'
                        : 'border-gray-300'
                    }`}
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
                <input type="checkbox" checked={preorder} onChange={event => setPreorder(event.target.checked)}
                  className="mt-1 accent-indigo-600" />
                <span>
                  <span className="block font-semibold text-gray-900">Sell as preorder</span>
                  <span className="block text-xs text-gray-600">Customers will see a Preorder tag and confirm later dispatch at checkout. Enter the number of units customers can preorder using the stock field for this product or each variant. Zero closes preorders.</span>
                </span>
              </label>
              {/* Product Media Gallery */}
              <div className="border-t border-gray-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-gray-900">
                    Product Media Gallery (Add via URL or Direct File Upload)
                  </div>
                  <span className="text-[11px] text-gray-500">
                    #1 is primary photo · #2 is hover swap
                  </span>
                </div>

                {/* Add by URL */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMediaUrl();
                      }
                    }}
                    placeholder="Paste an HTTPS image URL or /products/... path"
                    aria-label="New product image URL"
                    className="flex-1 px-3 py-1.5 text-xs border border-gray-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleAddMediaUrl}
                    className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-medium shrink-0"
                  >
                    Add URL
                  </button>
                </div>

                {/* Direct File Upload */}
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-gray-50 border border-dashed border-gray-300">
                  <input
                    type="text"
                    value={uploadStemInput}
                    onChange={(e) => setUploadStemInput(e.target.value)}
                    placeholder="Optional image filename (e.g. aurora-lamp-front)"
                    aria-label="Custom filename for upload"
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer shrink-0">
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Upload Image File'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      disabled={uploadingMedia}
                      onChange={(e) => void handleUploadProductFiles(e)}
                      aria-label="Upload product image files"
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  {images.map((img, idx) => {
                    const label = getMediaDisplayLabel(img, imageNames);
                    const isRenaming = renamingIdx === idx;
                    return (
                      <div
                        key={`${img}-${idx}`}
                        className="flex items-center justify-between gap-2.5 p-2 rounded-lg bg-gray-50 border border-gray-200 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-12 h-10 rounded-md bg-white border border-gray-200 overflow-hidden shrink-0">
                            <ProductVisual src={img} alt={label} compact className="w-full h-full" />
                          </div>
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void confirmRenameImage(idx);
                                    } else if (e.key === 'Escape') {
                                      setRenamingIdx(null);
                                    }
                                  }}
                                  aria-label={`Rename image ${idx + 1}`}
                                  className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-[#4F46E5] rounded"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  disabled={renamingBusy}
                                  onClick={() => void confirmRenameImage(idx)}
                                  aria-label="Save image name"
                                  className="px-2 py-1 rounded bg-[#4F46E5] text-white font-medium inline-flex items-center gap-1"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Save</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingIdx(null)}
                                  aria-label="Cancel rename"
                                  className="px-2 py-1 rounded border border-gray-300 bg-white text-gray-700"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 font-semibold">
                                    #{idx + 1}
                                  </span>
                                  <span className="font-semibold text-gray-900 truncate">{label}</span>
                                </div>
                                <div className="truncate font-mono-num text-[11px] text-gray-500 mt-0.5">
                                  {img}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!isRenaming && (
                            <button
                              type="button"
                              onClick={() => startRenamingImage(idx, img)}
                              aria-label={`Rename image ${idx + 1}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Rename</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => moveImage(idx, -1)}
                            aria-label="Move image up"
                            className="p-1 text-gray-500 hover:text-gray-900"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveImage(idx, 1)}
                            aria-label="Move image down"
                            className="p-1 text-gray-500 hover:text-gray-900"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImageAt(idx)}
                            aria-label="Remove image"
                            className="p-1 text-gray-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Variant Builder */}
              <div className="border-t border-gray-200 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-900">
                    Variant Builder & Linked Image
                  </span>
                  <button
                    type="button"
                    onClick={addVariantRow}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline"
                  >
                    + Add Variant
                  </button>
                </div>
                {variants.map((v, idx) => {
                  const previewImg = v.imageUrl || images[0];
                  return (
                    <div
                      key={v.id}
                      className="p-2.5 rounded-lg bg-gray-50 border border-gray-200 space-y-2"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-[1.2fr_0.85fr_1.55fr_0.75fr_0.65fr_auto] gap-2 items-center">
                        <input
                          type="text"
                          value={v.colorOption}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = {
                              ...v,
                              colorOption: e.target.value,
                              name: `${e.target.value} / ${v.plugOption}`,
                            };
                            setVariants(next);
                          }}
                          placeholder="Color"
                          aria-label={`Variant ${idx + 1} color`}
                          className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                        />
                        <input
                          type="text"
                          value={v.plugOption}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = {
                              ...v,
                              plugOption: e.target.value,
                              name: `${v.colorOption} / ${e.target.value}`,
                            };
                            setVariants(next);
                          }}
                          placeholder="Plug / Option"
                          aria-label={`Variant ${idx + 1} option`}
                          className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                        />
                        <input
                          type="text"
                          value={v.sku}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = { ...v, sku: e.target.value };
                            setVariants(next);
                          }}
                          placeholder="SKU"
                          aria-label={`Variant ${idx + 1} SKU`}
                          className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg font-mono-num"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={v.price}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = { ...v, price: Number(e.target.value) };
                            setVariants(next);
                          }}
                          placeholder="Price"
                          aria-label={`Variant ${idx + 1} price`}
                          className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg font-mono-num"
                        />
                        <input
                          type="number"
                          value={v.stock}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = { ...v, stock: Number(e.target.value) };
                            setVariants(next);
                          }}
                          placeholder={preorder ? 'Preorder slots' : 'Stock'}
                          aria-label={`Variant ${idx + 1} stock`}
                          className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-xs text-red-600 hover:underline text-left sm:text-right font-medium whitespace-nowrap"
                        >
                          Remove
                        </button>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded border border-gray-200 bg-white overflow-hidden shrink-0">
                          {previewImg && (
                            <ProductVisual
                              src={previewImg}
                              alt={v.name}
                              compact
                              className="w-full h-full"
                            />
                          )}
                        </div>
                        <label className="text-[11px] font-medium text-gray-600 shrink-0">
                          Variant Image:
                        </label>
                        <select
                          value={v.imageUrl && images.includes(v.imageUrl) ? v.imageUrl : ''}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = {
                              ...v,
                              imageUrl: e.target.value || undefined,
                            };
                            setVariants(next);
                          }}
                          aria-label={`Variant ${idx + 1} linked image`}
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-lg"
                        >
                          <option value="">Default (First Gallery Image)</option>
                          {images.map((img, i) => (
                            <option key={`${img}-opt-${i}`} value={img}>
                              #{i + 1}: {getMediaDisplayLabel(img, imageNames)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
                >
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
