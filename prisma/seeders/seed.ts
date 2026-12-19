/**
 * Idempotent seed — safe to run again; it converges roles, permissions, taxonomy and the
 * KYC requirement matrix to what is defined here.
 *
 *   pnpm prisma db seed
 *   SEED_ADMIN_EMAIL=ops@example.com SEED_ADMIN_PASSWORD='long-random-password' pnpm prisma db seed
 */
import {
  AttributeInputType,
  BusinessType,
  CategoryLevel,
  DocumentType,
  GstRegistrationType,
  PrismaClient,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import process from 'node:process';
import { CAMPAIGN_PERMISSION, CHECKOUT_PERMISSIONS,SELLER_COUPON_PERMISSION } from './seed_checkout';
import {
  CONTENT_MANAGER_ROLE,
  HOMEPAGE_PERMISSIONS,
  seedHomeTabs,
} from './seed_homepage';
import { seedSizes } from './seed_sizes';

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// 1. Permissions & roles — admin panel and seller panel each have their own tables
//    (admin_roles / admin_permissions, seller_roles / seller_permissions)
// ---------------------------------------------------------------------------

interface PermissionDef {
  code: string;
  description: string;
}

interface RoleDef {
  code: string;
  name: string;
  permissions: string[];
}

const ADMIN_PERMISSIONS: PermissionDef[] = [
  ...HOMEPAGE_PERMISSIONS,
  ...CHECKOUT_PERMISSIONS,
  { code: 'seller.kyc.read', description: 'View sellers and their KYC' },
  {
    code: 'seller.kyc.review',
    description: 'Verify / reject KYC items, request corrections',
  },
  {
    code: 'seller.kyc.approve',
    description: 'Final approve / reject of a seller',
  },
  {
    code: 'seller.manage',
    description:
      'Suspend / reactivate seller accounts and block / unblock listings',
  },
  {
    code: 'warehouse.same_day.manage',
    description: 'Approve same-day nodes and their pincodes',
  },
  {
    // The code is older than the change: admins no longer approve products.
    code: 'catalog.qc',
    description:
      'Decide brand access, new brand and new category requests; view products',
  },
  {
    code: 'catalog.taxonomy.manage',
    description: 'Manage categories, product details, size groups and brands',
  },
  {
    code: 'order.manage',
    description: 'Operate orders, cancellations, returns and raise refunds',
  },
  { code: 'refund.approve', description: 'Approve refunds' },
  {
    code: 'payout.release',
    description: 'Create and release seller payouts, adjust seller accounts',
  },
  {
    code: 'settings.manage',
    description: 'Commission, tax and platform settings',
  },
  { code: 'customer.read', description: 'View customers' },
  { code: 'customer.manage', description: 'Block / unblock customers' },
  {
    code: 'admin.manage',
    description: 'Manage admins and roles, view the admin activity log',
  },
];

const SELLER_PERMISSIONS: PermissionDef[] = [
  {
    code: 'seller.kyc.manage',
    description: 'Fill and submit onboarding / KYC',
  },
  { code: 'seller.team.manage', description: 'Invite and manage team members' },
  {
    code: 'warehouse.manage',
    description: 'Manage pickup / return locations, request same-day',
  },
  { code: 'catalog.manage', description: 'Create products and listings' },
  { code: 'inventory.manage', description: 'Update stock' },
  { code: 'orders.manage', description: 'Accept, pack and ship orders' },
  { code: 'finance.read', description: 'View ledger, payouts and invoices' },
  {
    code: 'store.settings.manage',
    description: 'Change store notification settings',
  },
  CAMPAIGN_PERMISSION,
  SELLER_COUPON_PERMISSION,
];

const ADMIN_ROLES: RoleDef[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Administrator',
    permissions: ADMIN_PERMISSIONS.map((p) => p.code),
  },
  // Maker–checker: reviewers verify, approvers take the final decision.
  {
    code: 'KYC_REVIEWER',
    name: 'KYC Reviewer',
    permissions: ['seller.kyc.read', 'seller.kyc.review'],
  },
  {
    code: 'KYC_APPROVER',
    name: 'KYC Approver',
    permissions: ['seller.kyc.read', 'seller.kyc.approve'],
  },
  {
    code: 'OPS_MANAGER',
    name: 'Operations Manager',
    permissions: [
      'seller.kyc.read',
      'seller.manage',
      'warehouse.same_day.manage',
      'order.manage',
      'customer.read',
      'customer.manage',
    ],
  },
  {
    code: 'CATALOG_QC',
    name: 'Catalog QC',
    permissions: ['catalog.qc', 'catalog.taxonomy.manage'],
  },
  // Maker–checker for money: operations raise refunds (order.manage), finance approves them.
  {
    code: 'FINANCE_MANAGER',
    name: 'Finance Manager',
    permissions: ['seller.kyc.read', 'refund.approve', 'payout.release'],
  },
  CONTENT_MANAGER_ROLE,
];

