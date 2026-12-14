/**
 * Demo data for the test sellers (matched by e-mail) — see ./seed.ts.
 *
 * Every photo is free to use: CC0 or public domain (StockSnap, rawpixel public-domain museum
 * scans, the WordPress photo directory, Flickr CC0 / Public Domain Mark). Nothing is generated.
 * Photos showing a real brand's logo were left out, since the brands below are made up.
 * PANs, GSTINs, bank accounts and addresses are fictional test values.
 */
import { BankAccountType, BusinessType, Gender } from '@prisma/client';

export interface DemoImage {
  url: string;
  /** Who made it and under which licence — kept for attribution. */
  credit: string;
}

export interface DemoProduct {
  /** brand_style_code; also how a re-run recognises a product it already created. */
  styleCode: string;
  title: string;
  description: string;
  /** Article-type slug (categories.slug). */
  category: string;
  gender: Gender;
  baseColour: string;
  /** Falls back to the category's default HSN. */
  hsn?: string;
  attributes?: Record<string, string | number | boolean | string[]>;
  sizes: string[];
  mrp: number;
  price: number;
  images: DemoImage[];
  packageWeightGrams: number;
  /** length × breadth × height, cm */
  packageCm: [number, number, number];
}

export interface DemoSeller {
  email: string;
  /** Only used when the seller has no PAN yet. */
  pan: string;
  businessType: BusinessType;
  /** Only changed while the seller has none (proprietors keep their own name). */
  legalName?: string;
  /** Store name shown to buyers. */
  displayName: string;
  registeredAddress: {
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
  };
  /** Number on the certificate of incorporation, for companies. */
  cin?: string;
  /** Only used when the seller has no bank account yet. */
  bank: {
    bankName: string;
    ifscCode: string;
    accountNumber: string;
    accountType: BankAccountType;
  };
  /** Category slugs (master or sub level) to request, when the seller has requested none. */
  categories: string[];
  brand: { name: string; description: string };
  products: DemoProduct[];
}

const stocksnap = (id: string, by: string): DemoImage => ({
  url: `https://cdn.stocksnap.io/img-thumbs/960w/${id}.jpg`,
  credit: `${by}, StockSnap (CC0) https://stocksnap.io/photo/${id}`,
});
const rawpixel = (path: string, page: string, by = 'rawpixel'): DemoImage => ({
  url: `https://images.rawpixel.com/editor_1024/${path}.jpg`,
  credit: `${by} via rawpixel (CC0 public domain) https://www.rawpixel.com/image/${page}`,
});
const wordpress = (path: string, page: string, by: string): DemoImage => ({
  url: `https://pd.w.org/${path}`,
  credit: `${by}, WordPress Photo Directory (CC0) https://wordpress.org/photos/photo/${page}/`,
});
const flickr = (
  path: string,
  page: string,
  by: string,
  licence: 'CC0' | 'Public Domain Mark',
): DemoImage => ({
  url: `https://live.staticflickr.com/${path}`,
  credit: `${by}, Flickr (${licence}) https://www.flickr.com/photos/${page}`,
});

const UK_WOMEN = ['UK 5', 'UK 6', 'UK 7', 'UK 8'];
const UK_MEN = ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];
const UK_UNISEX = ['UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10'];
const FREE = ['Free Size'];
const SHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

const SHOE_BOX: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 900,
  packageCm: [33, 21, 12],
};
const SLIPPER_PACK: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 350,
  packageCm: [30, 12, 6],
};
const SAREE_PACK: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 700,
  packageCm: [35, 28, 5],
};
const BAG_PACK: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 800,
  packageCm: [40, 32, 12],
};
const SMALL_BOX: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 150,
  packageCm: [12, 10, 6],
};
const SHIRT_PACK: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 300,
  packageCm: [30, 24, 3],
};
const JEANS_PACK: Pick<DemoProduct, 'packageWeightGrams' | 'packageCm'> = {
  packageWeightGrams: 600,
  packageCm: [36, 28, 5],
};

const SHIRT_CARE = 'Machine wash cold with similar colours; do not bleach';
const JEANS_CARE = 'Machine wash cold, inside out; dry in shade';

