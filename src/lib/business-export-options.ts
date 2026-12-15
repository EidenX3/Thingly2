export const reportModules = {
  sales: 'Revenue and orders',
  profit: 'Profit and expenses',
  customers: 'Customers',
  products: 'Products',
  cart: 'Cart activity',
  website: 'Website traffic (GA4)',
  funnel: 'Shopping funnel',
  marketing: 'Marketing',
  inventory: 'Inventory',
  delivery: 'Delivery performance',
  discovery: 'Search and wishlist',
  returns: 'Returns, refunds and cancellations',
  location: 'Geographic performance',
} as const;

export const recordDatasets = {
  orders: 'Orders',
  orderItems: 'Order items',
  orderHistory: 'Order status history',
  customers: 'Customers',
  addresses: 'Customer addresses',
  categories: 'Categories',
  products: 'Products',
  productVariants: 'Product variants',
  productMedia: 'Product media',
  tags: 'Tags',
  productTags: 'Product tags',
  payments: 'Payments',
  refunds: 'Refunds',
  expenseCategories: 'Expense categories',
  expenses: 'Expenses',
  inventoryMovements: 'Inventory movements',
  carts: 'Carts',
  cartItems: 'Cart items',
  cartActivity: 'Cart activity',
  marketingAttribution: 'Marketing attribution',
  delivery: 'Delivery records',
  returns: 'Returns',
  returnItems: 'Return items',
  coupons: 'Coupons',
  couponRedemptions: 'Coupon redemptions',
  reviews: 'Product reviews',
  reviewMedia: 'Review media',
} as const;

export const selectedMetricOptions = {
  sales: ['Gross revenue','Net revenue','Recognized orders','Completed orders','Total orders','Confirmed payments','Delivered COD sales','Refunds','Cancelled orders','Pending orders','Average order value'],
  profit: ['Recognized product revenue','Recorded product cost','Gross profit','Estimated gross profit','Cost snapshot coverage percent','Recorded expenses','Estimated net profit','Actual net profit','Gross margin percent'],
  products: ['Units sold'],
  customers: ['Registered customers','Active customers','New customers','Returning customers','Retention rate','Average lifetime value','Average customer spending'],
  cart: ['Active carts','Abandoned carts','Unique customers','Add to cart events','Products added','Active cart quantity','Abandoned cart quantity','Potential revenue','Conversion rate'],
  website: ['Total users','New users','Sessions','Engagement (seconds)','Ecommerce purchases','Items viewed','Page views','Returning users'],
  funnel: ['Product viewed','Added to cart','Cart viewed','Checkout opened','Shipping information','Payment selected','Purchase placed'],
  marketing: ['Attributed recognized orders','Attributed net revenue','Recorded advertising expenses'],
  inventory: ['Current stock units','Known inventory value','Units missing cost','Low stock products','Out of stock products','Units sold'],
  delivery: ['Dispatched','Delivered','Pending','Failed','Cancelled','Returned','Failed COD deliveries','Delivery success','Return rate','Average delivery days','Recorded delivery costs','Recorded return costs'],
  discovery: ['Recorded searches','Zero result searches','Wishlist additions'],
  returns: ['Cancelled orders','Cancellation rate','Returned orders','Return rate','Refusal rate','Refunds recorded','Recorded refunds plus return courier costs'],
  location: ['Orders in known districts','Recognized district revenue','Cancellation rate'],
} as const;

export const formats = { pdf: 'PDF report', txt: 'TXT report', csv: 'CSV datasets (ZIP)', csvFile: 'Single CSV dataset', json: 'JSON datasets', package: 'Complete business ZIP', sheets: 'Google Sheets' } as const;
export type ReportModule = keyof typeof reportModules;
export type RecordDataset = keyof typeof recordDatasets;
export type ExportFormat = keyof typeof formats;
export interface ExportSelection {
  mode: 'performance' | 'records' | 'custom';
  format: ExportFormat;
  from: string;
  to: string;
  scope?: 'period' | 'all' | 'snapshot';
  comparison?: { from: string; to: string };
  filters?: ExportFilters;
  sheets?: { destination: 'configured' | 'new' | 'existing' | 'refresh' | 'append'; spreadsheetId?: string; previousJobId?: string };
  modules: ReportModule[];
  datasets: RecordDataset[];
  recordIds?: Partial<Record<RecordDataset, string[]>>;
  metrics?: Partial<Record<ReportModule, string[]>>;
  includeBreakdowns: boolean;
  includeCharts?: boolean;
  includeAggregates?: boolean;
  includeContact: boolean;
}

export interface ExportFilters {
  productId?: string;
  categoryId?: string;
  customerId?: string;
  segment?: 'new' | 'returning';
  status?: string;
  paymentMethod?: string;
  courier?: string;
  division?: string;
  district?: string;
}
