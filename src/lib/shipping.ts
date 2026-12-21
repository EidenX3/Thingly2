export const STANDARD_SHIPPING_FEE = 120;
export const SHIPPING_NOTICE = 'Standard delivery is ৳' + STANDARD_SHIPPING_FEE + ' per order';

export function updateLegacyShippingCopy(text: string): string {
  return text.replace(/(?:free|complimentary)(?: standard)?(?: shipping)?(?: on (?:all )?orders)? over ৳[\d,.]+/gi, SHIPPING_NOTICE);
}
