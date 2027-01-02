export type Locale = 'en' | 'bn';

export function t(locale: Locale, en: string, bn: string): string {
  return locale === 'bn' ? bn : en;
}

export const COPY = {
  nav: {
    home: { en: 'Home', bn: 'হোম' },
    shop: { en: 'Shop', bn: 'শপ' },
    categories: { en: 'Categories', bn: 'ক্যাটাগরি' },
    comboOffer: { en: 'Combo Offer', bn: 'কম্বো অফার' },
    trackOrder: { en: 'Track Order', bn: 'অর্ডার ট্র্যাক' },
    wishlist: { en: 'Wishlist', bn: 'উইশলিস্ট' },
    account: { en: 'Account', bn: 'অ্যাকাউন্ট' },
    cart: { en: 'Cart', bn: 'কার্ট' },
    signIn: { en: 'Sign In', bn: 'সাইন ইন' },
    helpSupport: { en: 'Help & Support', bn: 'হেল্প ও সাপোর্ট' },
    searchPlaceholder: {
      en: 'Search products, brands, Banglish (ghori, panjabi, juta)...',
      bn: 'পণ্য, ব্র্যান্ড বা বাংলিশে খুঁজুন (ঘড়ি, পাঞ্জাবি, জুতা)...',
    },
  },
  common: {
    addToCart: { en: 'Add to Cart', bn: 'কার্টে যোগ করুন' },
    buyNow: { en: 'Buy Now', bn: 'এখনই কিনুন' },
    outOfStock: { en: 'Out of Stock', bn: 'স্টক শেষ' },
    inStock: { en: 'In Stock', bn: 'স্টকে আছে' },
    freeDelivery: { en: 'Free Delivery', bn: 'ফ্রি ডেলিভারি' },
    flashSale: { en: 'Flash Sale', bn: 'ফ্ল্যাশ সেল' },
    readyStock: { en: 'Ready Stock', bn: 'রেডি স্টক' },
    preOrder: { en: 'Pre-Order', bn: 'প্রি-অর্ডার' },
    viewAll: { en: 'View All', bn: 'সব দেখুন' },
    continueShopping: { en: 'Continue Shopping', bn: 'কেনাকাটা চালিয়ে যান' },
    loading: { en: 'Loading...', bn: 'লোড হচ্ছে...' },
    save: { en: 'Save', bn: 'সংরক্ষণ করুন' },
    remove: { en: 'Remove', bn: 'মুছুন' },
    apply: { en: 'Apply', bn: 'প্রয়োগ করুন' },
    copy: { en: 'Copy', bn: 'কপি করুন' },
    copied: { en: 'Copied!', bn: 'কপি হয়েছে!' },
    backToShop: { en: 'Back to Shop', bn: 'শপে ফিরে যান' },
    sold: { en: 'sold', bn: 'বিক্রি' },
    all: { en: 'All', bn: 'সব' },
  },
  cart: {
    yourCart: { en: 'Your Cart', bn: 'আপনার কার্ট' },
    emptyCart: { en: 'Your cart is empty', bn: 'আপনার কার্ট খালি' },
    emptyCartDesc: {
      en: 'Add items from our collection to get started.',
      bn: 'কেনাকাটা শুরু করতে আমাদের কালেকশন থেকে পণ্য যোগ করুন।',
    },
    viewFullCart: { en: 'View Full Cart', bn: 'সম্পূর্ণ কার্ট দেখুন' },
    proceedCheckout: { en: 'Proceed to Checkout', bn: 'চেকআউটে যান' },
    subtotal: { en: 'Subtotal', bn: 'সাবটোটাল' },
    comboDiscount: { en: 'Combo Savings', bn: 'কম্বো ছাড়' },
    couponDiscount: { en: 'Coupon Savings', bn: 'কুপন ছাড়' },
    prepaidDiscount: { en: 'Prepaid Discount', bn: 'প্রিপেইড ছাড়' },
    deliveryFee: { en: 'Delivery Charge', bn: 'ডেলিভারি চার্জ' },
    total: { en: 'Total', bn: 'মোট' },
    free: { en: 'Free', bn: 'ফ্রি' },
  },
  checkout: {
    title: { en: 'Checkout', bn: 'চেকআউট' },
    placeOrder: { en: 'Confirm Order', bn: 'অর্ডার কনফার্ম করুন' },
    placingOrder: { en: 'Placing Order...', bn: 'অর্ডার কনফার্ম হচ্ছে...' },
    advancePayableNow: { en: 'Advance Payable Now', bn: 'এখন অগ্রিম প্রদেয়' },
    cashDueOnDelivery: { en: 'Cash Due on Delivery', bn: 'ডেলিভারিতে প্রদেয়' },
    senderOrTrxId: {
      en: 'Sender Number / Transaction ID (Optional)',
      bn: 'সেন্ডার নম্বর / ট্রানজেকশন আইডি (ঐচ্ছিক)',
    },
    orderConfirmed: { en: 'Order Confirmed!', bn: 'অর্ডার কনফার্ম হয়েছে!' },
    copyOrderNo: { en: 'Copy Order No', bn: 'অর্ডার নম্বর কপি করুন' },
    trackThisOrder: { en: 'Track This Order', bn: 'অর্ডারটি ট্র্যাক করুন' },
    validBdPhone: { en: 'Valid BD mobile number', bn: 'সঠিক বাংলাদেশি মোবাইল নম্বর' },
    invalidBdPhone: {
      en: 'Enter an 11-digit BD number (013–019)',
      bn: '১১ সংখ্যার সঠিক মোবাইল নম্বর দিন (013–019)',
    },
  },
} as const;
