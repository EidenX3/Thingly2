export type UserRole = 'CUSTOMER' | 'ADMIN';
export type AccountAuthProvider = 'password' | 'google.com';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  photoURL?: string;
  role: UserRole;
  authProvider?: AccountAuthProvider;
  accountStatus?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  permissions?: string[];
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
  district?: string;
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
  imageUrl?: string;
}

export interface Product {
  preorder?: boolean;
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
  imageNames?: Record<string, string>;
  variants: ProductVariant[];
  status: 'active' | 'draft';
  rating: number;
  reviewCount: number;
  salesCount: number;
  badge?: string;
  badgeMode?: 'auto' | 'manual' | 'none';
  createdAt: string;
  updatedAt: string;
}

export interface ReviewMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
}

export interface Review {
  anonymous?: boolean;
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  photoUrl?: string;
  photos?: string[];
  media?: ReviewMediaItem[];
  featuredOnHome?: boolean;
  verifiedPurchase: boolean;
  status: 'pending' | 'approved' | 'hidden';
  createdAt: string;
}

export interface OrderItem {
  preorder?: boolean;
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
export type PaymentStatus =
  | 'PAID'
  | 'PENDING'
  | 'PENDING_VERIFICATION'
  | 'UNPAID'
  | 'REJECTED'
  | 'REFUNDED'
  | 'PARTIAL_REFUND';
export type ShippingMethod = 'STANDARD' | 'EXPRESS';

export interface OrderShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  district?: string;
  postalCode: string;
  country: string;
}

export interface OrderStatusHistoryItem {
  id: string;
  actorUserId?: string;
  previousFulfillmentStatus?: FulfillmentStatus;
  nextFulfillmentStatus?: FulfillmentStatus;
  previousPaymentStatus?: PaymentStatus;
  nextPaymentStatus?: PaymentStatus;
  note?: string;
  createdAt: string;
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
  bkashNumber?: string;
  bkashTransactionId?: string;
  paymentVerifiedAt?: string;
  paymentVerifiedBy?: string;
  paymentNotes?: string;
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
  statusHistory?: OrderStatusHistoryItem[];
  createdAt: string;
  updatedAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minOrderValue: number;
  maximumDiscount?: number;
  usageLimit: number;
  usedCount: number;
  expiresAt?: string;
  active: boolean;
  createdAt: string;
}

export interface HeroSlide {
  id: string;
  badgeText: string;
  title: string;
  subtitle: string;
  image: string;
  ctaText: string;
  ctaLink: string;
}

export type HomeSectionKey =
  | 'hero'
  | 'shopByVibe'
  | 'trending'
  | 'reviewsCarousel'
  | 'recentlyViewed'
  | 'trustBar';

export interface TrustBarItem {
  id: string;
  title: string;
  description: string;
}

export interface TagRulesSettings {
  autoBadgesEnabled: boolean;
  trendingMinOrders: number;
  viralMinOrders: number;
  customTagPresets: string[];
}