const SELLER_ROLES: RoleDef[] = [
  {
    code: 'OWNER',
    name: 'Seller Owner',
    permissions: SELLER_PERMISSIONS.map((p) => p.code),
  },
  {
    code: 'CATALOG_OPERATOR',
    name: 'Catalog Operator',
    permissions: ['catalog.manage', 'inventory.manage'],
  },
  {
    code: 'INVENTORY_OPERATOR',
    name: 'Inventory Operator',
    permissions: ['inventory.manage'],
  },
  {
    code: 'ORDER_OPERATOR',
    name: 'Order Operator',
    permissions: ['orders.manage'],
  },
  { code: 'FINANCE', name: 'Finance', permissions: ['finance.read'] },
];

function permissionIdsFor(role: RoleDef, ids: Map<string, string>): string[] {
  return role.permissions.map((code) => {
    const id = ids.get(code);
    if (!id)
      throw new Error(
        `Role ${role.code} references unknown permission ${code}`,
      );
    return id;
  });
}

/** Each role ends up with exactly the permissions listed above. */
async function seedAdminAccess() {
  const permissionIds = new Map<string, string>();
  for (const p of ADMIN_PERMISSIONS) {
    const row = await prisma.adminPermission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    permissionIds.set(p.code, row.id);
  }

  for (const r of ADMIN_ROLES) {
    const role = await prisma.adminRole.upsert({
      where: { code: r.code },
      update: { name: r.name, isSystem: true },
      create: { code: r.code, name: r.name, isSystem: true },
    });
    const wanted = permissionIdsFor(r, permissionIds);
    await prisma.adminRolePermission.deleteMany({
      where: { roleId: role.id, permissionId: { notIn: wanted } },
    });
    await prisma.adminRolePermission.createMany({
      data: wanted.map((permissionId) => ({ roleId: role.id, permissionId })),
      skipDuplicates: true,
    });
  }
}

/** Each role ends up with exactly the permissions listed above. */
async function seedSellerAccess() {
  const permissionIds = new Map<string, string>();
  for (const p of SELLER_PERMISSIONS) {
    const row = await prisma.sellerPermission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    permissionIds.set(p.code, row.id);
  }

  for (const r of SELLER_ROLES) {
    const role = await prisma.sellerRole.upsert({
      where: { code: r.code },
      update: { name: r.name, isSystem: true },
      create: { code: r.code, name: r.name, isSystem: true },
    });
    const wanted = permissionIdsFor(r, permissionIds);
    await prisma.sellerRolePermission.deleteMany({
      where: { roleId: role.id, permissionId: { notIn: wanted } },
    });
    await prisma.sellerRolePermission.createMany({
      data: wanted.map((permissionId) => ({ roleId: role.id, permissionId })),
      skipDuplicates: true,
    });
  }
}

// ---------------------------------------------------------------------------
// 2. Taxonomy: master → sub → article type (+ attributes that drive forms & filters)
//    Gender is a product attribute, not a level of this tree.
// ---------------------------------------------------------------------------

interface AttrDef {
  code: string;
  label: string;
  inputType: AttributeInputType;
  allowedValues?: string[];
  isMandatory?: boolean;
  isFilterable?: boolean;
}

interface CategoryDef {
  name: string;
  slug: string;
  /** Default HSN only where it is unambiguous — HSN usually depends on material/gender; confirm with your CA. */
  hsn?: string;
  isReturnable?: boolean;
  isExchangeable?: boolean;
  attributes?: AttrDef[];
  children?: CategoryDef[];
}

