export type UserRole = 'CUSTOMER' | 'ADMIN';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverImage: string;
  seoDescription: string;
  featured: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVariant {
  id: string;
  name: string; // e.g., "RGB Nebula / USB-C"
  colorOption: string;
  plugOption: string;
  sku: string;
  price: number;
  stock: number;
}

export interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  specs: string[];
  dimensions: string;
  categoryId: string;
  tags: string[];
  basePrice: number;
  compareAtPrice?: number;
  costPerItem: number;
  sku: string;
  stock: number;
  images: string[];
  variants: ProductVariant[];
  status: 'active' | 'draft';
  rating: number;
  reviewCount: number;
  salesCount: number;
  badge?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Review {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  photoUrl?: string;
  verifiedPurchase: boolean;
  status: 'pending' | 'approved' | 'hidden';
  createdAt: string;
}

export interface OrderItem {
  productId: string;
  variantId?: string;
  variantName?: string;
  title: string;
  sku: string;
  price: number;
  quantity: number;
  image: string;
}

export type FulfillmentStatus = 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
export type PaymentMethod = 'ONLINE' | 'COD';
export type PaymentStatus = 'PAID' | 'PENDING' | 'REFUNDED' | 'PARTIAL_REFUND';
export type ShippingMethod = 'STANDARD' | 'EXPRESS';

export interface OrderShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  customerEmail: string;
  customerName: string;
  shippingAddress: OrderShippingAddress;
  shippingMethod: ShippingMethod;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  trackingCarrier?: string;
  trackingNumber?: string;
  couponCode?: string;
  subtotal: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  total: number;
  refundedAmount: number;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minOrderValue: number;
  usageLimit: number;
  usedCount: number;
  expiresAt?: string;
  active: boolean;
  createdAt: string;
}

export interface StoreSettings {
  announcementText: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImage: string;
  heroCtaText: string;
  heroCtaLink: string;
  shippingRate: number;
  freeShippingThreshold: number;
  taxRate: number;
  contactEmail: string;
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  variantId?: string;
  quantity: number;
}

export type SortOption = 'featured' | 'best-selling' | 'price-asc' | 'price-desc' | 'newest';

export interface ProductFilterState {
  search: string;
  categorySlug: string;
  maxPrice: number;
  inStockOnly: boolean;
  minRating: number;
  tags: string[];
  sort: SortOption;
}

export interface CheckoutPayload {
  customerEmail: string;
  customerName: string;
  shippingAddress: OrderShippingAddress;
  shippingMethod: ShippingMethod;
  paymentMethod: PaymentMethod;
  couponCode?: string;
  items: CartItem[];
}

export interface CustomerSummary {
  uid: string;
  email: string;
  displayName: string;
  totalOrders: number;
  lifetimeSpend: number;
  joinedAt: string;
}

export interface AnalyticsSummary {
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  totalCustomers: number;
  lowStockProducts: Product[];
  revenueSeries: { label: string; revenue: number; orders: number }[];
  ordersByStatus: { status: string; count: number }[];
  topSellingProducts: { id: string; title: string; sales: number; revenue: number }[];
}