export const DEMO_SELLERS: DemoSeller[] = [
  // ------------------------------------------------------------- footwear
  {
    email: 'aarav.mehta.test@example.com',
    pan: 'ABCPM1234D',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'StrideUp Footwear',
    registeredAddress: {
      addressLine1: 'Unit 7, Andheri Industrial Estate',
      addressLine2: 'Off Veera Desai Road, Andheri West',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400053',
    },
    bank: {
      bankName: 'HDFC Bank',
      ifscCode: 'HDFC0001234',
      accountNumber: '50100123456781',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['footwear'],
    brand: {
      name: 'StrideUp',
      description: 'Running shoes, flip-flops and sliders for every day.',
    },
    products: [
      {
        styleCode: 'SU-RUN-MAG',
        title: 'StrideUp Women Magenta Knit Lace-Up Running Shoes',
        description:
          'Lightweight running shoes with a breathable knit upper, padded collar and a cushioned EVA sole that soaks up impact on long runs and gym days.',
        category: 'sports-shoes',
        gender: Gender.WOMEN,
        baseColour: 'Magenta',
        hsn: '6404',
        attributes: {
          upper_material: 'Mesh',
          sole_material: 'EVA',
          closure: 'Lace-Ups',
          occasion: ['Sports', 'Casual'],
        },
        sizes: UK_WOMEN,
        mrp: 2999,
        price: 1799,
        images: [stocksnap('DAVLOF8C3R', 'Kristin Hardwick')],
        ...SHOE_BOX,
      },
      {
        styleCode: 'SU-RUN-OWL',
        title: 'StrideUp Women Off-White & Lime Cushioned Running Shoes',
        description:
          'Everyday trainers with a mesh upper, lime accents and a springy cushioned midsole. A grippy outsole keeps you steady on city pavements.',
        category: 'sports-shoes',
        gender: Gender.WOMEN,
        baseColour: 'Off White',
        hsn: '6404',
        attributes: {
          upper_material: 'Mesh',
          sole_material: 'EVA',
          closure: 'Lace-Ups',
          occasion: ['Sports'],
        },
        sizes: UK_WOMEN,
        mrp: 3299,
        price: 1999,
        images: [stocksnap('7SOVYEAFVL', 'Burst')],
        ...SHOE_BOX,
      },
      {
        styleCode: 'SU-FF-AZT',
        title: 'StrideUp Unisex Multicolour Aztec Woven-Strap Flip-Flops',
        description:
          'Colourful flip-flops with a woven Aztec-pattern footbed and soft fabric straps. Light, quick-drying and made for beach days.',
        category: 'flip-flops',
        gender: Gender.UNISEX,
        baseColour: 'Multi',
        hsn: '6402',
        sizes: UK_UNISEX,
        mrp: 799,
        price: 449,
        images: [
          rawpixel(
            'cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL2ZyZm9vdHdlYXJfZmxpcF9mbG9wc19zdW1tZXItaW1hZ2Uta3liZGtvMTMuanBn',
            '6037100',
          ),
        ],
        ...SLIPPER_PACK,
      },
      {
        styleCode: 'SU-FF-BLK',
        title: 'StrideUp Men Black Everyday Flip-Flops',
        description:
          'Classic thong flip-flops with a contoured rubber footbed and slim black straps. Water-friendly and easy to slip on.',
        category: 'flip-flops',
        gender: Gender.MEN,
        baseColour: 'Black',
        hsn: '6402',
        sizes: UK_MEN,
        mrp: 599,
        price: 349,
        images: [
          wordpress(
            '2025/08/61368a0c197454d18.41156958-2048x1365.jpg',
            '61368a0c19',
            'Nilo Velez',
          ),
        ],
        ...SLIPPER_PACK,
      },
      {
        styleCode: 'SU-SLD-BLK',
        title: 'StrideUp Unisex Black Contoured Sliders',
        description:
          'One-strap sliders with a moulded footbed for arch support. Wear them to the pool, the beach or around the house.',
        category: 'flip-flops',
        gender: Gender.UNISEX,
        baseColour: 'Black',
        hsn: '6402',
        sizes: UK_UNISEX,
        mrp: 899,
        price: 549,
        images: [
          wordpress(
            '2025/08/647689246f86548f3.72178055-2048x1536.jpeg',
            '647689246f',
            'María Cortés',
          ),
        ],
        ...SLIPPER_PACK,
      },
    ],
  },
  {
    email: 'rohan.kulkarni.test@example.com',
    pan: 'ABCPK1234F',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Sahyadri Walk',
    registeredAddress: {
      addressLine1: 'Plot 22, Malviya Industrial Area',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302017',
    },
    bank: {
      bankName: 'Bank of Maharashtra',
      ifscCode: 'MAHB0000412',
      accountNumber: '60412398765',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['shoes'],
    brand: {
      name: 'Sahyadri Walk',
      description: 'Leather and canvas casual shoes made in Pune.',
    },
    products: [
      {
        styleCode: 'SW-BRG-TAN',
        title: 'Sahyadri Walk Men Tan Leather Wingtip Brogue Boots',
        description:
          'Hand-finished tan leather brogues with wingtip perforations, a padded ankle and a durable rubber sole. Dress them up or down.',
        category: 'casual-shoes',
        gender: Gender.MEN,
        baseColour: 'Tan',
        hsn: '6403',
        attributes: {
          upper_material: 'Leather',
          sole_material: 'Rubber',
          closure: 'Lace-Ups',
          occasion: ['Casual', 'Formal'],
        },
        sizes: UK_MEN,
        mrp: 4499,
        price: 2999,
        images: [stocksnap('DC246EC89C', 'Markus Spiske')],
        ...SHOE_BOX,
      },
      {
        styleCode: 'SW-LOF-BLK',
        title: 'Sahyadri Walk Men Black Leather Penny Loafers',
        description:
          'Polished black leather loafers with a penny strap, cushioned insole and a slip-resistant TPR sole. Smart enough for the office and weddings.',
        category: 'casual-shoes',
        gender: Gender.MEN,
        baseColour: 'Black',
        hsn: '6403',
        attributes: {
          upper_material: 'Leather',
          sole_material: 'TPR',
          closure: 'Slip-On',
          occasion: ['Formal', 'Party'],
        },
        sizes: UK_MEN,
        mrp: 3999,
        price: 2599,
        images: [stocksnap('I1GV6WICCT', 'Caio Resende')],
        ...SHOE_BOX,
      },
      {
        styleCode: 'SW-CNV-NVY',
        title: 'Sahyadri Walk Unisex Navy Canvas Low-Top Sneakers',
        description:
          'Classic navy canvas sneakers with white laces and a vulcanised rubber sole. A wardrobe staple that goes with jeans, chinos and shorts.',
        category: 'casual-shoes',
        gender: Gender.UNISEX,
        baseColour: 'Navy Blue',
        hsn: '6404',
        attributes: {
          upper_material: 'Canvas',
          sole_material: 'Rubber',
          closure: 'Lace-Ups',
          occasion: ['Casual'],
        },
        sizes: UK_UNISEX,
        mrp: 1999,
        price: 1299,
        images: [stocksnap('3K5S13RPLL', 'Patrycja Tomaszczyk')],
        ...SHOE_BOX,
      },
      {
        styleCode: 'SW-CNV-WHT',
        title: 'Sahyadri Walk Women White Embellished Canvas Sneakers',
        description:
          'White canvas sneakers dotted with tiny sequins for a little sparkle, with a padded collar and a flexible rubber sole.',
        category: 'casual-shoes',
        gender: Gender.WOMEN,
        baseColour: 'White',
        hsn: '6404',
        attributes: {
          upper_material: 'Canvas',
          sole_material: 'Rubber',
          closure: 'Lace-Ups',
          occasion: ['Casual', 'Party'],
        },
        sizes: UK_WOMEN,
        mrp: 2299,
        price: 1499,
        images: [stocksnap('U20YIXFQBC', 'Kristin Hardwick')],
        ...SHOE_BOX,
      },
    ],
  },
  {
    email: 'ananya.chatterjee.test@example.com',
    pan: 'ABCPC4821K',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Bela Heels',
    registeredAddress: {
      addressLine1: '14/2, Park Street, 3rd Floor',
      city: 'Kolkata',
      state: 'West Bengal',
      pincode: '700016',
    },
    bank: {
      bankName: 'HDFC Bank',
      ifscCode: 'HDFC0004821',
      accountNumber: '50100482193761',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['sandals-heels'],
    brand: {
      name: 'Bela',
      description: 'Statement heels and party footwear from Kolkata.',
    },
    products: [
      {
        styleCode: 'BL-PMP-BLU',
        title: 'Bela Women Royal Blue Textured Pointed-Toe Stiletto Pumps',
        description:
          'Royal blue pumps with a textured upper, a sleek pointed toe and a 10 cm stiletto heel. A cushioned insole keeps you dancing longer.',
        category: 'heels',
        gender: Gender.WOMEN,
        baseColour: 'Blue',
        hsn: '6404',
        sizes: UK_WOMEN,
        mrp: 2799,
        price: 1699,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvZnJzdGlsZXR0b3Nfc2hvZXNfaGVlbHNfYnJpZGFsLWltYWdlLWt5YmNxeWY1LmpwZw',
            '6032332',
          ),
        ],
        ...SHOE_BOX,
      },
      {
        styleCode: 'BL-PTO-CRM',
        title: 'Bela Women Cream Satin Peep-Toe Heels with Bow',
        description:
          'Cream satin peep-toe heels finished with a soft bow at the toe. Made for weddings, receptions and festive evenings.',
        category: 'heels',
        gender: Gender.WOMEN,
        baseColour: 'Cream',
        hsn: '6404',
        sizes: UK_WOMEN,
        mrp: 3199,
        price: 1999,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvYTAwNS1zY290dHctNTEuanBn',
            '430797',
            'Scott Webb',
          ),
        ],
        ...SHOE_BOX,
      },
      {
        styleCode: 'BL-PMP-NUD',
        title: 'Bela Women Nude Metallic Stiletto Pumps',
        description:
          'Nude pumps with a soft metallic sheen that lengthen the leg and go with almost any outfit, from office wear to party dresses.',
        category: 'heels',
        gender: Gender.WOMEN,
        baseColour: 'Nude',
        hsn: '6402',
        sizes: UK_WOMEN,
        mrp: 2499,
        price: 1549,
        images: [stocksnap('CE71D332AF', 'Ryan McGuire')],
        ...SHOE_BOX,
      },
    ],
  },

  // ---------------------------------------------------------------- bags
  {
    email: 'priya.nair.test@example.com',
    pan: 'ABCPN1234F',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Malabar Carry Co.',
    registeredAddress: {
      addressLine1: 'Office 12, Kamala Mills Compound',
      addressLine2: 'Senapati Bapat Marg, Lower Parel',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400013',
    },
    bank: {
      bankName: 'Federal Bank',
      ifscCode: 'FDRL0001234',
      accountNumber: '12340200004567',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['bags'],
    brand: {
      name: 'Malabar Carry',
      description: 'Leather and canvas handbags crafted in Kerala.',
    },
    products: [
      {
        styleCode: 'MC-SAT-BLK',
        title: 'Malabar Carry Women Black Leather Satchel Handbag',
        description:
          'A structured black leather satchel with twin top handles, a zip-top main compartment and an inside pocket for your phone and keys.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Black',
        sizes: FREE,
        mrp: 3499,
        price: 2299,
        images: [
          flickr(
            '5829/21495808528_6f129e3c6b_b.jpg',
            '132740829@N02/21495808528',
            'Make It Kenya',
            'Public Domain Mark',
          ),
        ],
        ...BAG_PACK,
      },
      {
        styleCode: 'MC-TOT-BLU',
        title:
          'Malabar Carry Women Royal Blue Canvas Tote with Tan Leather Trim',
        description:
          'A roomy royal blue canvas tote trimmed in tan leather, with rolled top handles and a detachable shoulder strap. Fits a laptop, a water bottle and more.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Blue',
        sizes: FREE,
        mrp: 2799,
        price: 1899,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTAzL2ZyMjAxNV8wOV8yNF9sdXh1cnlfMjgtaW1hZ2UuanBn',
            '8811951',
            'Make It Kenya',
          ),
          flickr(
            '5649/21062663903_6d5b27a825_b.jpg',
            '132740829@N02/21062663903',
            'Make It Kenya',
            'Public Domain Mark',
          ),
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTAzL2ZyMjAxNV8wOV8yNF9sdXh1cnlfMjYtaW1hZ2UuanBn',
            '8811956',
            'Make It Kenya',
          ),
        ],
        ...BAG_PACK,
      },
      {
        styleCode: 'MC-SLG-FLR',
        title:
          'Malabar Carry Women Black Floral Print Sling Bag with Chain Strap',
        description:
          'A compact black sling bag in a tropical floral print, with a push-lock flap and a slim chain strap. Just right for evenings out.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Black',
        sizes: FREE,
        mrp: 1999,
        price: 1199,
        images: [
          stocksnap('ZUHVDUIUWN', 'Beauty and Fashion'),
          stocksnap('PFBQDTSBVE', 'Travel Adventures'),
        ],
        ...BAG_PACK,
      },
    ],
  },
  {
    email: 'sneha.patel.test@example.com',
    pan: 'ABCPP3609T',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Kora Craft',
    registeredAddress: {
      addressLine1: 'No. 42, 12th Main, HAL 2nd Stage',
      addressLine2: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560038',
    },
    bank: {
      bankName: 'Canara Bank',
      ifscCode: 'CNRB0003609',
      accountNumber: '3609101004582',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['bags'],
    brand: {
      name: 'Kora Craft',
      description: 'Handwoven rattan, straw and boho bags.',
    },
    products: [
      {
        styleCode: 'KC-RTN-NAT',
        title: 'Kora Craft Women Natural Round Rattan Crossbody Bag',
        description:
          'A hand-woven round rattan bag with a buckled leather flap and a long crossbody strap. Light, sturdy and perfect for holidays.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Brown',
        sizes: FREE,
        mrp: 1799,
        price: 1099,
        images: [
          flickr(
            '1741/40776081110_e606152404_b.jpg',
            '157635012@N07/40776081110',
            'Artem Beliaikin',
            'CC0',
          ),
          flickr(
            '1823/28634261097_3e84d04f53_b.jpg',
            '157635012@N07/28634261097',
            'Artem Beliaikin',
            'CC0',
          ),
        ],
        ...BAG_PACK,
      },
      {
        styleCode: 'KC-STR-BGE',
        title:
          'Kora Craft Women Beige Straw Round Tote Bag with Leather Handles',
        description:
          'A big round tote woven from natural straw, with tan leather handles. Carries a beach towel, a book and the day’s shopping.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Beige',
        sizes: FREE,
        mrp: 1599,
        price: 949,
        images: [stocksnap('JECZQ1QNZM', 'Beauty and Fashion')],
        ...BAG_PACK,
      },
      {
        styleCode: 'KC-BPK-TPE',
        title: 'Kora Craft Women Taupe Faux-Leather Mini Backpack',
        description:
          'A soft taupe mini backpack in vegan leather with a drawstring top, a magnetic flap and adjustable straps.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'Taupe',
        sizes: FREE,
        mrp: 2199,
        price: 1399,
        images: [stocksnap('BKSLYECRJN', 'Studio 7042')],
        ...BAG_PACK,
      },
      {
        styleCode: 'KC-RTN-WHT',
        title:
          'Kora Craft Women White Rattan Round Sling Bag with Embroidered Motif',
        description:
          'A white round rattan sling with a colourful embroidered centre motif and a slim leather strap. A happy boho accent for summer outfits.',
        category: 'handbags',
        gender: Gender.WOMEN,
        baseColour: 'White',
        sizes: FREE,
        mrp: 1899,
        price: 1149,
        images: [
          flickr(
            '1787/42448810905_c40d91751d_b.jpg',
            '157635012@N07/42448810905',
            'Artem Beliaikin',
            'CC0',
          ),
        ],
        ...BAG_PACK,
      },
    ],
  },

  // ------------------------------------------------------------- sarees
  {
    email: 'vikram.singh.test@example.com',
    pan: 'ABCPS5932L',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Rajputana Weaves',
    registeredAddress: {
      addressLine1: '21, Johari Bazaar',
      addressLine2: 'Near Hawa Mahal',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302003',
    },
    bank: {
      bankName: 'ICICI Bank',
      ifscCode: 'ICIC0005932',
      accountNumber: '059301004826',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['ethnic-wear'],
    brand: {
      name: 'Rajputana Weaves',
      description: 'Handwoven and hand-printed sarees from Jaipur artisans.',
    },
    products: [
      {
        styleCode: 'RW-SAR-IKT',
        title: 'Rajputana Weaves Women Red Ikat Silk Blend Saree',
        description:
          'A rich red ikat saree with tie-dyed paisley and floral motifs and a woven geometric pallu. Comes with an unstitched blouse piece.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Red',
        hsn: '5007',
        attributes: {
          fabric: 'Silk Blend',
          saree_type: 'Daily Wear',
          blouse_piece: true,
          border: 'Woven',
          saree_length_m: 5.5,
          occasion: ['Festive', 'Casual'],
        },
        sizes: FREE,
        mrp: 5499,
        price: 3499,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTA3L21pYTk3OTQ4LWltYWdlLmpwZw',
            '7451298',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'RW-SAR-IND',
        title:
          'Rajputana Weaves Women Indigo Hand Block-Print Cotton Saree with Red Border',
        description:
          'A soft cotton saree in indigo, hand block-printed with small motifs and framed by a deep red border. Breathable for daily wear in summer.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Indigo',
        hsn: '5208',
        attributes: {
          fabric: 'Cotton',
          saree_type: 'Daily Wear',
          blouse_piece: true,
          border: 'Woven',
          saree_length_m: 5.5,
          occasion: ['Casual', 'Formal'],
        },
        sizes: FREE,
        mrp: 2499,
        price: 1599,
        images: [
          rawpixel(
            'cHJpdmF0ZS9zdGF0aWMvZmlsZXMvd2Vic2l0ZS8yMDIyLTA5L21ldDQ0NjgxMC1pbWFnZS5qcGc',
            '8184293',
            'The Metropolitan Museum of Art',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'RW-SAR-RST',
        title: 'Rajputana Weaves Women Rust Red Striped Chanderi Saree',
        description:
          'A light Chanderi saree in rust red with fine woven stripes and a contrast striped border. Graceful drape for pujas and festive lunches.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Rust',
        hsn: '5007',
        attributes: {
          fabric: 'Silk Blend',
          saree_type: 'Chanderi',
          blouse_piece: true,
          border: 'Woven',
          saree_length_m: 5.5,
          occasion: ['Festive'],
        },
        sizes: FREE,
        mrp: 3999,
        price: 2699,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTEyL2FpYzUwMDE2LWltYWdlLmpwZw',
            '9004780',
            'Art Institute of Chicago',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'RW-SAR-WIN',
        title: 'Rajputana Weaves Women Wine Banarasi Silk Saree with Zari Buta',
        description:
          'A heavy wine-coloured Banarasi silk saree woven all over with silver zari butas and a contrasting mint pallu. Made for weddings.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Wine',
        hsn: '5007',
        attributes: {
          fabric: 'Pure Silk',
          saree_type: 'Banarasi',
          blouse_piece: true,
          border: 'Zari',
          saree_length_m: 6.3,
          occasion: ['Wedding', 'Festive'],
        },
        sizes: FREE,
        mrp: 8999,
        price: 6499,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTA4L2xyL21pYTE0NTM1LWltYWdlLmpwZw',
            '7656160',
          ),
        ],
        ...SAREE_PACK,
      },
    ],
  },
  {
    email: 'meera.iyer.test@example.com',
    pan: 'ABCCK1487R',
    businessType: BusinessType.PRIVATE_LIMITED,
    legalName: 'Kaveri Silk House Private Limited',
    displayName: 'Kaveri Silk House',
    cin: 'U17110TN2019PTC128734',
    registeredAddress: {
      addressLine1: '18, Usman Road',
      addressLine2: 'T. Nagar',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600017',
    },
    bank: {
      bankName: 'Indian Overseas Bank',
      ifscCode: 'IOBA0001487',
      accountNumber: '148702000019274',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['ethnic-wear'],
    brand: {
      name: 'Kaveri Silks',
      description: 'Kanjeevaram and pure silk sarees woven in Tamil Nadu.',
    },
    products: [
      {
        styleCode: 'KS-KJV-MAG',
        title:
          'Kaveri Silks Women Magenta Kanjeevaram Silk Saree with Paisley Zari Pallu',
        description:
          'A magenta Kanjeevaram in pure mulberry silk, with a gold zari border, a row of paisleys and a richly woven pallu. An heirloom for weddings.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Magenta',
        hsn: '5007',
        attributes: {
          fabric: 'Pure Silk',
          saree_type: 'Kanjeevaram',
          blouse_piece: true,
          border: 'Zari',
          saree_length_m: 6.3,
          occasion: ['Wedding', 'Festive'],
        },
        sizes: FREE,
        mrp: 14999,
        price: 11499,
        images: [
          rawpixel(
            'cHJpdmF0ZS9zdGF0aWMvZmlsZXMvd2Vic2l0ZS8yMDIyLTA5L21ldDg2MTU3LWltYWdlLmpwZw',
            '7974841',
            'The Metropolitan Museum of Art',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'KS-KJV-PUR',
        title:
          'Kaveri Silks Women Purple Kanjeevaram Silk Saree with Silver Zari Buta',
        description:
          'A royal purple silk saree scattered with silver zari butas, finished with a silver border and paisley corners.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Purple',
        hsn: '5007',
        attributes: {
          fabric: 'Pure Silk',
          saree_type: 'Kanjeevaram',
          blouse_piece: true,
          border: 'Zari',
          saree_length_m: 6.3,
          occasion: ['Wedding', 'Festive'],
        },
        sizes: FREE,
        mrp: 12999,
        price: 9499,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTA4L2xyL21pYTE0NTI5LWltYWdlLmpwZw',
            '7656171',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'KS-PTN-MST',
        title:
          'Kaveri Silks Women Mustard Paithani Silk Saree with Floral Border',
        description:
          'A sunny mustard saree with red woven butas and a broad red floral border. A cheerful pick for haldi and festive mornings.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Mustard',
        hsn: '5007',
        attributes: {
          fabric: 'Silk Blend',
          saree_type: 'Paithani',
          blouse_piece: true,
          border: 'Woven',
          saree_length_m: 6.3,
          occasion: ['Festive'],
        },
        sizes: FREE,
        mrp: 7999,
        price: 5499,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTAzL2NsZTE5MjUtLTQ5My1pbWFnZS5qcGc',
            '9648770',
            'Cleveland Museum of Art',
          ),
        ],
        ...SAREE_PACK,
      },
      {
        styleCode: 'KS-KJV-MRN',
        title: 'Kaveri Silks Women Maroon Silk Saree with Gold Zari Stripes',
        description:
          'A deep maroon silk saree crossed by fine gold zari stripes, with a gold border. Classic, elegant and easy to style.',
        category: 'sarees',
        gender: Gender.WOMEN,
        baseColour: 'Maroon',
        hsn: '5007',
        attributes: {
          fabric: 'Pure Silk',
          saree_type: 'Kanjeevaram',
          blouse_piece: true,
          border: 'Zari',
          saree_length_m: 6.3,
          occasion: ['Wedding'],
        },
        sizes: FREE,
        mrp: 10999,
        price: 7999,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTAzL2NsZTE5MTYxMjE4LWltYWdlLmpwZw',
            '9627403',
            'Cleveland Museum of Art',
          ),
        ],
        ...SAREE_PACK,
      },
    ],
  },

  // ---------------------------------------------------------- accessories
  {
    email: 'neha.joshi.test@example.com',
    pan: 'ABCPJ6043M',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Tara Jewels',
    registeredAddress: {
      addressLine1: '305, Shivalik Plaza, IIM Road',
      addressLine2: 'Ambawadi',
      city: 'Ahmedabad',
      state: 'Gujarat',
      pincode: '380015',
    },
    bank: {
      bankName: 'State Bank of India',
      ifscCode: 'SBIN0006043',
      accountNumber: '60432189057',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['jewellery'],
    brand: {
      name: 'Tara Jewels',
      description: 'Handcrafted fashion earrings from Ahmedabad.',
    },
    products: [
      {
        styleCode: 'TJ-EAR-GLD',
        title: 'Tara Jewels Gold-Toned Multi-Stone Chandelier Drop Earrings',
        description:
          'Gold-toned chandelier earrings set with garnet-red, moonstone and amethyst-coloured stones, ending in tumbled purple drops. Hook closure.',
        category: 'earrings',
        gender: Gender.WOMEN,
        baseColour: 'Gold',
        hsn: '7117',
        sizes: FREE,
        mrp: 1899,
        price: 1149,
        images: [
          rawpixel(
            'cHJpdmF0ZS9zdGF0aWMvZmlsZXMvd2Vic2l0ZS8yMDIzLTA0L3dhbTc3NDEwLWltYWdlLmpwZw',
            '10146244',
            'Walters Art Museum',
          ),
        ],
        ...SMALL_BOX,
      },
      {
        styleCode: 'TJ-EAR-BLU',
        title: 'Tara Jewels Blue & White Cameo Drop Earrings',
        description:
          'Teardrop earrings in cobalt blue with white cameo figures and garland detailing. A vintage-inspired pair for festive looks.',
        category: 'earrings',
        gender: Gender.WOMEN,
        baseColour: 'Blue',
        hsn: '7117',
        sizes: FREE,
        mrp: 1299,
        price: 799,
        images: [
          rawpixel(
            'cHJpdmF0ZS9zdGF0aWMvZmlsZXMvd2Vic2l0ZS8yMDIyLTEyL2FpYzY3NjEzLWltYWdlLmpwZw',
            '9054849',
            'Art Institute of Chicago',
          ),
        ],
        ...SMALL_BOX,
      },
      {
        styleCode: 'TJ-EAR-CTR',
        title: 'Tara Jewels Antique Bronze Citrine Crystal Drop Earrings',
        description:
          'Minimal drop earrings with a faceted citrine-coloured crystal in an antique bronze setting on a fish-hook wire. Light enough for all-day wear.',
        category: 'earrings',
        gender: Gender.WOMEN,
        baseColour: 'Yellow',
        hsn: '7117',
        sizes: FREE,
        mrp: 899,
        price: 549,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvZnJlYXJfamV3ZWxsZXJ5X2VhcnJpbmdfZWFycmluZ3MtaW1hZ2Uta3liZHI0OGsuanBn',
            '6038024',
          ),
        ],
        ...SMALL_BOX,
      },
      {
        styleCode: 'TJ-EAR-SLV',
        title: 'Tara Jewels Silver-Toned Spiral Heart Dangler Earrings',
        description:
          'Silver-toned heart danglers engraved with a spiral, on simple hook wires. A quirky everyday pair.',
        category: 'earrings',
        gender: Gender.WOMEN,
        baseColour: 'Silver',
        hsn: '7117',
        sizes: FREE,
        mrp: 799,
        price: 449,
        images: [stocksnap('GZ8PPR4HDG', 'Candace McDaniel')],
        ...SMALL_BOX,
      },
    ],
  },
  {
    email: 'arjun.reddy.test@example.com',
    pan: 'ABCPR9376Q',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Deccan Time',
    registeredAddress: {
      addressLine1: 'Plot 9, Road No. 36',
      addressLine2: 'Jubilee Hills',
      city: 'Hyderabad',
      state: 'Telangana',
      pincode: '500033',
    },
    bank: {
      bankName: 'HDFC Bank',
      ifscCode: 'HDFC0009376',
      accountNumber: '50200937648120',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['watches-wearables'],
    brand: {
      name: 'Deccan Time',
      description: 'Analog watches assembled in Hyderabad.',
    },
    products: [
      {
        styleCode: 'DT-WCH-BLK',
        title: 'Deccan Time Men Black Chronograph-Style Sports Watch',
        description:
          'A bold black sports watch with a chronograph-style dial, red accents and a textured silicone strap. Water resistant to 50 m.',
        category: 'watches',
        gender: Gender.MEN,
        baseColour: 'Black',
        sizes: FREE,
        mrp: 3999,
        price: 2499,
        images: [
          wordpress(
            '2026/06/2636a294ea5d25431.90224721-1536x2048.jpg',
            '2636a294ea',
            'PRABIN M',
          ),
        ],
        ...SMALL_BOX,
      },
      {
        styleCode: 'DT-WCH-TWO',
        title: 'Deccan Time Unisex Two-Tone Analog Watch with Date Window',
        description:
          'A classic two-tone gold and steel bracelet watch with a champagne dial, fluted bezel and date window.',
        category: 'watches',
        gender: Gender.UNISEX,
        baseColour: 'Gold',
        sizes: FREE,
        mrp: 4999,
        price: 3299,
        images: [stocksnap('55B759036B', 'Ryan McGuire')],
        ...SMALL_BOX,
      },
      {
        styleCode: 'DT-WCH-MIN',
        title:
          'Deccan Time Unisex Minimal White Dial Watch with Black Leather Strap',
        description:
          'A slim minimalist watch with a clean white dial, a polished steel case and a black leather strap. Pairs with everything.',
        category: 'watches',
        gender: Gender.UNISEX,
        baseColour: 'Black',
        sizes: FREE,
        mrp: 2999,
        price: 1799,
        images: [stocksnap('GR3THZLC9R', 'Patryk Dziejma')],
        ...SMALL_BOX,
      },
      {
        styleCode: 'DT-WCH-NVY',
        title: 'Deccan Time Men Navy Dial Analog Watch',
        description:
          'A round watch with a deep navy dial, luminous hands and a comfortable strap — made for long journeys and long days.',
        category: 'watches',
        gender: Gender.MEN,
        baseColour: 'Navy Blue',
        sizes: FREE,
        mrp: 3499,
        price: 2199,
        images: [stocksnap('DK8YWMVJT0', 'Donald Tong')],
        ...SMALL_BOX,
      },
    ],
  },

  // ------------------------------------------------------------- apparel
  {
    email: 'siddharth.verma.test@example.com',
    pan: 'ABCPV7154N',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Northline Menswear',
    registeredAddress: {
      addressLine1: 'SCO 45, Sector 29 Market',
      city: 'Gurugram',
      state: 'Haryana',
      pincode: '122001',
    },
    bank: {
      bankName: 'Axis Bank',
      ifscCode: 'UTIB0007154',
      accountNumber: '917020071548336',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['topwear'],
    brand: {
      name: 'Northline',
      description: 'Everyday shirts and tees for men, made in Gurugram.',
    },
    products: [
      {
        styleCode: 'NL-TEE-WHT',
        title: 'Northline Men White Solid Crew Neck Cotton T-Shirt',
        description:
          'A bright white crew-neck tee in soft 180 GSM combed cotton, with a regular fit and taped shoulders that keep their shape wash after wash.',
        category: 'tshirts',
        gender: Gender.MEN,
        baseColour: 'White',
        attributes: {
          fabric: 'Cotton',
          fit: 'Regular',
          sleeve_length: 'Short Sleeves',
          neck: 'Round Neck',
          pattern: 'Solid',
          occasion: ['Casual'],
          wash_care: SHIRT_CARE,
        },
        sizes: SHIRT_SIZES,
        mrp: 799,
        price: 449,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvcHg4MTIxNjgtaW1hZ2Uta3d5b2U1cjguanBn',
            '5943912',
          ),
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIzLTA0L2JzMTUzLWltYWdlLmpwZw',
            '11524160',
          ),
        ],
        ...SHIRT_PACK,
      },
      {
        styleCode: 'NL-SHT-FLN',
        title: 'Northline Men Purple & Navy Checked Flannel Casual Shirt',
        description:
          'A brushed cotton flannel shirt in purple and navy checks, with a button-down front and a chest pocket. Warm enough for winter evenings.',
        category: 'shirts',
        gender: Gender.MEN,
        baseColour: 'Purple',
        hsn: '6205',
        attributes: {
          fabric: 'Cotton',
          fit: 'Regular',
          sleeve_length: 'Long Sleeves',
          neck: 'Shirt Collar',
          pattern: 'Checked',
          occasion: ['Casual'],
          wash_care: SHIRT_CARE,
        },
        sizes: SHIRT_SIZES,
        mrp: 1999,
        price: 1199,
        images: [stocksnap('FUCDX0FBLZ', 'Angelina Litvin')],
        ...SHIRT_PACK,
      },
      {
        styleCode: 'NL-SHT-TRT',
        title: 'Northline Men Red & White Tartan Checked Shirt',
        description:
          'A slim-fit shirt in red and white tartan checks with twin flap pockets and snap buttons. A weekend classic.',
        category: 'shirts',
        gender: Gender.MEN,
        baseColour: 'Red',
        hsn: '6205',
        attributes: {
          fabric: 'Cotton',
          fit: 'Slim',
          sleeve_length: 'Long Sleeves',
          neck: 'Shirt Collar',
          pattern: 'Checked',
          occasion: ['Casual'],
          wash_care: SHIRT_CARE,
        },
        sizes: ['S', 'M', 'L', 'XL'],
        mrp: 1799,
        price: 1099,
        images: [stocksnap('381E9A13D0', 'Daria Nepriakhina')],
        ...SHIRT_PACK,
      },
      {
        styleCode: 'NL-SHT-FLR',
        title: 'Northline Men Powder Blue Floral Print Casual Shirt',
        description:
          'A powder blue cotton shirt with a ditsy navy and beige floral print and a pointed collar. Easy to wear for brunch or a holiday.',
        category: 'shirts',
        gender: Gender.MEN,
        baseColour: 'Blue',
        hsn: '6205',
        attributes: {
          fabric: 'Cotton',
          fit: 'Slim',
          sleeve_length: 'Long Sleeves',
          neck: 'Shirt Collar',
          pattern: 'Printed',
          occasion: ['Casual', 'Party'],
          wash_care: SHIRT_CARE,
        },
        sizes: ['S', 'M', 'L', 'XL'],
        mrp: 1899,
        price: 1149,
        images: [stocksnap('XKWNU0JJ9U', 'Daria Nepriakhina')],
        ...SHIRT_PACK,
      },
    ],
  },
  {
    email: 'karan.malhotra.test@example.com',
    pan: 'ABCFM2598S',
    businessType: BusinessType.PARTNERSHIP,
    legalName: 'Malhotra Denim Co.',
    displayName: 'Malhotra Denim Co.',
    registeredAddress: {
      addressLine1: 'SCO 112, Sector 17-C',
      city: 'Chandigarh',
      state: 'Chandigarh',
      pincode: '160017',
    },
    bank: {
      bankName: 'Punjab National Bank',
      ifscCode: 'PUNB0002598',
      accountNumber: '2598002100047361',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['bottomwear'],
    brand: {
      name: 'Indigo Republic',
      description: 'Denim for men and women, cut and washed in Chandigarh.',
    },
    products: [
      {
        styleCode: 'IR-JNS-WSK',
        title: 'Indigo Republic Women Mid-Blue Skinny Fit Ripped Jeans',
        description:
          'Stretch denim skinny jeans in mid-blue with subtle rips at the knee and thigh and a clean ankle turn-up.',
        category: 'jeans',
        gender: Gender.WOMEN,
        baseColour: 'Blue',
        hsn: '6204',
        attributes: {
          fit: 'Skinny',
          rise: 'Mid-Rise',
          fade: 'Light Fade',
          distress: 'Mildly Distressed',
          stretchable: true,
          wash_care: JEANS_CARE,
        },
        sizes: ['28', '30', '32', '34'],
        mrp: 2499,
        price: 1499,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg2MDAyODEtaW1hZ2Uta3d2dmIwZ2EuanBn',
            '5907487',
          ),
        ],
        ...JEANS_PACK,
      },
      {
        styleCode: 'IR-JNS-WLB',
        title: 'Indigo Republic Women Light Blue Slim Fit Ripped-Knee Jeans',
        description:
          'High-rise light-blue jeans with a heavy fade and open ripped knees. Soft stretch denim for an easy, relaxed look.',
        category: 'jeans',
        gender: Gender.WOMEN,
        baseColour: 'Light Blue',
        hsn: '6204',
        attributes: {
          fit: 'Slim',
          rise: 'High-Rise',
          fade: 'Heavy Fade',
          distress: 'Highly Distressed',
          stretchable: true,
          wash_care: JEANS_CARE,
        },
        sizes: ['28', '30', '32', '34'],
        mrp: 2299,
        price: 1399,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvdXB3azYxODA2NzYxLXdpa2ltZWRpYS1pbWFnZS1rb3dianlnOC5qcGc',
            '3283809',
          ),
        ],
        ...JEANS_PACK,
      },
      {
        styleCode: 'IR-JNS-MAC',
        title: 'Indigo Republic Men Acid-Wash Relaxed Fit Distressed Jeans',
        description:
          'Relaxed-fit jeans in a light acid wash with heavily shredded knees. A bold streetwear statement in rigid cotton denim.',
        category: 'jeans',
        gender: Gender.MEN,
        baseColour: 'Light Blue',
        hsn: '6203',
        attributes: {
          fit: 'Relaxed',
          rise: 'Mid-Rise',
          fade: 'Heavy Fade',
          distress: 'Highly Distressed',
          stretchable: false,
          wash_care: JEANS_CARE,
        },
        sizes: ['30', '32', '34', '36'],
        mrp: 2799,
        price: 1699,
        images: [
          rawpixel(
            'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTA2L3Vwd2s2MTc1MDE2OC13aWtpbWVkaWEtaW1hZ2Uta293cW1rOGMuanBn',
            '3302794',
          ),
        ],
        ...JEANS_PACK,
      },
      {
        styleCode: 'IR-JNS-MRG',
        title: 'Indigo Republic Men Blue Regular Fit Five-Pocket Jeans',
        description:
          'Regular-fit five-pocket jeans in classic blue with a light natural fade, copper rivets and contrast stitching.',
        category: 'jeans',
        gender: Gender.MEN,
        baseColour: 'Blue',
        hsn: '6203',
        attributes: {
          fit: 'Regular',
          rise: 'Mid-Rise',
          fade: 'Light Fade',
          distress: 'Clean Look',
          stretchable: false,
          wash_care: JEANS_CARE,
        },
        sizes: ['30', '32', '34', '36', '38'],
        mrp: 1999,
        price: 1299,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHgxNDQzMjQxLWltYWdlLWt3dnZzeGxyLmpwZw',
            '5910411',
          ),
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvYTAxMC1tYXJrdXNzcGlza2Utbm92MTgtbXNwXzA5MDdfNDI1NF8xLmpwZw',
            '537062',
            'Markus Spiske',
          ),
        ],
        ...JEANS_PACK,
      },
      {
        styleCode: 'IR-JNS-MST',
        title: 'Indigo Republic Men Mid-Blue Straight Fit Jeans',
        description:
          'Straight-fit jeans in mid-blue comfort-stretch denim with a zip fly and a clean, undistressed finish.',
        category: 'jeans',
        gender: Gender.MEN,
        baseColour: 'Blue',
        hsn: '6203',
        attributes: {
          fit: 'Straight',
          rise: 'Mid-Rise',
          fade: 'Light Fade',
          distress: 'Clean Look',
          stretchable: true,
          wash_care: JEANS_CARE,
        },
        sizes: ['30', '32', '34', '36'],
        mrp: 2199,
        price: 1399,
        images: [
          stocksnap('UNVCFEO2HD', 'Seacoast Sage'),
          stocksnap('VM5QPG2JT1', 'Seacoast Sage'),
        ],
        ...JEANS_PACK,
      },
    ],
  },

  // ------------------------------------------------------- personal care
  {
    email: 'kavita.deshmukh.test@example.com',
    pan: 'ABCPD8265P',
    businessType: BusinessType.PROPRIETORSHIP,
    displayName: 'Rangoli Beauty',
    registeredAddress: {
      addressLine1: 'B-702, Lodha Paradise',
      addressLine2: 'Majiwada',
      city: 'Thane',
      state: 'Maharashtra',
      pincode: '400601',
    },
    bank: {
      bankName: 'Kotak Mahindra Bank',
      ifscCode: 'KKBK0008265',
      accountNumber: '8265019437',
      accountType: BankAccountType.CURRENT,
    },
    categories: ['makeup'],
    brand: {
      name: 'Rangoli Beauty',
      description: 'Long-wear lipsticks made in Maharashtra.',
    },
    products: [
      {
        styleCode: 'RB-LIP-SET6',
        title: 'Rangoli Beauty Matte Lipstick Set of 6 – Pink & Coral Shades',
        description:
          'Six creamy matte lipsticks from soft coral to berry pink. Enriched with vitamin E, transfer-resistant and long-wearing.',
        category: 'lipstick',
        gender: Gender.WOMEN,
        baseColour: 'Pink',
        sizes: FREE,
        mrp: 1499,
        price: 899,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg1NjkwMDEtaW1hZ2Uta3d2eG5xejEuanBn',
            '5922518',
          ),
        ],
        ...SMALL_BOX,
      },
      {
        styleCode: 'RB-LIP-BRG',
        title: 'Rangoli Beauty Burgundy Creamy Matte Lipstick',
        description:
          'A rich burgundy that glides on in one stroke and dries to a comfortable matte finish. 4.2 g.',
        category: 'lipstick',
        gender: Gender.WOMEN,
        baseColour: 'Burgundy',
        sizes: FREE,
        mrp: 499,
        price: 299,
        images: [
          rawpixel(
            'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg1NjQ1NTItaW1hZ2Uta3d5cDQwM24uanBn',
            '5948860',
          ),
        ],
        ...SMALL_BOX,
      },
    ],
  },
];