const S = AttributeInputType.SELECT;
const MS = AttributeInputType.MULTI_SELECT;
const OCCASION: AttrDef = {
  code: 'occasion',
  label: 'Occasion',
  inputType: MS,
  allowedValues: ['Casual', 'Formal', 'Party', 'Sports', 'Festive', 'Wedding'],
  isFilterable: true,
};
const APPAREL_FABRIC = [
  'Cotton',
  'Cotton Blend',
  'Polyester',
  'Viscose Rayon',
  'Linen',
  'Silk',
  'Georgette',
  'Chiffon',
  'Denim',
  'Wool',
];
const SLEEVES: AttrDef = {
  code: 'sleeve_length',
  label: 'Sleeve Length',
  inputType: S,
  allowedValues: [
    'Short Sleeves',
    'Long Sleeves',
    'Sleeveless',
    'Three-Quarter Sleeves',
  ],
  isMandatory: true,
  isFilterable: true,
};
const PATTERN: AttrDef = {
  code: 'pattern',
  label: 'Pattern',
  inputType: S,
  allowedValues: [
    'Solid',
    'Printed',
    'Striped',
    'Checked',
    'Graphic',
    'Embroidered',
    'Self Design',
  ],
  isFilterable: true,
};
const WASH_CARE: AttrDef = {
  code: 'wash_care',
  label: 'Wash Care',
  inputType: AttributeInputType.TEXT,
};

const TOPWEAR_ATTRS: AttrDef[] = [
  {
    code: 'fabric',
    label: 'Fabric',
    inputType: S,
    allowedValues: APPAREL_FABRIC,
    isMandatory: true,
    isFilterable: true,
  },
  {
    code: 'fit',
    label: 'Fit',
    inputType: S,
    allowedValues: ['Regular', 'Slim', 'Oversized', 'Relaxed'],
    isMandatory: true,
    isFilterable: true,
  },
  SLEEVES,
  {
    code: 'neck',
    label: 'Neck',
    inputType: S,
    allowedValues: [
      'Round Neck',
      'V-Neck',
      'Polo Collar',
      'Henley Neck',
      'High Neck',
      'Shirt Collar',
    ],
    isFilterable: true,
  },
  PATTERN,
  OCCASION,
  WASH_CARE,
];

