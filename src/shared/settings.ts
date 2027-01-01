import type {
  DeliveryZone,
  DistrictRateOverride,
  StoreSettings,
  ZoneRateConfig,
} from './types';

export interface BdDistrictEntry {
  district: string;
  division: string;
  zone: DeliveryZone;
  upazilas: string[];
}

export const ALL_BD_DISTRICTS: BdDistrictEntry[] = [
  // Dhaka Division (13)
  {
    district: 'Dhaka',
    division: 'Dhaka',
    zone: 'inside_dhaka',
    upazilas: ['Dhanmondi', 'Mirpur', 'Uttara', 'Gulshan', 'Banani', 'Mohammadpur', 'Motijheel', 'Badda', 'Jatrabari', 'Zigatola', 'Savar', 'Ashulia', 'Hemayetpur', 'Dhamrai'],
  },
  { district: 'Gazipur', division: 'Dhaka', zone: 'sub_dhaka', upazilas: ['Gazipur Sadar', 'Tongi', 'Joydebpur', 'Kaliakair', 'Sreepur', 'Kapasia'] },
  { district: 'Narayanganj', division: 'Dhaka', zone: 'sub_dhaka', upazilas: ['Narayanganj Sadar', 'Fatullah', 'Siddhirganj', 'Rupganj', 'Sonargaon', 'Bandar'] },
  { district: 'Manikganj', division: 'Dhaka', zone: 'sub_dhaka', upazilas: ['Manikganj Sadar', 'Singair', 'Saturia', 'Ghior'] },
  { district: 'Munshiganj', division: 'Dhaka', zone: 'sub_dhaka', upazilas: ['Munshiganj Sadar', 'Tongibari', 'Sreenagar', 'Lohajang'] },
  { district: 'Narsingdi', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Narsingdi Sadar', 'Shibpur', 'Palash', 'Raipura'] },
  { district: 'Tangail', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Tangail Sadar', 'Mirzapur', 'Kalihati', 'Madhupur'] },
  { district: 'Kishoreganj', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Kishoreganj Sadar', 'Bhairab', 'Bajitpur', 'Katiadi'] },
  { district: 'Faridpur', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Faridpur Sadar', 'Bhanga', 'Boalmari', 'Madhukhali'] },
  { district: 'Gopalganj', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Gopalganj Sadar', 'Tungipara', 'Kotalipara', 'Kashiani'] },
  { district: 'Madaripur', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Madaripur Sadar', 'Shibchar', 'Rajoir', 'Kalkini'] },
  { district: 'Rajbari', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Rajbari Sadar', 'Goalanda', 'Pangsha', 'Baliakandi'] },
  { district: 'Shariatpur', division: 'Dhaka', zone: 'outside_dhaka', upazilas: ['Shariatpur Sadar', 'Naria', 'Zajira', 'Damudya'] },

  // Barishal Division (6) — including Barguna!
  {
    district: 'Barguna',
    division: 'Barishal',
    zone: 'outside_dhaka',
    upazilas: ['Barguna Sadar', 'Amtali', 'Bamna', 'Betagi', 'Patharghata', 'Taltali'],
  },
  { district: 'Barishal', division: 'Barishal', zone: 'outside_dhaka', upazilas: ['Barishal Sadar', 'Bakerganj', 'Banaripara', 'Babuganj', 'Gournadi', 'Wazirpur'] },
  { district: 'Patuakhali', division: 'Barishal', zone: 'outside_dhaka', upazilas: ['Patuakhali Sadar', 'Bauphal', 'Galachipa', 'Kalapara', 'Kuakata', 'Mirzaganj'] },
  { district: 'Pirojpur', division: 'Barishal', zone: 'outside_dhaka', upazilas: ['Pirojpur Sadar', 'Mathbaria', 'Bhandaria', 'Nesarabad', 'Nazirpur'] },
  { district: 'Jhalokati', division: 'Barishal', zone: 'outside_dhaka', upazilas: ['Jhalokati Sadar', 'Nalchity', 'Rajapur', 'Kathalia'] },
  { district: 'Bhola', division: 'Barishal', zone: 'outside_dhaka', upazilas: ['Bhola Sadar', 'Char Fasson', 'Lalmohan', 'Borhanuddin', 'Daulatkhan'] },

  // Chattogram Division (11)
  { district: 'Chattogram', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Agrabad', 'Nasirabad', 'Panchlaish', 'Halishahar', 'Mirsharai', 'Sitakunda', 'Patiya'] },
  { district: 'Cox\'s Bazar', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Cox\'s Bazar Sadar', 'Chakaria', 'Teknaf', 'Ukhiya', 'Ramu'] },
  { district: 'Cumilla', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Kandirpar', 'Kotwali', 'Daudkandi', 'Laksam', 'Chandina'] },
  { district: 'Feni', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Feni Sadar', 'Daganbhuiyan', 'Chhagalnaiya', 'Sonagazi'] },
  { district: 'Noakhali', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Maijdee', 'Begumganj', 'Companiganj', 'Chatkhil', 'Hatiya'] },
  { district: 'Lakshmipur', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Lakshmipur Sadar', 'Raipur', 'Ramganj', 'Ramgati'] },
  { district: 'Brahmanbaria', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Brahmanbaria Sadar', 'Ashuganj', 'Kasba', 'Sarail'] },
  { district: 'Chandpur', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Chandpur Sadar', 'Hajiganj', 'Matlab', 'Shahrasti'] },
  { district: 'Rangamati', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Rangamati Sadar', 'Kaptai', 'Baghaichhari', 'Naniarchar'] },
  { district: 'Khagrachhari', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Khagrachhari Sadar', 'Dighinala', 'Ramgarh', 'Panchhari'] },
  { district: 'Bandarban', division: 'Chattogram', zone: 'outside_dhaka', upazilas: ['Bandarban Sadar', 'Lama', 'Ruma', 'Thanchi'] },

  // Khulna Division (10)
  { district: 'Khulna', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Sonadanga', 'Khalishpur', 'Daulatpur', 'Rupsha', 'Dumuria'] },
  { district: 'Jashore', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Jashore Sadar', 'Benapole', 'Jhikargachha', 'Abhaynagar'] },
  { district: 'Satkhira', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Satkhira Sadar', 'Tala', 'Kaliganj', 'Shyamnagar'] },
  { district: 'Bagerhat', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Bagerhat Sadar', 'Mongla', 'Fakirhat', 'Morrelganj'] },
  { district: 'Kushtia', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Kushtia Sadar', 'Kumarkhali', 'Bheramara', 'Daulatpur'] },
  { district: 'Jhenaidah', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Jhenaidah Sadar', 'Kaliganj', 'Shailkupa', 'Kotchandpur'] },
  { district: 'Magura', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Magura Sadar', 'Sreepur', 'Mohammadpur', 'Shalikha'] },
  { district: 'Narail', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Narail Sadar', 'Lohagara', 'Kalia'] },
  { district: 'Chuadanga', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Chuadanga Sadar', 'Alamdanga', 'Damurhuda', 'Jibannagar'] },
  { district: 'Meherpur', division: 'Khulna', zone: 'outside_dhaka', upazilas: ['Meherpur Sadar', 'Gangni', 'Mujibnagar'] },

  // Rajshahi Division (8)
  { district: 'Rajshahi', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Boalia', 'Motihar', 'Rajpara', 'Paba', 'Godagari'] },
  { district: 'Bogura', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Bogura Sadar', 'Sherpur', 'Shajahanpur', 'Kahalu'] },
  { district: 'Pabna', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Pabna Sadar', 'Ishwardi', 'Bera', 'Sujanagar'] },
  { district: 'Sirajganj', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Sirajganj Sadar', 'Ullahpara', 'Shahjadpur', 'Belkuchi'] },
  { district: 'Natore', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Natore Sadar', 'Singra', 'Baraigram', 'Lalpur'] },
  { district: 'Naogaon', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Naogaon Sadar', 'Mohadevpur', 'Patnitala', 'Manda'] },
  { district: 'Chapainawabganj', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Sadar', 'Shibganj', 'Gomastapur', 'Nachole'] },
  { district: 'Joypurhat', division: 'Rajshahi', zone: 'outside_dhaka', upazilas: ['Joypurhat Sadar', 'Panchbibi', 'Kalai', 'Akkelpur'] },

  // Rangpur Division (8)
  { district: 'Rangpur', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Rangpur Sadar', 'Mithapukur', 'Pirganj', 'Badarganj'] },
  { district: 'Dinajpur', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Dinajpur Sadar', 'Birganj', 'Parbatipur', 'Fulbari'] },
  { district: 'Thakurgaon', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Thakurgaon Sadar', 'Pirganj', 'Ranisankail', 'Baliadangi'] },
  { district: 'Panchagarh', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Panchagarh Sadar', 'Tetulia', 'Boda', 'Debiganj'] },
  { district: 'Nilphamari', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Nilphamari Sadar', 'Saidpur', 'Domar', 'Jaldhaka'] },
  { district: 'Lalmonirhat', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Lalmonirhat Sadar', 'Hatibandha', 'Patgram', 'Aditmari'] },
  { district: 'Kurigram', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Kurigram Sadar', 'Ulipur', 'Nageshwari', 'Bhurungamari'] },
  { district: 'Gaibandha', division: 'Rangpur', zone: 'outside_dhaka', upazilas: ['Gaibandha Sadar', 'Gobindaganj', 'Sundarganj', 'Palashbari'] },

  // Sylhet Division (4)
  { district: 'Sylhet', division: 'Sylhet', zone: 'outside_dhaka', upazilas: ['Zindabazar', 'Amberkhana', 'Subid Bazar', 'Beanibazar', 'Golapganj'] },
  { district: 'Moulvibazar', division: 'Sylhet', zone: 'outside_dhaka', upazilas: ['Moulvibazar Sadar', 'Sreemangal', 'Kulaura', 'Kamalganj'] },
  { district: 'Habiganj', division: 'Sylhet', zone: 'outside_dhaka', upazilas: ['Habiganj Sadar', 'Chunarughat', 'Madhabpur', 'Nabiganj'] },
  { district: 'Sunamganj', division: 'Sylhet', zone: 'outside_dhaka', upazilas: ['Sunamganj Sadar', 'Chhatak', 'Jagannathpur', 'Tahirpur'] },

  // Mymensingh Division (4)
  { district: 'Mymensingh', division: 'Mymensingh', zone: 'outside_dhaka', upazilas: ['Mymensingh Sadar', 'Trishal', 'Bhaluka', 'Muktagachha'] },
  { district: 'Jamalpur', division: 'Mymensingh', zone: 'outside_dhaka', upazilas: ['Jamalpur Sadar', 'Sarishabari', 'Melandaha', 'Islampur'] },
  { district: 'Netrokona', division: 'Mymensingh', zone: 'outside_dhaka', upazilas: ['Netrokona Sadar', 'Durgapur', 'Kendua', 'Mohanganj'] },
  { district: 'Sherpur', division: 'Mymensingh', zone: 'outside_dhaka', upazilas: ['Sherpur Sadar', 'Nalitabari', 'Sreebordi', 'Jhenaigati'] },
];

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  store: {
    storeName: 'FS Global Mart',
    logoUrl: '',
    taglineEn: 'Trusted Local Shopping With Open-Box COD',
    taglineBn: 'ওপেন-বক্স চেকসহ বিশ্বস্ত দেশি অনলাইন শপিং',
    helplinePhone: '09613-828600 / 01711-000222',
    whatsappNumber: '8801711000222',
    supportEmail: 'support@fsglobalmart.com',
    addressEn: 'House 18, Road 7/A, Satmasjid Road, Dhanmondi, Dhaka 1205, Bangladesh',
    addressBn: 'বাসা ১৮, রোড ৭/এ, সাতমসজিদ রোড, ধানমন্ডি, ঢাকা ১২০৫, বাংলাদেশ',
    businessHours: 'Sat–Thu · 9:30 AM – 8:00 PM',
    tradeLicenseNo: '',
    facebookPageUrl: '',
    metaPixelId: '',
    gtmId: '',
    ga4MeasurementId: '',
    invoiceFooterNote: 'Thank you for shopping with us! Inspect parcel in front of the rider before paying.',
    promoBannerCoupon: 'FS100',
  },
  delivery: {
    homeDistrict: 'Dhaka',
    freeDeliveryEnabled: true,
    freeDeliveryThresholdBdt: 3500,
    sameDayCutoffHour: 16,
    openBoxCheckEnabled: true,
    ownDeliveryEnabled: false,
    ownDeliveryLabelEn: 'Own Local Rider Delivery',
    ownDeliveryLabelBn: 'নিজস্ব রাইডার হোম ডেলিভারি',
    ownDeliveryFeeBdt: 30,
    ownDeliveryExtraKgFeeBdt: 10,
    ownDeliveryEtaLabel: 'Same Day (2–6 Hours)',
    ownDeliveryDistricts: ['Barguna'],
    ownDeliveryCodAllowed: true,
    sameDistrictRule: {
      labelEn: 'Home District (Local Delivery)',
      labelBn: 'নিজস্ব জেলার ভেতরে',
      baseFeeBdt: 30,
      extraKgFeeBdt: 10,
      etaLabel: 'Same Day – 24 Hours',
      codAvailable: true,
    },
    nearbyDistricts: [],
    nearbyZoneRule: {
      labelEn: 'Nearby Districts',
      labelBn: 'পার্শ্ববর্তী জেলা',
      baseFeeBdt: 80,
      extraKgFeeBdt: 20,
      etaLabel: '1–2 Days',
      codAvailable: true,
    },
    dhakaMetroRule: {
      labelEn: 'Inside Dhaka Metro',
      labelBn: 'ঢাকা সিটির ভেতরে',
      baseFeeBdt: 60,
      extraKgFeeBdt: 20,
      etaLabel: '24–48 Hours',
      codAvailable: true,
    },
    subDhakaRule: {
      labelEn: 'Sub-Dhaka (Gazipur, Savar, Narayanganj)',
      labelBn: 'সাব-ঢাকা (গাজীপুর, সাভার, নারায়ণগঞ্জ)',
      baseFeeBdt: 100,
      extraKgFeeBdt: 20,
      etaLabel: '48 Hours',
      codAvailable: true,
    },
    outsideZoneRule: {
      labelEn: 'Outside Dhaka (All 64 Districts)',
      labelBn: 'সারা দেশ (৬৪ জেলা)',
      baseFeeBdt: 120,
      extraKgFeeBdt: 20,
      etaLabel: '2–4 Business Days',
      codAvailable: true,
    },
    districtOverrides: [],
    codChargePct: 1,
  },
  couriers: {
    defaultProvider: 'own_rider',
    enableSteadfast: false,
    enablePathao: false,
    enableRedx: false,
    enableOwnRider: true,
    liveChargeQuoteEnabled: false,
    pathaoStoreId: '',
    redxPickupAreaId: '',
    steadfastNote: 'Steadfast Packzy V1 has no pre-order quote API; uses configured store zone rates.',
  },
  payments: {
    codEnabled: true,
    partialCodEnabled: true,
    bkashEnabled: true,
    nagadEnabled: true,
    sslcommerzEnabled: true,
    prepaidDiscountBdt: 30,
    partialCodAdvanceMode: 'delivery_fee',
    partialCodFixedAdvanceBdt: 120,
    bkashMerchantNumber: '',
    nagadMerchantNumber: '',
    paymentInstructionNote: 'For manual bKash/Nagad Send Money, enter your order number as reference.',
    codRiskCheckEnabled: true,
    riskAutoPartialAboveBdt: 6000,
    riskSuccessRateThresholdPct: 60,
    guestCheckoutEnabled: true,
    minOrderBdt: 0,
    maxCodOrderBdt: 25000,
    vatEnabled: false,
    vatPct: 0,
  },
  policies: {
    defaultLocale: 'en',
    returnWindowDays: 7,
    aboutSummary: 'Trusted Bangladesh online store offering ready-stock fashion, footwear, bags, watches, jewelry, beauty, and everyday essentials across all 64 districts.',
    exchangePolicySummary: 'Unworn items with original tags may be exchanged for another size or color within the return window across all 64 districts.',
    privacyPolicySummary: 'We collect your name, mobile number, and delivery address solely to fulfill orders and provide customer support. Public tracking masks phone numbers and hides street addresses.',
    termsSummary: 'All prices are in BDT. Online payment orders stay in Pending Verification until confirmed by gateway callback or merchant verification.',
    announcementBarEnabled: false,
    announcementBarText: '',
    metaTitle: 'FS Global Mart — Bangladesh Online Shopping',
    metaDescription: 'Shop ready-stock fashion, footwear, bags, watches, jewelry, and essentials across Bangladesh with Cash on Delivery and open-box check.',
    smsOrderConfirmEnabled: false,
    smsTrackingEnabled: false,
  },
  updatedAt: new Date().toISOString(),
};

export interface ResolvedDeliveryRate {
  zone: DeliveryZone;
  labelEn: string;
  labelBn: string;
  appliedRuleSource:
    | 'free_delivery'
    | 'district_override'
    | 'own_rider'
    | 'home_district'
    | 'nearby_district'
    | 'inside_dhaka'
    | 'sub_dhaka'
    | 'outside_dhaka';
  baseFeeBdt: number;
  extraKgFeeBdt: number;
  extraWeightFeeBdt: number;
  totalFeeBdt: number;
  isFreeDelivery: boolean;
  etaLabel: string;
  codAvailable: boolean;
  openBoxCheck: boolean;
}

const SUB_DHAKA_DISTRICTS = new Set(['gazipur', 'narayanganj', 'savar', 'manikganj', 'munshiganj']);

export function resolveDeliveryRate(params: {
  district: string;
  weightKg: number;
  subtotalBdt?: number;
  freeDeliveryFlag?: boolean;
  settings?: StoreSettings;
}): ResolvedDeliveryRate {
  const s = params.settings ?? DEFAULT_STORE_SETTINGS;
  const d = s.delivery;
  const normDistrict = (params.district || d.homeDistrict || 'Dhaka').trim().toLowerCase();
  const billableWeightKg = Math.max(0.1, Number.isFinite(params.weightKg) ? params.weightKg : 0.5);
  const extraKg = Math.max(0, Math.ceil(billableWeightKg - 1));
  const subtotal = Math.max(0, Number(params.subtotalBdt ?? 0) || 0);
  const meetsFreeThreshold =
    d.freeDeliveryEnabled && d.freeDeliveryThresholdBdt > 0 && subtotal >= d.freeDeliveryThresholdBdt;
  const isFree = Boolean(params.freeDeliveryFlag) || meetsFreeThreshold;

  // Priority 1: Explicit per-district override
  const override = d.districtOverrides.find(
    (ov) => ov.district.trim().toLowerCase() === normDistrict
  );
  if (override) {
    const extraWeightFeeBdt = extraKg * Math.max(0, override.extraKgFeeBdt);
    return {
      zone: override.useOwnRider ? 'own_rider' : 'custom_override',
      labelEn: override.label || `${override.district} Custom Rate`,
      labelBn: override.label || `${override.district} কাস্টম রেট`,
      appliedRuleSource: isFree ? 'free_delivery' : 'district_override',
      baseFeeBdt: override.baseFeeBdt,
      extraKgFeeBdt: override.extraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : override.baseFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: override.etaLabel,
      codAvailable: override.codAvailable,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 2: Own local rider (for store's selected local districts, e.g. Barguna)
  if (
    d.ownDeliveryEnabled &&
    d.ownDeliveryDistricts.some((dist) => dist.trim().toLowerCase() === normDistrict)
  ) {
    const extraWeightFeeBdt = extraKg * Math.max(0, d.ownDeliveryExtraKgFeeBdt);
    return {
      zone: 'own_rider',
      labelEn: d.ownDeliveryLabelEn || 'Own Local Rider',
      labelBn: d.ownDeliveryLabelBn || 'নিজস্ব রাইডার ডেলিভারি',
      appliedRuleSource: isFree ? 'free_delivery' : 'own_rider',
      baseFeeBdt: d.ownDeliveryFeeBdt,
      extraKgFeeBdt: d.ownDeliveryExtraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : d.ownDeliveryFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: d.ownDeliveryEtaLabel,
      codAvailable: d.ownDeliveryCodAllowed,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 3: Home District (when different from Dhaka and own rider disabled)
  const homeNorm = d.homeDistrict.trim().toLowerCase();
  if (homeNorm && homeNorm !== 'dhaka' && normDistrict === homeNorm) {
    const rule = d.sameDistrictRule;
    const extraWeightFeeBdt = extraKg * Math.max(0, rule.extraKgFeeBdt);
    return {
      zone: 'home_district',
      labelEn: `${rule.labelEn} (${d.homeDistrict})`,
      labelBn: `${rule.labelBn} (${d.homeDistrict})`,
      appliedRuleSource: isFree ? 'free_delivery' : 'home_district',
      baseFeeBdt: rule.baseFeeBdt,
      extraKgFeeBdt: rule.extraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : rule.baseFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: rule.etaLabel,
      codAvailable: rule.codAvailable,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 4: Nearby Districts
  if (d.nearbyDistricts.some((dist) => dist.trim().toLowerCase() === normDistrict)) {
    const rule = d.nearbyZoneRule;
    const extraWeightFeeBdt = extraKg * Math.max(0, rule.extraKgFeeBdt);
    return {
      zone: 'nearby_district',
      labelEn: rule.labelEn,
      labelBn: rule.labelBn,
      appliedRuleSource: isFree ? 'free_delivery' : 'nearby_district',
      baseFeeBdt: rule.baseFeeBdt,
      extraKgFeeBdt: rule.extraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : rule.baseFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: rule.etaLabel,
      codAvailable: rule.codAvailable,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 5: Dhaka Metro
  if (normDistrict === 'dhaka') {
    const rule = d.dhakaMetroRule;
    const extraWeightFeeBdt = extraKg * Math.max(0, rule.extraKgFeeBdt);
    return {
      zone: 'inside_dhaka',
      labelEn: rule.labelEn,
      labelBn: rule.labelBn,
      appliedRuleSource: isFree ? 'free_delivery' : 'inside_dhaka',
      baseFeeBdt: rule.baseFeeBdt,
      extraKgFeeBdt: rule.extraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : rule.baseFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: rule.etaLabel,
      codAvailable: rule.codAvailable,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 6: Sub-Dhaka
  if (SUB_DHAKA_DISTRICTS.has(normDistrict)) {
    const rule = d.subDhakaRule;
    const extraWeightFeeBdt = extraKg * Math.max(0, rule.extraKgFeeBdt);
    return {
      zone: 'sub_dhaka',
      labelEn: rule.labelEn,
      labelBn: rule.labelBn,
      appliedRuleSource: isFree ? 'free_delivery' : 'sub_dhaka',
      baseFeeBdt: rule.baseFeeBdt,
      extraKgFeeBdt: rule.extraKgFeeBdt,
      extraWeightFeeBdt,
      totalFeeBdt: isFree ? 0 : rule.baseFeeBdt + extraWeightFeeBdt,
      isFreeDelivery: isFree,
      etaLabel: rule.etaLabel,
      codAvailable: rule.codAvailable,
      openBoxCheck: d.openBoxCheckEnabled,
    };
  }

  // Priority 7: Outside / Rest of Bangladesh (64 Districts)
  const rule = d.outsideZoneRule;
  const extraWeightFeeBdt = extraKg * Math.max(0, rule.extraKgFeeBdt);
  return {
    zone: 'outside_dhaka',
    labelEn: rule.labelEn,
    labelBn: rule.labelBn,
    appliedRuleSource: isFree ? 'free_delivery' : 'outside_dhaka',
    baseFeeBdt: rule.baseFeeBdt,
    extraKgFeeBdt: rule.extraKgFeeBdt,
    extraWeightFeeBdt,
    totalFeeBdt: isFree ? 0 : rule.baseFeeBdt + extraWeightFeeBdt,
    isFreeDelivery: isFree,
    etaLabel: rule.etaLabel,
    codAvailable: rule.codAvailable,
    openBoxCheck: d.openBoxCheckEnabled,
  };
}

export function buildPublicZoneSummary(settings: StoreSettings): Array<{
  key: string;
  labelEn: string;
  labelBn: string;
  baseFeeBdt: number;
  extraKgFeeBdt: number;
  etaLabel: string;
  codAvailable: boolean;
  notes: string;
}> {
  const d = settings.delivery;
  const rows: Array<{
    key: string;
    labelEn: string;
    labelBn: string;
    baseFeeBdt: number;
    extraKgFeeBdt: number;
    etaLabel: string;
    codAvailable: boolean;
    notes: string;
  }> = [];

  if (d.ownDeliveryEnabled && d.ownDeliveryDistricts.length > 0) {
    rows.push({
      key: 'own_rider',
      labelEn: d.ownDeliveryLabelEn,
      labelBn: d.ownDeliveryLabelBn,
      baseFeeBdt: d.ownDeliveryFeeBdt,
      extraKgFeeBdt: d.ownDeliveryExtraKgFeeBdt,
      etaLabel: d.ownDeliveryEtaLabel,
      codAvailable: d.ownDeliveryCodAllowed,
      notes: `Covered by own rider: ${d.ownDeliveryDistricts.join(', ')}`,
    });
  } else if (d.homeDistrict.trim().toLowerCase() !== 'dhaka') {
    rows.push({
      key: 'home_district',
      labelEn: `${d.sameDistrictRule.labelEn} (${d.homeDistrict})`,
      labelBn: `${d.sameDistrictRule.labelBn} (${d.homeDistrict})`,
      baseFeeBdt: d.sameDistrictRule.baseFeeBdt,
      extraKgFeeBdt: d.sameDistrictRule.extraKgFeeBdt,
      etaLabel: d.sameDistrictRule.etaLabel,
      codAvailable: d.sameDistrictRule.codAvailable,
      notes: `Local dispatch inside ${d.homeDistrict}.`,
    });
  }

  if (d.nearbyDistricts.length > 0) {
    rows.push({
      key: 'nearby_district',
      labelEn: d.nearbyZoneRule.labelEn,
      labelBn: d.nearbyZoneRule.labelBn,
      baseFeeBdt: d.nearbyZoneRule.baseFeeBdt,
      extraKgFeeBdt: d.nearbyZoneRule.extraKgFeeBdt,
      etaLabel: d.nearbyZoneRule.etaLabel,
      codAvailable: d.nearbyZoneRule.codAvailable,
      notes: d.nearbyDistricts.join(', '),
    });
  }

  rows.push({
    key: 'inside_dhaka',
    labelEn: d.dhakaMetroRule.labelEn,
    labelBn: d.dhakaMetroRule.labelBn,
    baseFeeBdt: d.dhakaMetroRule.baseFeeBdt,
    extraKgFeeBdt: d.dhakaMetroRule.extraKgFeeBdt,
    etaLabel: d.dhakaMetroRule.etaLabel,
    codAvailable: d.dhakaMetroRule.codAvailable,
    notes: d.openBoxCheckEnabled ? 'Open-box check before paying rider.' : 'Standard doorstep delivery.',
  });
  rows.push({
    key: 'sub_dhaka',
    labelEn: d.subDhakaRule.labelEn,
    labelBn: d.subDhakaRule.labelBn,
    baseFeeBdt: d.subDhakaRule.baseFeeBdt,
    extraKgFeeBdt: d.subDhakaRule.extraKgFeeBdt,
    etaLabel: d.subDhakaRule.etaLabel,
    codAvailable: d.subDhakaRule.codAvailable,
    notes: 'Gazipur, Narayanganj, Savar, Manikganj, Munshiganj.',
  });
  rows.push({
    key: 'outside_dhaka',
    labelEn: d.outsideZoneRule.labelEn,
    labelBn: d.outsideZoneRule.labelBn,
    baseFeeBdt: d.outsideZoneRule.baseFeeBdt,
    extraKgFeeBdt: d.outsideZoneRule.extraKgFeeBdt,
    etaLabel: d.outsideZoneRule.etaLabel,
    codAvailable: d.outsideZoneRule.codAvailable,
    notes: 'Nationwide 64-district courier coverage.',
  });

  for (const ov of d.districtOverrides) {
    rows.push({
      key: `override-${ov.id}`,
      labelEn: `${ov.district}${ov.label ? ` — ${ov.label}` : ''}`,
      labelBn: `${ov.district}${ov.label ? ` — ${ov.label}` : ''}`,
      baseFeeBdt: ov.baseFeeBdt,
      extraKgFeeBdt: ov.extraKgFeeBdt,
      etaLabel: ov.etaLabel,
      codAvailable: ov.codAvailable,
      notes: ov.useOwnRider ? 'Custom override (Own Rider).' : 'Custom district rate override.',
    });
  }

  return rows;
}

const VALID_DISTRICT_NAMES = new Set(ALL_BD_DISTRICTS.map((d) => d.district));

function num(v: unknown, fallback: number, min = 0, max = 1_000_000): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function str(v: unknown, fallback: string, maxLen = 400): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().slice(0, maxLen);
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function districtList(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return fallback;
  const out = Array.from(
    new Set(
      v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter((x) => VALID_DISTRICT_NAMES.has(x))
    )
  );
  return out;
}

function sanitizeZoneRule(raw: unknown, fallback: ZoneRateConfig): ZoneRateConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ZoneRateConfig>;
  return {
    labelEn: str(r.labelEn, fallback.labelEn, 100) || fallback.labelEn,
    labelBn: str(r.labelBn, fallback.labelBn, 100) || fallback.labelBn,
    baseFeeBdt: Math.round(num(r.baseFeeBdt, fallback.baseFeeBdt, 0, 5000)),
    extraKgFeeBdt: Math.round(num(r.extraKgFeeBdt, fallback.extraKgFeeBdt, 0, 2000)),
    etaLabel: str(r.etaLabel, fallback.etaLabel, 60) || fallback.etaLabel,
    codAvailable: bool(r.codAvailable, fallback.codAvailable),
  };
}

export function sanitizeStoreSettings(input: unknown, current: StoreSettings): StoreSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const s = (raw.store && typeof raw.store === 'object' ? raw.store : {}) as Partial<StoreSettings['store']>;
  const d = (raw.delivery && typeof raw.delivery === 'object' ? raw.delivery : {}) as Partial<StoreSettings['delivery']>;
  const c = (raw.couriers && typeof raw.couriers === 'object' ? raw.couriers : {}) as Partial<StoreSettings['couriers']>;
  const p = (raw.payments && typeof raw.payments === 'object' ? raw.payments : {}) as Partial<StoreSettings['payments']>;
  const pol = (raw.policies && typeof raw.policies === 'object' ? raw.policies : {}) as Partial<StoreSettings['policies']>;

  const rawHome = str(d.homeDistrict, current.delivery.homeDistrict, 50);
  const homeDistrict = VALID_DISTRICT_NAMES.has(rawHome) ? rawHome : current.delivery.homeDistrict;

  const overridesRaw = Array.isArray(d.districtOverrides) ? d.districtOverrides : current.delivery.districtOverrides;
  const districtOverrides: DistrictRateOverride[] = overridesRaw
    .slice(0, 64)
    .filter((item): item is DistrictRateOverride => Boolean(item && typeof item === 'object'))
    .map((ov, idx) => ({
      id: str(ov.id, `ov-${idx + 1}`, 40) || `ov-${idx + 1}`,
      district: VALID_DISTRICT_NAMES.has(str(ov.district, '', 50)) ? str(ov.district, '', 50) : 'Dhaka',
      label: str(ov.label, '', 80),
      baseFeeBdt: Math.round(num(ov.baseFeeBdt, 60, 0, 5000)),
      extraKgFeeBdt: Math.round(num(ov.extraKgFeeBdt, 20, 0, 2000)),
      etaLabel: str(ov.etaLabel, '1–3 Days', 60) || '1–3 Days',
      useOwnRider: bool(ov.useOwnRider, false),
      codAvailable: bool(ov.codAvailable, true),
    }));

  const allowedDefaultProviders = ['steadfast', 'pathao', 'redx', 'own_rider'] as const;
  const defaultProvider = allowedDefaultProviders.includes(
    c.defaultProvider as (typeof allowedDefaultProviders)[number]
  )
    ? (c.defaultProvider as StoreSettings['couriers']['defaultProvider'])
    : current.couriers.defaultProvider;

  return {
    store: {
      storeName: str(s.storeName, current.store.storeName, 80) || current.store.storeName,
      logoUrl: str(s.logoUrl, current.store.logoUrl ?? '', 500),
      taglineEn: str(s.taglineEn, current.store.taglineEn, 140),
      taglineBn: str(s.taglineBn, current.store.taglineBn, 140),
      helplinePhone: str(s.helplinePhone, current.store.helplinePhone, 60),
      whatsappNumber: str(s.whatsappNumber, current.store.whatsappNumber, 24).replace(/[^\d]/g, '') || current.store.whatsappNumber,
      supportEmail: str(s.supportEmail, current.store.supportEmail, 120),
      addressEn: str(s.addressEn, current.store.addressEn, 240),
      addressBn: str(s.addressBn, current.store.addressBn, 240),
      businessHours: str(s.businessHours, current.store.businessHours, 100),
      tradeLicenseNo: str(s.tradeLicenseNo, current.store.tradeLicenseNo, 80),
      facebookPageUrl: str(s.facebookPageUrl, current.store.facebookPageUrl, 200),
      metaPixelId: str(s.metaPixelId, current.store.metaPixelId ?? '', 32).replace(/[^\d]/g, ''),
      gtmId: str(s.gtmId, current.store.gtmId ?? '', 32).toUpperCase(),
      ga4MeasurementId: str(s.ga4MeasurementId, current.store.ga4MeasurementId ?? '', 32).toUpperCase(),
      invoiceFooterNote: str(s.invoiceFooterNote, current.store.invoiceFooterNote, 240),
      promoBannerCoupon: str(s.promoBannerCoupon, current.store.promoBannerCoupon, 24).toUpperCase(),
    },
    delivery: {
      homeDistrict,
      freeDeliveryEnabled: bool(d.freeDeliveryEnabled, current.delivery.freeDeliveryEnabled),
      freeDeliveryThresholdBdt: Math.round(num(d.freeDeliveryThresholdBdt, current.delivery.freeDeliveryThresholdBdt, 0, 100000)),
      sameDayCutoffHour: Math.round(num(d.sameDayCutoffHour, current.delivery.sameDayCutoffHour, 0, 23)),
      openBoxCheckEnabled: bool(d.openBoxCheckEnabled, current.delivery.openBoxCheckEnabled),
      ownDeliveryEnabled: bool(d.ownDeliveryEnabled, current.delivery.ownDeliveryEnabled),
      ownDeliveryLabelEn: str(d.ownDeliveryLabelEn, current.delivery.ownDeliveryLabelEn, 80),
      ownDeliveryLabelBn: str(d.ownDeliveryLabelBn, current.delivery.ownDeliveryLabelBn, 80),
      ownDeliveryFeeBdt: Math.round(num(d.ownDeliveryFeeBdt, current.delivery.ownDeliveryFeeBdt, 0, 2000)),
      ownDeliveryExtraKgFeeBdt: Math.round(num(d.ownDeliveryExtraKgFeeBdt, current.delivery.ownDeliveryExtraKgFeeBdt, 0, 1000)),
      ownDeliveryEtaLabel: str(d.ownDeliveryEtaLabel, current.delivery.ownDeliveryEtaLabel, 60),
      ownDeliveryDistricts: districtList(d.ownDeliveryDistricts, current.delivery.ownDeliveryDistricts),
      ownDeliveryCodAllowed: bool(d.ownDeliveryCodAllowed, current.delivery.ownDeliveryCodAllowed),
      sameDistrictRule: sanitizeZoneRule(d.sameDistrictRule, current.delivery.sameDistrictRule),
      nearbyDistricts: districtList(d.nearbyDistricts, current.delivery.nearbyDistricts),
      nearbyZoneRule: sanitizeZoneRule(d.nearbyZoneRule, current.delivery.nearbyZoneRule),
      dhakaMetroRule: sanitizeZoneRule(d.dhakaMetroRule, current.delivery.dhakaMetroRule),
      subDhakaRule: sanitizeZoneRule(d.subDhakaRule, current.delivery.subDhakaRule),
      outsideZoneRule: sanitizeZoneRule(d.outsideZoneRule, current.delivery.outsideZoneRule),
      districtOverrides,
      codChargePct: Math.round(num(d.codChargePct, current.delivery.codChargePct, 0, 10) * 100) / 100,
    },
    couriers: {
      defaultProvider,
      enableSteadfast: bool(c.enableSteadfast, current.couriers.enableSteadfast),
      enablePathao: bool(c.enablePathao, current.couriers.enablePathao),
      enableRedx: bool(c.enableRedx, current.couriers.enableRedx),
      enableOwnRider: bool(c.enableOwnRider, current.couriers.enableOwnRider),
      liveChargeQuoteEnabled: bool(c.liveChargeQuoteEnabled, current.couriers.liveChargeQuoteEnabled),
      pathaoStoreId: str(c.pathaoStoreId, current.couriers.pathaoStoreId, 40).replace(/[^\d]/g, ''),
      redxPickupAreaId: str(c.redxPickupAreaId, current.couriers.redxPickupAreaId, 40).replace(/[^\d]/g, ''),
      steadfastNote: str(c.steadfastNote, current.couriers.steadfastNote, 200),
    },
    payments: {
      codEnabled: bool(p.codEnabled, current.payments.codEnabled),
      partialCodEnabled: bool(p.partialCodEnabled, current.payments.partialCodEnabled),
      bkashEnabled: bool(p.bkashEnabled, current.payments.bkashEnabled),
      nagadEnabled: bool(p.nagadEnabled, current.payments.nagadEnabled),
      sslcommerzEnabled: bool(p.sslcommerzEnabled, current.payments.sslcommerzEnabled),
      prepaidDiscountBdt: Math.round(num(p.prepaidDiscountBdt, current.payments.prepaidDiscountBdt, 0, 2000)),
      partialCodAdvanceMode:
        p.partialCodAdvanceMode === 'fixed_amount' ? 'fixed_amount' : 'delivery_fee',
      partialCodFixedAdvanceBdt: Math.round(num(p.partialCodFixedAdvanceBdt, current.payments.partialCodFixedAdvanceBdt, 0, 10000)),
      bkashMerchantNumber: str(p.bkashMerchantNumber, current.payments.bkashMerchantNumber, 24),
      nagadMerchantNumber: str(p.nagadMerchantNumber, current.payments.nagadMerchantNumber, 24),
      paymentInstructionNote: str(p.paymentInstructionNote, current.payments.paymentInstructionNote, 260),
      codRiskCheckEnabled: bool(p.codRiskCheckEnabled, current.payments.codRiskCheckEnabled),
      riskAutoPartialAboveBdt: Math.round(num(p.riskAutoPartialAboveBdt, current.payments.riskAutoPartialAboveBdt, 0, 500000)),
      riskSuccessRateThresholdPct: Math.round(num(p.riskSuccessRateThresholdPct, current.payments.riskSuccessRateThresholdPct, 0, 100)),
      guestCheckoutEnabled: bool(p.guestCheckoutEnabled, current.payments.guestCheckoutEnabled),
      minOrderBdt: Math.round(num(p.minOrderBdt, current.payments.minOrderBdt, 0, 100000)),
      maxCodOrderBdt: Math.round(num(p.maxCodOrderBdt, current.payments.maxCodOrderBdt, 0, 500000)),
      vatEnabled: bool(p.vatEnabled, current.payments.vatEnabled),
      vatPct: Math.round(num(p.vatPct, current.payments.vatPct, 0, 30) * 100) / 100,
    },
    policies: {
      defaultLocale: pol.defaultLocale === 'bn' ? 'bn' : 'en',
      returnWindowDays: Math.round(num(pol.returnWindowDays, current.policies.returnWindowDays, 0, 60)),
      aboutSummary: str(pol.aboutSummary, current.policies.aboutSummary, 1000),
      exchangePolicySummary: str(pol.exchangePolicySummary, current.policies.exchangePolicySummary, 1000),
      privacyPolicySummary: str(pol.privacyPolicySummary, current.policies.privacyPolicySummary, 1000),
      termsSummary: str(pol.termsSummary, current.policies.termsSummary, 1000),
      announcementBarEnabled: bool(pol.announcementBarEnabled, current.policies.announcementBarEnabled),
      announcementBarText: str(pol.announcementBarText, current.policies.announcementBarText, 180),
      metaTitle: str(pol.metaTitle, current.policies.metaTitle, 120),
      metaDescription: str(pol.metaDescription, current.policies.metaDescription, 240),
      smsOrderConfirmEnabled: bool(pol.smsOrderConfirmEnabled, current.policies.smsOrderConfirmEnabled),
      smsTrackingEnabled: bool(pol.smsTrackingEnabled, current.policies.smsTrackingEnabled),
    },
    updatedAt: new Date().toISOString(),
  };
}
