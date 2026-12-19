import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import {
  ITEM_FIELDS,
  ItemKind,
  Range,
  SECTION_RULES,
} from '@/modules/homepage/section-rules';

/**
 * Homepage sections and items in the API document: one schema per section type and per item kind,
 * written from the same table the API checks them with (modules/homepage/section-rules.ts).
 */

const ID = '00000000-0000-4000-8000-000000000001';
const count = ([min, max]: Range) =>
  min === max ? `exactly ${min}` : `${min} to ${max}`;

const sectionTypes: SchemaObject[] = Object.entries(SECTION_RULES).map(
  ([type, rule]) => ({
    title: type,
    description: [
      ...Object.entries(rule.platforms).map(
        ([platform, range]) =>
          `${platform}: ${count(range)} items when chosen by hand.`,
      ),
      rule.slots
        ? `Places: ${rule.slots.map((s) => `${s.slot} (${s.kind}, ${count(s.count)})`).join(', ')}.`
        : `Items: ${rule.item}.`,
      rule.children
        ? `Each group holds ${count(rule.children)} TILE items.`
        : '',
      rule.themes ? `Item themes: ${rule.themes.join(', ')}.` : '',
      rule.limit ? `itemLimit up to ${rule.limit.max}.` : '',
      rule.campaign ? 'May carry a campaignId.' : '',
    ]
      .filter(Boolean)
      .join(' '),
    properties: {
      type: { type: 'string', enum: [type] },
      source: { type: 'string', enum: rule.sources },
    },
  }),
);

const usedBy = (kind: ItemKind) =>
  Object.entries(SECTION_RULES)
    .filter(
      ([, rule]) =>
        rule.item === kind ||
        rule.slots?.some((s) => s.kind === kind) ||
        (kind === 'TILE' && rule.children),
    )
    .map(([type]) => type);

const itemKinds: SchemaObject[] = Object.entries(ITEM_FIELDS).map(
  ([kind, { needs, takes }]) => ({
    title: kind,
    description:
      `For ${usedBy(kind as ItemKind).join(', ')}.` +
      (takes.length ? ` Optional: ${takes.join(', ')}.` : '') +
      (kind === 'TILE'
        ? ' Needs a categoryId, a collectionId or an action; with only an action also a title.'
        : '') +
      (kind === 'BUDGET' ? ' Needs minPrice, maxPrice or both.' : '') +
      (kind === 'GROUP' ? ' Needs a collectionId or an action.' : '') +
      (kind === 'COUPON'
        ? ' The action is { type: COUPON, targetId } of a public coupon; title and subtitle replace its texts.'
        : ''),
    required: ['revision', ...needs],
  }),
);

export const homepageInputs: Record<string, SchemaObject> = {
  CreateHomeSectionDto: {
    oneOf: sectionTypes,
    example: {
      revision: 3,
      type: 'PRODUCT_CAROUSEL',
      title: 'New arrivals',
      source: 'NEW_ARRIVALS',
      itemLimit: 10,
    },
  },
  CreateHomeItemDto: {
    anyOf: itemKinds,
    example: { revision: 4, categoryId: ID, title: 'Sarees' },
  },
  HomeActionDto: {
    anyOf: [
      {
        title: 'PRODUCT, CATEGORY, COLLECTION, BRAND, SELLER, COUPON',
        required: ['type', 'targetId'],
      },
      { title: 'HOME_SECTION', required: ['type', 'sectionKey'] },
      { title: 'EXTERNAL_URL', required: ['type', 'url'] },
      { title: 'SEARCH', required: ['type', 'filters'] },
    ],
    example: { type: 'CATEGORY', targetId: ID, filters: { maxPrice: 799 } },
  },
  CreateBannerDto: {
    example: {
      platform: 'WEB',
      name: 'Wedding edit, main slide',
      tag: 'Wedding edit',
      title: 'Celebrate every special moment',
      subtitle: 'Lehengas, sarees, suits and more',
      ctaLabel: 'Shop the collection',
      altText: 'Bride in a red embroidered lehenga',
      imageId: ID,
      action: { type: 'COLLECTION', targetId: ID },
      startsAt: '2026-12-20T00:00:00+05:30',
      endsAt: '2027-01-31T23:59:00+05:30',
    },
  },
  CreateCollectionDto: {
    example: {
      title: 'Party wear',
      type: 'HYBRID',
      productIds: [ID],
      rule: { genders: ['WOMEN'], attributes: { occasion: ['Party'] } },
      sort: 'DISCOUNT',
    },
  },
  CreateCampaignDto: {
    example: {
      name: 'Deal of the Day',
      collectionId: ID,
      startsAt: '2026-12-16T00:00:00+05:30',
      endsAt: '2026-12-17T00:00:00+05:30',
      minDiscountPercent: 30,
      priority: 10,
    },
  },
  ScheduleDto: {
    example: {
      revision: 12,
      publishAt: '2026-12-24T18:00:00+05:30',
      note: 'Christmas homepage',
    },
  },
  RollbackDto: {
    example: { versionId: ID, reason: 'Wrong hero banner' },
  },
};