const TAXONOMY: CategoryDef[] = [
  {
    name: 'Apparel',
    slug: 'apparel',
    children: [
      {
        name: 'Topwear',
        slug: 'topwear',
        children: [
          {
            name: 'T-Shirts',
            slug: 'tshirts',
            hsn: '6109',
            attributes: TOPWEAR_ATTRS,
          },
          { name: 'Shirts', slug: 'shirts', attributes: TOPWEAR_ATTRS },
          { name: 'Tops', slug: 'tops', attributes: TOPWEAR_ATTRS },
          {
            name: 'Kurtas',
            slug: 'kurtas',
            attributes: [
              {
                code: 'fabric',
                label: 'Fabric',
                inputType: S,
                allowedValues: APPAREL_FABRIC,
                isMandatory: true,
                isFilterable: true,
              },
              {
                code: 'length',
                label: 'Length',
                inputType: S,
                allowedValues: [
                  'Thigh Length',
                  'Knee Length',
                  'Calf Length',
                  'Ankle Length',
                ],
                isMandatory: true,
                isFilterable: true,
              },
              SLEEVES,
              {
                code: 'neck',
                label: 'Neck',
                inputType: S,
                allowedValues: [
                  'Round Neck',
                  'Mandarin Collar',
                  'V-Neck',
                  'Keyhole Neck',
                ],
                isFilterable: true,
              },
              PATTERN,
              OCCASION,
              WASH_CARE,
            ],
          },
        ],
      },
      {
        name: 'Bottomwear',
        slug: 'bottomwear',
        children: [
          {
            name: 'Jeans',
            slug: 'jeans',
            attributes: [
              {
                code: 'fit',
                label: 'Fit',
                inputType: S,
                allowedValues: [
                  'Skinny',
                  'Slim',
                  'Regular',
                  'Relaxed',
                  'Straight',
                  'Bootcut',
                  'Wide Leg',
                ],
                isMandatory: true,
                isFilterable: true,
              },
              {
                code: 'rise',
                label: 'Rise',
                inputType: S,
                allowedValues: ['Low-Rise', 'Mid-Rise', 'High-Rise'],
                isFilterable: true,
              },
              {
                code: 'fade',
                label: 'Fade',
                inputType: S,
                allowedValues: ['No Fade', 'Light Fade', 'Heavy Fade'],
                isFilterable: true,
              },
              {
                code: 'distress',
                label: 'Distress',
                inputType: S,
                allowedValues: [
                  'Clean Look',
                  'Mildly Distressed',
                  'Highly Distressed',
                ],
                isFilterable: true,
              },
              {
                code: 'stretchable',
                label: 'Stretchable',
                inputType: AttributeInputType.BOOLEAN,
                isFilterable: true,
              },
              WASH_CARE,
            ],
          },
          { name: 'Trousers', slug: 'trousers' },
        ],
      },
      {
        name: 'Ethnic Wear',
        slug: 'ethnic-wear',
        children: [
          {
            name: 'Sarees',
            slug: 'sarees',
            attributes: [
              {
                code: 'fabric',
                label: 'Fabric',
                inputType: S,
                allowedValues: [
                  'Pure Silk',
                  'Silk Blend',
                  'Cotton',
                  'Georgette',
                  'Chiffon',
                  'Organza',
                  'Net',
                  'Linen',
                ],
                isMandatory: true,
                isFilterable: true,
              },
              {
                code: 'saree_type',
                label: 'Saree Type',
                inputType: S,
                allowedValues: [
                  'Banarasi',
                  'Kanjeevaram',
                  'Bandhani',
                  'Chanderi',
                  'Paithani',
                  'Daily Wear',
                ],
                isFilterable: true,
              },
              {
                code: 'blouse_piece',
                label: 'Blouse Piece Included',
                inputType: AttributeInputType.BOOLEAN,
                isMandatory: true,
                isFilterable: true,
              },
              {
                code: 'border',
                label: 'Border',
                inputType: S,
                allowedValues: ['Zari', 'Woven', 'Printed', 'No Border'],
                isFilterable: true,
              },
              {
                code: 'saree_length_m',
                label: 'Saree Length (m)',
                inputType: AttributeInputType.NUMBER,
              },
              OCCASION,
            ],
          },
          { name: 'Kurta Sets', slug: 'kurta-sets' },
          { name: 'Lehenga Choli', slug: 'lehenga-choli' },
        ],
      },
      {
        name: 'Innerwear & Sleepwear',
        slug: 'innerwear-sleepwear',
        children: [
          {
            name: 'Briefs & Trunks',
            slug: 'briefs-trunks',
            isReturnable: false,
            isExchangeable: false,
          },
          { name: 'Night Suits', slug: 'night-suits' },
        ],
      },
    ],
  },
  {
    name: 'Footwear',
    slug: 'footwear',
    children: [
      {
        name: 'Shoes',
        slug: 'shoes',
        children: ['Casual Shoes', 'Sports Shoes'].map((name) => ({
          name,
          slug: name.toLowerCase().replace(/\s+/g, '-'),
          attributes: [
            {
              code: 'upper_material',
              label: 'Upper Material',
              inputType: S,
              allowedValues: [
                'Mesh',
                'Leather',
                'Synthetic',
                'Canvas',
                'Suede',
              ],
              isMandatory: true,
              isFilterable: true,
            },
            {
              code: 'sole_material',
              label: 'Sole Material',
              inputType: S,
              allowedValues: ['Rubber', 'EVA', 'PU', 'TPR'],
              isFilterable: true,
            },
            {
              code: 'closure',
              label: 'Closure',
              inputType: S,
              allowedValues: ['Lace-Ups', 'Slip-On', 'Velcro'],
              isFilterable: true,
            },
            OCCASION,
          ],
        })),
      },
      {
        name: 'Sandals & Heels',
        slug: 'sandals-heels',
        children: [
          { name: 'Flip Flops', slug: 'flip-flops' },
          { name: 'Heels', slug: 'heels' },
        ],
      },
    ],
  },
  {
    name: 'Accessories',
    slug: 'accessories',
    children: [
      {
        name: 'Bags',
        slug: 'bags',
        children: [{ name: 'Handbags', slug: 'handbags', hsn: '4202' }],
      },
      {
        name: 'Jewellery',
        slug: 'jewellery',
        children: [
          {
            name: 'Earrings',
            slug: 'earrings',
            isReturnable: false,
            isExchangeable: false,
          },
        ],
      },
      {
        name: 'Watches & Wearables',
        slug: 'watches-wearables',
        children: [{ name: 'Watches', slug: 'watches', hsn: '9102' }],
      },
    ],
  },
  {
    name: 'Personal Care',
    slug: 'personal-care',
    children: [
      {
        name: 'Makeup',
        slug: 'makeup',
        children: [
          {
            name: 'Lipstick',
            slug: 'lipstick',
            hsn: '3304',
            isReturnable: false,
            isExchangeable: false,
          },
        ],
      },
    ],
  },
];

const LEVELS = [
  CategoryLevel.MASTER,
  CategoryLevel.SUB,
  CategoryLevel.ARTICLE_TYPE,
];

