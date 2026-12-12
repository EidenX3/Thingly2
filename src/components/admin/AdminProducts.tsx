import { useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Minus, Plus, Trash2, X } from 'lucide-react';
import {
  calculateProfitMargin,
  computeTotalStock,
  formatCurrency,
  slugify,
} from '../../lib/catalog-utils.ts';
import type { Category, Product, ProductVariant } from '../../lib/types.ts';
import { ProductVisual } from '../ProductVisual.tsx';

interface AdminProductsProps {
  products: Product[];
  categories: Category[];
  authToken: string | null;
  onChanged: () => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminProducts({
  products,
  categories,
  authToken,
  onChanged,
  toast,
}: AdminProductsProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [tagsText, setTagsText] = useState('');
  const [basePrice, setBasePrice] = useState(79);
  const [compareAtPrice, setCompareAtPrice] = useState<string>('');
  const [costPerItem, setCostPerItem] = useState(25);
  const [sku, setSku] = useState('');
  const [stock, setStock] = useState(10);
  const [status, setStatus] = useState<'active' | 'draft'>('active');
  const [images, setImages] = useState<string[]>([]);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [variants, setVariants] = useState<ProductVariant[]>([]);

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setSlug('');
    setDescription('');
    setCategoryId(categories[0]?.id || '');
    setTagsText('Giftable');
    setBasePrice(65);
    setCompareAtPrice('');
    setCostPerItem(22);
    setSku(`TH-OBJ-${Math.floor(100 + Math.random() * 900)}`);
    setStock(15);
    setStatus('active');
    setImages(['/src/assets/images/product_sunset_lamp_1797063300076.jpg']);
    setVariants([]);
    setModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditing(product);
    setTitle(product.title);
    setSlug(product.slug);
    setDescription(product.description);
    setCategoryId(product.categoryId);
    setTagsText(product.tags.join(', '));
    setBasePrice(product.basePrice);
    setCompareAtPrice(product.compareAtPrice ? String(product.compareAtPrice) : '');
    setCostPerItem(product.costPerItem);
    setSku(product.sku);
    setStock(product.stock);
    setStatus(product.status);
    setImages([...product.images]);
    setVariants([...product.variants]);
    setModalOpen(true);
  };

  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedStock = computeTotalStock(Number(stock), variants);
    const payload = {
      title,
      slug: slug || slugify(title),
      description,
      categoryId,
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      basePrice: Number(basePrice),
      compareAtPrice: compareAtPrice ? Number(compareAtPrice) : undefined,
      costPerItem: Number(costPerItem),
      sku,
      stock: resolvedStock,
      status,
      images,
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

  const handleBulkAction = async (action: 'active' | 'draft' | 'delete') => {
    if (selectedIds.length === 0) return;
    const res = await fetch('/api/admin/products/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ ids: selectedIds, action }),
    });
    if (res.ok) {
      setSelectedIds([]);
      await onChanged();
      toast(`Applied bulk action (${action}).`);
    }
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
      },
    ]);
  };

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
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleBulkAction('active')}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold hover:bg-gray-50"
              >
                Set Active
              </button>
              <button
                type="button"
                onClick={() => void handleBulkAction('draft')}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold hover:bg-gray-50"
              >
                Set Draft
              </button>
              <button
                type="button"
                onClick={() => void handleBulkAction('delete')}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                Delete ({selectedIds.length})
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
      </div>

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
                          <div className="font-semibold text-gray-900 truncate max-w-[220px]">
                            {p.title}
                          </div>
                          <div className="text-xs text-gray-500">
                            {cat?.name}
                            {p.variants.length > 0 ? ` · ${p.variants.length} variants` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 font-mono-num text-xs text-gray-600">{p.sku}</td>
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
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
                    {variants.length > 0 ? 'Total Stock (variants)' : 'Stock'}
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

              {/* Image Ordering */}
              <div className="border-t border-gray-200 pt-4 space-y-2">
                <div className="text-xs font-semibold text-gray-900">
                  Product Media Gallery (Order determines hover swap)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Add image path or URL"
                    className="flex-1 px-3 py-1.5 text-xs border border-gray-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newImageUrl.trim()) return;
                      setImages((prev) => [...prev, newImageUrl.trim()]);
                      setNewImageUrl('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-medium"
                  >
                    Add Image
                  </button>
                </div>
                <div className="space-y-1.5">
                  {images.map((img, idx) => (
                    <div
                      key={`${img}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-xs"
                    >
                      <span className="truncate font-mono-num text-gray-700">{img}</span>
                      <div className="flex items-center gap-1 shrink-0">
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
                          onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove image"
                          className="p-1 text-gray-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Variant Builder */}
              <div className="border-t border-gray-200 pt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-900">Variant Builder</span>
                  <button
                    type="button"
                    onClick={addVariantRow}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline"
                  >
                    + Add Variant
                  </button>
                </div>
                {variants.map((v, idx) => (
                  <div key={v.id} className="grid grid-cols-5 gap-2 items-center">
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
                      className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg"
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
                      placeholder="Plug"
                      className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg"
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
                      className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg font-mono-num"
                    />
                    <input
                      type="number"
                      value={v.stock}
                      onChange={(e) => {
                        const next = [...variants];
                        next[idx] = { ...v, stock: Number(e.target.value) };
                        setVariants(next);
                      }}
                      placeholder="Stock"
                      className="px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg font-mono-num"
                    />
                    <button
                      type="button"
                      onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs text-red-600 hover:underline text-left"
                    >
                      Remove
                    </button>
                  </div>
                ))}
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