export interface StoreSettings {
  announcementEnabled?: boolean;
  announcementText: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImage: string;
  heroCtaText: string;
  heroCtaLink: string;
  heroSection?: {
    enabled: boolean;
    autoplay: boolean;
    intervalMs: number;
    slides: HeroSlide[];
  };
  shopByVibeSection?: {
    enabled: boolean;
    title: string;
    subtitle: string;
    autoplay: boolean;
    intervalMs: number;
  };
  trendingSection?: {
    enabled: boolean;
    title: string;
    subtitle: string;
    maxItems: number;
    sortBy: 'best-selling' | 'featured' | 'newest';
  };
  reviewsSection?: {
    enabled: boolean;
    title: string;
    subtitle: string;
    maxCards: number;
    autoplay: boolean;
    intervalMs: number;
    featuredReviewIds: string[];
  };
  recentlyViewedSection?: {
    enabled: boolean;
    showOnHome: boolean;
    showOnPdp: boolean;
    title: string;
    subtitle: string;
    maxItems: number;
  };
  trustBarSection?: {
    enabled: boolean;
    items: TrustBarItem[];
  };
  sectionOrder?: HomeSectionKey[];
  tagRules?: TagRulesSettings;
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
  acceptedPreorderProductIds?: string[];
  idempotencyKey?: string;
  customerEmail: string;
  customerName: string;
  shippingAddress: OrderShippingAddress;
  shippingMethod: ShippingMethod;
  paymentMethod: PaymentMethod;
  bkashNumber?: string;
  bkashTransactionId?: string;
  couponCode?: string;
  marketingAttribution?: {
    source?: string;
    medium?: string;
    campaign?: string;
    term?: string;
    content?: string;
    landingPage?: string;
    referrer?: string;
  };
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

export type CartStatus = 'ACTIVE' | 'ABANDONED' | 'CONVERTED';
export type CartActivityKind = 'SEARCH_PERFORMED' | 'SEARCH_PRODUCT_OPENED' | 'WISHLIST_ADDED' | 'PRODUCT_VIEWED' | 'CART_VIEWED' | 'ITEM_ADDED' | 'QUANTITY_CHANGED' | 'ITEM_REMOVED' | 'CHECKOUT_STARTED' | 'CHECKOUT_DETAILS_UPDATED' | 'SHIPPING_INFO_ADDED' | 'PAYMENT_METHOD_SELECTED' | 'ORDER_CONVERTED';

export interface CartAnalyticsLine {
  id: string;
  productId?: string;
  variantId?: string;
  productName: string;
  variantName?: string;
  productSku: string;
  productImage: string;
  unitPrice: number;
  quantity: number;
  isActive: boolean;
  firstAddedAt: string;
  lastAddedAt: string;
}

export interface CartAnalyticsActivity {
  id: string;
  type: CartActivityKind;
  productName?: string;
  variantName?: string;
  quantity: number;
  unitPrice?: number;
  createdAt: string;
}

export interface ShoppingCartAnalytics {
  id: string;
  userId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerType: 'GUEST' | 'REGISTERED';
  status: CartStatus;
  orderId?: string;
  orderNumber?: string;
  createdAt: string;
  lastActivityAt: string;
  abandonedAt?: string;
  totalValue: number;
  items: CartAnalyticsLine[];
  activities?: CartAnalyticsActivity[];
  hasPreviousPurchase: boolean;
}

export interface CartProductDemand {
  productId: string;
  productName: string;
  productImage: string;
  uniqueCustomers: number;
  totalQuantityAdded: number;
  activeQuantity: number;
  abandonedQuantity: number;
  activeCarts: number;
  abandonedCarts: number;
  successfulPurchases: number;
  purchasedQuantity: number;
  conversionRate: number;
  potentialRevenue: number;
}

export interface CartCustomerAnalytics {
  customerKey: string;
  customerId?: string;
  name: string;
  email?: string;
  phone?: string;
  productsAdded: number;
  uniqueProducts: number;
  currentCartValue: number;
  totalOrders: number;
  totalSpent: number;
  firstActivityAt: string;
  lastActivityAt: string;
  status: 'GUEST' | 'REGISTERED' | 'EXISTING_CUSTOMER';
}

export interface CartAnalyticsResponse {
  generatedAt: string;
  abandonedAfterMinutes: number;
  summary: {
    activeCarts: number;
    abandonedCarts: number;
    uniqueCustomers: number;
    addToCartEvents: number;
    productsAdded: number;
    activeCartQuantity: number;
    abandonedCartQuantity: number;
    potentialRevenue: number;
    conversionRate: number;
  };
  additionsOverTime: { date: string; additions: number; conversions: number }[];
  cartStatusBreakdown: { status: CartStatus; count: number }[];
  cartValueDistribution: { label: string; count: number }[];
  products: CartProductDemand[];
  carts: ShoppingCartAnalytics[];
  customers: CartCustomerAnalytics[];
  pagination: { page: number; pageSize: number; total: number };
}