async function seedCategory(
  def: CategoryDef,
  depth: number,
  parent: { id: string; path: string } | null,
  sortOrder: number,
) {
  const path = parent ? `${parent.path}/${def.slug}` : def.slug;
  const data = {
    name: def.name,
    parentId: parent?.id ?? null,
    level: LEVELS[depth],
    path,
    sortOrder,
    defaultHsnCode: def.hsn ?? null,
    isReturnable: def.isReturnable ?? true,
    isExchangeable: def.isExchangeable ?? true,
  };
  const row = await prisma.category.upsert({
    where: { slug: def.slug },
    update: data,
    create: { slug: def.slug, ...data },
  });

  for (const [i, attr] of (def.attributes ?? []).entries()) {
    const attrData = {
      label: attr.label,
      inputType: attr.inputType,
      allowedValues: attr.allowedValues ?? [],
      isMandatory: attr.isMandatory ?? false,
      isFilterable: attr.isFilterable ?? false,
      sortOrder: i,
    };
    await prisma.categoryAttribute.upsert({
      where: { categoryId_code: { categoryId: row.id, code: attr.code } },
      update: attrData,
      create: { categoryId: row.id, code: attr.code, ...attrData },
    });
  }
  for (const [i, child] of (def.children ?? []).entries()) {
    await seedCategory(child, depth + 1, { id: row.id, path }, i);
  }
}

// ---------------------------------------------------------------------------
// 3. KYC document matrix: BusinessType × GstRegistrationType → required documents
//    (Starting point — get it confirmed by your legal / finance team.)
// ---------------------------------------------------------------------------

type Req = {
  documentType: DocumentType;
  isMandatory: boolean;
  perGstRegistration?: boolean;
  note?: string;
};

const ID_NOTE =
  'Aadhaar / Passport / Voter ID / Driving Licence of the owner or authorised signatory. Aadhaar is stored masked (last 4 digits).';

const BY_BUSINESS_TYPE: Record<BusinessType, Req[]> = {
  INDIVIDUAL: [
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
    { documentType: DocumentType.ADDRESS_PROOF, isMandatory: true },
  ],
  PROPRIETORSHIP: [
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
    { documentType: DocumentType.ADDRESS_PROOF, isMandatory: false },
  ],
  PARTNERSHIP: [
    { documentType: DocumentType.PARTNERSHIP_DEED, isMandatory: true },
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
    { documentType: DocumentType.ADDRESS_PROOF, isMandatory: false },
  ],
  LLP: [
    { documentType: DocumentType.LLP_AGREEMENT, isMandatory: true },
    {
      documentType: DocumentType.CERTIFICATE_OF_INCORPORATION,
      isMandatory: true,
    },
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
  ],
  PRIVATE_LIMITED: [
    {
      documentType: DocumentType.CERTIFICATE_OF_INCORPORATION,
      isMandatory: true,
    },
    {
      documentType: DocumentType.BOARD_RESOLUTION,
      isMandatory: true,
      note: 'Authorising the signatory to sell on the marketplace',
    },
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
  ],
  PUBLIC_LIMITED: [
    {
      documentType: DocumentType.CERTIFICATE_OF_INCORPORATION,
      isMandatory: true,
    },
    {
      documentType: DocumentType.BOARD_RESOLUTION,
      isMandatory: true,
      note: 'Authorising the signatory to sell on the marketplace',
    },
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
  ],
  HUF: [
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: 'ID proof of the Karta',
    },
    { documentType: DocumentType.ADDRESS_PROOF, isMandatory: false },
  ],
  TRUST_SOCIETY: [
    { documentType: DocumentType.TRUST_DEED, isMandatory: true },
    {
      documentType: DocumentType.OWNER_ID_PROOF,
      isMandatory: true,
      note: ID_NOTE,
    },
    { documentType: DocumentType.ADDRESS_PROOF, isMandatory: false },
  ],
};

function requirementsFor(
  businessType: BusinessType,
  gstType: GstRegistrationType,
): Req[] {
  const reqs: Req[] = [
    { documentType: DocumentType.PAN_CARD, isMandatory: true },
    {
      documentType: DocumentType.CANCELLED_CHEQUE,
      isMandatory: true,
      note: 'Or a bank statement showing the account holder name',
    },
    { documentType: DocumentType.SIGNATURE, isMandatory: false },
    ...BY_BUSINESS_TYPE[businessType],
  ];
  if (gstType === GstRegistrationType.UNREGISTERED_ENROLLED) {
    reqs.push({
      documentType: DocumentType.GST_ENROLMENT_PROOF,
      isMandatory: true,
      note: 'Enrolment ID issued on the GST portal for e-commerce sales',
    });
    // Without a GST certificate the address must be proven separately.
    const address = reqs.find(
      (r) => r.documentType === DocumentType.ADDRESS_PROOF,
    );
    if (address) address.isMandatory = true;
    else
      reqs.push({
        documentType: DocumentType.ADDRESS_PROOF,
        isMandatory: true,
      });
  } else {
    reqs.push({
      documentType: DocumentType.GST_CERTIFICATE,
      isMandatory: true,
      perGstRegistration: true,
      note: 'One for every state you ship from',
    });
  }
  return reqs;
}

async function seedKycRequirements() {
  for (const businessType of Object.values(BusinessType)) {
    for (const gstType of Object.values(GstRegistrationType)) {
      const reqs = requirementsFor(businessType, gstType);
      await prisma.kycDocumentRequirement.deleteMany({
        where: {
          businessType,
          gstType,
          documentType: { notIn: reqs.map((r) => r.documentType) },
        },
      });
      for (const r of reqs) {
        const data = {
          isMandatory: r.isMandatory,
          perGstRegistration: r.perGstRegistration ?? false,
          note: r.note ?? null,
        };
        await prisma.kycDocumentRequirement.upsert({
          where: {
            businessType_gstType_documentType: {
              businessType,
              gstType,
              documentType: r.documentType,
            },
          },
          update: data,
          create: {
            businessType,
            gstType,
            documentType: r.documentType,
            ...data,
          },
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Sample brands
// ---------------------------------------------------------------------------

const BRANDS = [
  {
    name: 'Nike',
    slug: 'nike',
    description: 'Global athletic footwear and apparel',
  },
  {
    name: 'Puma',
    slug: 'puma',
    description: 'Sportstyle apparel and footwear',
  },
  {
    name: 'Lakmé',
    slug: 'lakme',
    description: 'Indian cosmetics and skincare',
  },
  {
    name: 'Samsung',
    slug: 'samsung',
    description: 'Consumer electronics and smartphones',
  },
  { name: 'Boat', slug: 'boat', description: 'Consumer audio and wearables' },
  { name: 'Zara', slug: 'zara', description: 'Global fast fashion apparel' },
];

// ---------------------------------------------------------------------------
// 5. Optional first platform admin (from env; never hard-coded)
// ---------------------------------------------------------------------------

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log(
      '  · SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping admin user',
    );
    return;
  }
  if (password.length < 12)
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');

  const superAdmin = await prisma.adminRole.findUniqueOrThrow({
    where: { code: 'SUPER_ADMIN' },
  });
  const existing = await prisma.admin.findUnique({ where: { email } });
  if (existing) {
    // Existing admin keeps its current password; the seed only makes sure it is SUPER_ADMIN.
    await prisma.admin.update({
      where: { id: existing.id },
      data: { roleId: superAdmin.id },
    });
  } else {
    await prisma.admin.create({
      data: {
        roleId: superAdmin.id,
        name: 'Platform Admin',
        email,
        password: await bcrypt.hash(password, 12),
      },
    });
  }
  console.log(
    `  · admin ${email} ${existing ? 'already existed' : 'created'} (SUPER_ADMIN)`,
  );
}

async function main() {
  console.log('Seeding marketplace reference data…');
  await seedAdminAccess();
  await seedSellerAccess();
  console.log(
    `  · admin: ${ADMIN_PERMISSIONS.length} permissions, ${ADMIN_ROLES.length} roles; ` +
      `seller: ${SELLER_PERMISSIONS.length} permissions, ${SELLER_ROLES.length} roles`,
  );

  for (const [i, master] of TAXONOMY.entries())
    await seedCategory(master, 0, null, i);
  console.log(
    `  · taxonomy: ${await prisma.category.count()} categories, ${await prisma.categoryAttribute.count()} attributes`,
  );

  await seedHomeTabs(prisma);

  const sizes = await seedSizes(prisma);
  console.log(
    `  · sizes: ${sizes.groups} size groups, ${sizes.mapped} article-type mappings`,
  );

  await seedKycRequirements();
  console.log(
    `  · KYC requirement matrix: ${await prisma.kycDocumentRequirement.count()} rows`,
  );

  for (const b of BRANDS) {
    await prisma.brand.upsert({
      where: { slug: b.slug },
      update: { name: b.name, description: b.description },
      create: b,
    });
  }
  console.log(`  · ${BRANDS.length} brands`);

  await seedAdmin();
  console.log('Seed completed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
