/**
 * Standard size groups, their sizes and size-chart templates, mapped onto the article types
 * seeded by seed.ts (master → sub → article type). Re-runnable (upserts).
 * Size-chart templates and size lists originally from features/reena_work (seed_taxonomy.ts).
 */
import { Gender, Prisma, PrismaClient } from '@prisma/client';

export interface SizeChartColumnDef {
  key: string;
  label: string;
  group: 'UPPER' | 'LOWER' | 'GENERAL';
  metricType: 'length' | 'text';
}

export interface SizeChartConfigDef {
  garmentType:
    | 'SET'
    | 'UPPER'
    | 'LOWER'
    | 'FOOTWEAR'
    | 'KIDS'
    | 'BEDDING'
    | 'VOLUME'
    | 'FREE';
  supportsDualSizes?: boolean;
  upperLabel?: string;
  lowerLabel?: string;
  lowerSizeOptions?: string[];
  columns: SizeChartColumnDef[];
  standardRows: Record<string, Record<string, string>>;
  howToMeasure: { title: string; detail: string }[];
}

const SIZE_CHART_TEMPLATES: Record<string, SizeChartConfigDef> = {
  SET_WOMEN_KURTA: {
    garmentType: 'SET',
    supportsDualSizes: true,
    upperLabel: 'Upper Garment (Kurta / Top)',
    lowerLabel: 'Lower Garment (Pant / Palazzo / Salwar)',
    lowerSizeOptions: [
      'XS',
      'S',
      'M',
      'L',
      'XL',
      'XXL',
      '3XL',
      '4XL',
      '5XL',
      '28',
      '30',
      '32',
      '34',
      '36',
      '38',
      'Free Size',
    ],
    columns: [
      { key: 'bust', label: 'Bust', group: 'UPPER', metricType: 'length' },
      {
        key: 'toFitBust',
        label: 'To Fit Bust',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'shoulder',
        label: 'Across Shoulder',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'topLength',
        label: 'Kurta Length',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'waist',
        label: 'Bottom Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'toFitWaist',
        label: 'To Fit Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'toFitHip',
        label: 'To Fit Hip',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'bottomLength',
        label: 'Bottom Length',
        group: 'LOWER',
        metricType: 'length',
      },
    ],
    standardRows: {
      XS: {
        bust: '34.5',
        toFitBust: '32.0',
        shoulder: '14.0',
        topLength: '43.5',
        waist: '28.0',
        toFitWaist: '26.0',
        toFitHip: '34.0',
        bottomLength: '37.5',
      },
      S: {
        bust: '36.5',
        toFitBust: '34.0',
        shoulder: '14.5',
        topLength: '44.0',
        waist: '30.0',
        toFitWaist: '28.0',
        toFitHip: '36.0',
        bottomLength: '38.0',
      },
      M: {
        bust: '38.5',
        toFitBust: '36.0',
        shoulder: '15.0',
        topLength: '44.5',
        waist: '32.0',
        toFitWaist: '30.0',
        toFitHip: '38.0',
        bottomLength: '38.5',
      },
      L: {
        bust: '40.5',
        toFitBust: '38.0',
        shoulder: '15.5',
        topLength: '45.0',
        waist: '34.0',
        toFitWaist: '32.0',
        toFitHip: '40.0',
        bottomLength: '39.0',
      },
      XL: {
        bust: '43.0',
        toFitBust: '40.0',
        shoulder: '16.0',
        topLength: '45.5',
        waist: '36.0',
        toFitWaist: '34.0',
        toFitHip: '42.0',
        bottomLength: '39.5',
      },
      XXL: {
        bust: '45.5',
        toFitBust: '42.0',
        shoulder: '16.5',
        topLength: '46.0',
        waist: '38.0',
        toFitWaist: '36.0',
        toFitHip: '44.0',
        bottomLength: '40.0',
      },
      '3XL': {
        bust: '48.0',
        toFitBust: '44.0',
        shoulder: '17.0',
        topLength: '46.5',
        waist: '40.0',
        toFitWaist: '38.0',
        toFitHip: '46.0',
        bottomLength: '40.5',
      },
      '4XL': {
        bust: '50.5',
        toFitBust: '46.0',
        shoulder: '17.5',
        topLength: '47.0',
        waist: '42.0',
        toFitWaist: '40.0',
        toFitHip: '48.0',
        bottomLength: '41.0',
      },
      '5XL': {
        bust: '53.0',
        toFitBust: '48.0',
        shoulder: '18.0',
        topLength: '47.5',
        waist: '44.0',
        toFitWaist: '42.0',
        toFitHip: '50.0',
        bottomLength: '41.5',
      },
    },
    howToMeasure: [
      {
        title: 'Upper Bust & Shoulder',
        detail:
          'Measure horizontally across the fullest part of the bust and from shoulder seam to seam.',
      },
      {
        title: 'Kurta Length',
        detail:
          'Measure straight down from the highest point of the shoulder to the kurta hem.',
      },
      {
        title: 'Lower Waist & Hip',
        detail:
          'Measure around the narrowest part of the natural waist and the fullest part of the hips.',
      },
      {
        title: 'Bottom Length',
        detail:
          'Measure along the outside leg seam from the top of the waistband down to the ankle hem.',
      },
    ],
  },
  SET_MEN_ETHNIC: {
    garmentType: 'SET',
    supportsDualSizes: true,
    upperLabel: 'Upper Garment (Kurta)',
    lowerLabel: 'Lower Garment (Pyjama / Dhoti / Pant)',
    lowerSizeOptions: [
      '28',
      '30',
      '32',
      '34',
      '36',
      '38',
      '40',
      '42',
      'Free Size',
    ],
    columns: [
      { key: 'chest', label: 'Chest', group: 'UPPER', metricType: 'length' },
      {
        key: 'toFitChest',
        label: 'To Fit Chest',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'shoulder',
        label: 'Across Shoulder',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'topLength',
        label: 'Kurta Length',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'waist',
        label: 'Bottom Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'toFitHip',
        label: 'To Fit Hip',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'bottomLength',
        label: 'Bottom Length',
        group: 'LOWER',
        metricType: 'length',
      },
    ],
    standardRows: {
      XS: {
        chest: '38.0',
        toFitChest: '36.0',
        shoulder: '16.5',
        topLength: '38.0',
        waist: '28.0',
        toFitHip: '36.0',
        bottomLength: '39.0',
      },
      S: {
        chest: '40.0',
        toFitChest: '38.0',
        shoulder: '17.0',
        topLength: '39.0',
        waist: '30.0',
        toFitHip: '38.0',
        bottomLength: '39.5',
      },
      M: {
        chest: '42.0',
        toFitChest: '40.0',
        shoulder: '17.5',
        topLength: '40.0',
        waist: '32.0',
        toFitHip: '40.0',
        bottomLength: '40.0',
      },
      L: {
        chest: '44.0',
        toFitChest: '42.0',
        shoulder: '18.2',
        topLength: '41.0',
        waist: '34.0',
        toFitHip: '42.0',
        bottomLength: '40.5',
      },
      XL: {
        chest: '46.0',
        toFitChest: '44.0',
        shoulder: '19.0',
        topLength: '42.0',
        waist: '36.0',
        toFitHip: '44.0',
        bottomLength: '41.0',
      },
      XXL: {
        chest: '48.0',
        toFitChest: '46.0',
        shoulder: '19.8',
        topLength: '43.0',
        waist: '38.0',
        toFitHip: '46.0',
        bottomLength: '41.5',
      },
      '3XL': {
        chest: '50.0',
        toFitChest: '48.0',
        shoulder: '20.5',
        topLength: '43.5',
        waist: '40.0',
        toFitHip: '48.0',
        bottomLength: '42.0',
      },
      '4XL': {
        chest: '52.0',
        toFitChest: '50.0',
        shoulder: '21.0',
        topLength: '44.0',
        waist: '42.0',
        toFitHip: '50.0',
        bottomLength: '42.5',
      },
      '5XL': {
        chest: '54.0',
        toFitChest: '52.0',
        shoulder: '21.5',
        topLength: '44.5',
        waist: '44.0',
        toFitHip: '52.0',
        bottomLength: '43.0',
      },
    },
    howToMeasure: [
      {
        title: 'Upper Chest & Shoulder',
        detail:
          'Measure around the fullest part of your chest under the arms and across the upper back shoulder seams.',
      },
      {
        title: 'Kurta Length',
        detail:
          'Measure from the collar shoulder point straight down to the kurta bottom hem.',
      },
      {
        title: 'Pyjama Waist & Outseam',
        detail:
          'Measure relaxed/stretched waist circumference and full outseam length along the leg.',
      },
    ],
  },
  UPPER_WOMEN: {
    garmentType: 'UPPER',
    upperLabel: 'Upper Garment Measurements',
    columns: [
      { key: 'bust', label: 'Bust', group: 'UPPER', metricType: 'length' },
      {
        key: 'toFitBust',
        label: 'To Fit Bust',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'frontLength',
        label: 'Front Length',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'toFitWaist',
        label: 'To Fit Waist',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'waist',
        label: 'Garment Waist',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'shoulder',
        label: 'Across Shoulder',
        group: 'UPPER',
        metricType: 'length',
      },
    ],
    standardRows: {
      XS: {
        bust: '34.5',
        toFitBust: '32.0',
        frontLength: '25.5',
        toFitWaist: '26.0',
        waist: '32.5',
        shoulder: '14.0',
      },
      S: {
        bust: '36.5',
        toFitBust: '34.0',
        frontLength: '26.0',
        toFitWaist: '28.0',
        waist: '34.5',
        shoulder: '14.5',
      },
      M: {
        bust: '38.5',
        toFitBust: '36.0',
        frontLength: '26.5',
        toFitWaist: '30.0',
        waist: '36.5',
        shoulder: '15.0',
      },
      L: {
        bust: '40.5',
        toFitBust: '38.0',
        frontLength: '27.0',
        toFitWaist: '32.0',
        waist: '38.5',
        shoulder: '15.5',
      },
      XL: {
        bust: '43.0',
        toFitBust: '40.0',
        frontLength: '27.5',
        toFitWaist: '34.0',
        waist: '41.0',
        shoulder: '16.0',
      },
      XXL: {
        bust: '45.5',
        toFitBust: '42.0',
        frontLength: '28.0',
        toFitWaist: '36.0',
        waist: '43.5',
        shoulder: '16.5',
      },
      '3XL': {
        bust: '48.0',
        toFitBust: '44.0',
        frontLength: '28.5',
        toFitWaist: '38.0',
        waist: '46.0',
        shoulder: '17.0',
      },
      '4XL': {
        bust: '50.5',
        toFitBust: '46.0',
        frontLength: '29.0',
        toFitWaist: '40.0',
        waist: '48.5',
        shoulder: '17.5',
      },
      '5XL': {
        bust: '53.0',
        toFitBust: '48.0',
        frontLength: '29.5',
        toFitWaist: '42.0',
        waist: '51.0',
        shoulder: '18.0',
      },
    },
    howToMeasure: [
      {
        title: 'Bust & Waist',
        detail:
          'Measure horizontally around the fullest part of the bust and narrowest part of the natural waist.',
      },
      {
        title: 'Shoulder & Front Length',
        detail:
          'Measure shoulder width corner-to-corner and vertical length from high shoulder point to hem.',
      },
    ],
  },
  UPPER_MEN: {
    garmentType: 'UPPER',
    upperLabel: 'Upper Garment Measurements',
    columns: [
      { key: 'chest', label: 'Chest', group: 'UPPER', metricType: 'length' },
      {
        key: 'toFitChest',
        label: 'To Fit Chest',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'shoulder',
        label: 'Across Shoulder',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'frontLength',
        label: 'Front Length',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'sleeveLength',
        label: 'Sleeve Length',
        group: 'UPPER',
        metricType: 'length',
      },
    ],
    standardRows: {
      XS: {
        chest: '38.0',
        toFitChest: '36.0',
        shoulder: '16.0',
        frontLength: '26.5',
        sleeveLength: '23.5',
      },
      S: {
        chest: '40.0',
        toFitChest: '38.0',
        shoulder: '16.8',
        frontLength: '27.5',
        sleeveLength: '24.0',
      },
      M: {
        chest: '42.0',
        toFitChest: '40.0',
        shoulder: '17.5',
        frontLength: '28.5',
        sleeveLength: '24.5',
      },
      L: {
        chest: '44.0',
        toFitChest: '42.0',
        shoulder: '18.2',
        frontLength: '29.5',
        sleeveLength: '25.0',
      },
      XL: {
        chest: '46.0',
        toFitChest: '44.0',
        shoulder: '19.0',
        frontLength: '30.5',
        sleeveLength: '25.5',
      },
      XXL: {
        chest: '48.0',
        toFitChest: '46.0',
        shoulder: '19.8',
        frontLength: '31.5',
        sleeveLength: '26.0',
      },
      '3XL': {
        chest: '50.0',
        toFitChest: '48.0',
        shoulder: '20.5',
        frontLength: '32.0',
        sleeveLength: '26.5',
      },
      '4XL': {
        chest: '52.0',
        toFitChest: '50.0',
        shoulder: '21.0',
        frontLength: '32.5',
        sleeveLength: '27.0',
      },
      '5XL': {
        chest: '54.0',
        toFitChest: '52.0',
        shoulder: '21.5',
        frontLength: '33.0',
        sleeveLength: '27.5',
      },
    },
    howToMeasure: [
      {
        title: 'Chest & Shoulder',
        detail:
          'Measure 1 inch below armhole flat across (x2) for chest and seam-to-seam across top shoulder.',
      },
      {
        title: 'Length & Sleeve',
        detail:
          'Measure from collar-shoulder seam down to hem, and from shoulder seam to cuff.',
      },
    ],
  },
  LOWER_BOTTOMWEAR: {
    garmentType: 'LOWER',
    lowerLabel: 'Lower Garment Measurements',
    columns: [
      {
        key: 'toFitWaist',
        label: 'To Fit Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'waist',
        label: 'Garment Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'toFitHip',
        label: 'To Fit Hip',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'outseamLength',
        label: 'Outseam Length',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'inseamLength',
        label: 'Inseam Length',
        group: 'LOWER',
        metricType: 'length',
      },
    ],
    standardRows: {
      '28': {
        toFitWaist: '28.0',
        waist: '29.0',
        toFitHip: '35.0',
        outseamLength: '40.0',
        inseamLength: '30.5',
      },
      '30': {
        toFitWaist: '30.0',
        waist: '31.0',
        toFitHip: '37.0',
        outseamLength: '40.5',
        inseamLength: '31.0',
      },
      '32': {
        toFitWaist: '32.0',
        waist: '33.0',
        toFitHip: '39.0',
        outseamLength: '41.0',
        inseamLength: '31.5',
      },
      '34': {
        toFitWaist: '34.0',
        waist: '35.0',
        toFitHip: '41.0',
        outseamLength: '41.5',
        inseamLength: '32.0',
      },
      '36': {
        toFitWaist: '36.0',
        waist: '37.0',
        toFitHip: '43.0',
        outseamLength: '42.0',
        inseamLength: '32.0',
      },
      '38': {
        toFitWaist: '38.0',
        waist: '39.0',
        toFitHip: '45.0',
        outseamLength: '42.5',
        inseamLength: '32.5',
      },
      '40': {
        toFitWaist: '40.0',
        waist: '41.0',
        toFitHip: '47.0',
        outseamLength: '43.0',
        inseamLength: '32.5',
      },
      '42': {
        toFitWaist: '42.0',
        waist: '43.0',
        toFitHip: '49.0',
        outseamLength: '43.5',
        inseamLength: '33.0',
      },
    },
    howToMeasure: [
      {
        title: 'Waist & Hip',
        detail:
          'Measure horizontally across the buttoned waistband and fullest seat area.',
      },
      {
        title: 'Outseam & Inseam',
        detail:
          'Outseam is measured from waist top to ankle hem; Inseam from crotch intersection to hem.',
      },
    ],
  },
  FOOTWEAR_UK: {
    garmentType: 'FOOTWEAR',
    columns: [
      {
        key: 'ukIndia',
        label: 'UK / India',
        group: 'GENERAL',
        metricType: 'text',
      },
      { key: 'euSize', label: 'EU Size', group: 'GENERAL', metricType: 'text' },
      {
        key: 'footLength',
        label: 'Foot Length',
        group: 'GENERAL',
        metricType: 'length',
      },
    ],
    standardRows: {
      'UK 5': { ukIndia: '5', euSize: '39', footLength: '9.5' },
      'UK 6': { ukIndia: '6', euSize: '40', footLength: '9.8' },
      'UK 7': { ukIndia: '7', euSize: '41', footLength: '10.2' },
      'UK 8': { ukIndia: '8', euSize: '42', footLength: '10.5' },
      'UK 9': { ukIndia: '9', euSize: '43', footLength: '10.8' },
      'UK 10': { ukIndia: '10', euSize: '44', footLength: '11.2' },
      'UK 11': { ukIndia: '11', euSize: '45', footLength: '11.5' },
      'UK 12': { ukIndia: '12', euSize: '46', footLength: '11.9' },
    },
    howToMeasure: [
      {
        title: 'Foot Length',
        detail:
          'Place your heel against a wall on paper, mark the longest toe tip, and measure straight distance.',
      },
    ],
  },
  SET_KIDS: {
    garmentType: 'SET',
    supportsDualSizes: true,
    upperLabel: 'Upper Garment (Top / Kurta)',
    lowerLabel: 'Lower Garment (Shorts / Pant)',
    lowerSizeOptions: [
      '0-3M',
      '3-6M',
      '6-12M',
      '1-2Y',
      '2-3Y',
      '3-4Y',
      '4-5Y',
      '5-6Y',
      '7-8Y',
      '9-10Y',
      '11-12Y',
      '13-14Y',
    ],
    columns: [
      { key: 'chest', label: 'Chest', group: 'UPPER', metricType: 'length' },
      {
        key: 'topLength',
        label: 'Top Length',
        group: 'UPPER',
        metricType: 'length',
      },
      {
        key: 'waist',
        label: 'Bottom Waist',
        group: 'LOWER',
        metricType: 'length',
      },
      {
        key: 'bottomLength',
        label: 'Bottom Length',
        group: 'LOWER',
        metricType: 'length',
      },
    ],
    standardRows: {
      '0-3M': {
        chest: '18.0',
        topLength: '11.5',
        waist: '16.5',
        bottomLength: '13.5',
      },
      '3-6M': {
        chest: '19.0',
        topLength: '12.5',
        waist: '17.5',
        bottomLength: '14.5',
      },
      '6-12M': {
        chest: '20.5',
        topLength: '14.0',
        waist: '18.5',
        bottomLength: '16.0',
      },
      '1-2Y': {
        chest: '21.5',
        topLength: '15.5',
        waist: '19.5',
        bottomLength: '18.5',
      },
      '2-3Y': {
        chest: '22.5',
        topLength: '16.5',
        waist: '20.0',
        bottomLength: '20.5',
      },
      '3-4Y': {
        chest: '23.5',
        topLength: '17.5',
        waist: '21.0',
        bottomLength: '22.5',
      },
      '4-5Y': {
        chest: '24.5',
        topLength: '18.5',
        waist: '21.5',
        bottomLength: '24.5',
      },
      '5-6Y': {
        chest: '25.5',
        topLength: '19.5',
        waist: '22.0',
        bottomLength: '26.5',
      },
      '7-8Y': {
        chest: '27.5',
        topLength: '21.5',
        waist: '23.5',
        bottomLength: '29.5',
      },
      '9-10Y': {
        chest: '29.5',
        topLength: '23.5',
        waist: '25.0',
        bottomLength: '32.5',
      },
      '11-12Y': {
        chest: '31.5',
        topLength: '25.0',
        waist: '26.5',
        bottomLength: '35.5',
      },
      '13-14Y': {
        chest: '33.5',
        topLength: '26.5',
        waist: '28.0',
        bottomLength: '37.5',
      },
    },
    howToMeasure: [
      {
        title: 'Kids Chest & Waist',
        detail:
          'Measure around the fullest part of the chest and comfortable elastic waist.',
      },
    ],
  },
  KIDS_APPAREL: {
    garmentType: 'KIDS',
    columns: [
      {
        key: 'height',
        label: 'Child Height',
        group: 'GENERAL',
        metricType: 'length',
      },
      { key: 'chest', label: 'Chest', group: 'GENERAL', metricType: 'length' },
      { key: 'waist', label: 'Waist', group: 'GENERAL', metricType: 'length' },
      {
        key: 'garmentLength',
        label: 'Length',
        group: 'GENERAL',
        metricType: 'length',
      },
    ],
    standardRows: {
      '0-3M': {
        height: '24.0',
        chest: '18.0',
        waist: '16.5',
        garmentLength: '12.0',
      },
      '3-6M': {
        height: '26.0',
        chest: '19.0',
        waist: '17.5',
        garmentLength: '13.0',
      },
      '6-12M': {
        height: '29.0',
        chest: '20.5',
        waist: '18.5',
        garmentLength: '14.5',
      },
      '1-2Y': {
        height: '33.0',
        chest: '21.5',
        waist: '19.5',
        garmentLength: '16.0',
      },
      '2-3Y': {
        height: '37.0',
        chest: '22.5',
        waist: '20.0',
        garmentLength: '17.0',
      },
      '3-4Y': {
        height: '40.0',
        chest: '23.5',
        waist: '21.0',
        garmentLength: '18.0',
      },
      '4-5Y': {
        height: '43.0',
        chest: '24.5',
        waist: '21.5',
        garmentLength: '19.0',
      },
      '5-6Y': {
        height: '45.5',
        chest: '25.5',
        waist: '22.0',
        garmentLength: '20.0',
      },
      '7-8Y': {
        height: '50.0',
        chest: '27.5',
        waist: '23.5',
        garmentLength: '22.0',
      },
      '9-10Y': {
        height: '54.5',
        chest: '29.5',
        waist: '25.0',
        garmentLength: '24.0',
      },
      '11-12Y': {
        height: '59.0',
        chest: '31.5',
        waist: '26.5',
        garmentLength: '25.5',
      },
      '13-14Y': {
        height: '63.0',
        chest: '33.5',
        waist: '28.0',
        garmentLength: '27.0',
      },
    },
    howToMeasure: [
      {
        title: 'Height & Chest',
        detail:
          'Measure child standing barefoot against a wall and around chest at fullest point.',
      },
    ],
  },
  HOME_BEDDING: {
    garmentType: 'BEDDING',
    columns: [
      { key: 'width', label: 'Width', group: 'GENERAL', metricType: 'length' },
      {
        key: 'length',
        label: 'Length',
        group: 'GENERAL',
        metricType: 'length',
      },
      {
        key: 'pillowSize',
        label: 'Pillow / Sham',
        group: 'GENERAL',
        metricType: 'text',
      },
    ],
    standardRows: {
      Single: {
        width: '60.0',
        length: '90.0',
        pillowSize: '17 × 27 in (1 pc)',
      },
      Double: {
        width: '90.0',
        length: '100.0',
        pillowSize: '17 × 27 in (2 pcs)',
      },
      Queen: {
        width: '90.0',
        length: '108.0',
        pillowSize: '18 × 28 in (2 pcs)',
      },
      King: {
        width: '108.0',
        length: '108.0',
        pillowSize: '18 × 28 in (2 pcs)',
      },
    },
    howToMeasure: [
      {
        title: 'Mattress Match',
        detail:
          'Measure mattress width and length including drop allowance for tucking.',
      },
    ],
  },
};

/** Default chart per size group (used when an article type has no template of its own). */
const SIZE_GROUP_CHART_KEY: Record<string, string> = {
  APPAREL_STANDARD: 'UPPER_MEN',
  BOTTOMWEAR_WAIST: 'LOWER_BOTTOMWEAR',
  FOOTWEAR_UK: 'FOOTWEAR_UK',
  KIDS_AGE: 'KIDS_APPAREL',
  HOME_BEDDING: 'HOME_BEDDING',
};

interface SizeGroupDef {
  code: string;
  name: string;
  description: string;
  sortOrder: number;
  sizes: { name: string; code: string; sortOrder: number }[];
}

const SIZE_GROUPS: SizeGroupDef[] = [
  {
    code: 'APPAREL_STANDARD',
    name: 'Apparel (Standard / Tops)',
    description: 'Standard alpha sizes for shirts, t-shirts, dresses, jackets',
    sortOrder: 1,
    sizes: [
      { name: 'XS', code: 'XS', sortOrder: 1 },
      { name: 'S', code: 'S', sortOrder: 2 },
      { name: 'M', code: 'M', sortOrder: 3 },
      { name: 'L', code: 'L', sortOrder: 4 },
      { name: 'XL', code: 'XL', sortOrder: 5 },
      { name: 'XXL', code: 'XXL', sortOrder: 6 },
      { name: '3XL', code: '3XL', sortOrder: 7 },
      { name: '4XL', code: '4XL', sortOrder: 8 },
      { name: '5XL', code: '5XL', sortOrder: 9 },
    ],
  },
  {
    code: 'BOTTOMWEAR_WAIST',
    name: 'Bottomwear (Waist inches)',
    description: 'Waist circumference in inches for jeans, trousers, shorts',
    sortOrder: 2,
    sizes: [
      { name: '28', code: '28', sortOrder: 1 },
      { name: '30', code: '30', sortOrder: 2 },
      { name: '32', code: '32', sortOrder: 3 },
      { name: '34', code: '34', sortOrder: 4 },
      { name: '36', code: '36', sortOrder: 5 },
      { name: '38', code: '38', sortOrder: 6 },
      { name: '40', code: '40', sortOrder: 7 },
      { name: '42', code: '42', sortOrder: 8 },
    ],
  },
  {
    code: 'FOOTWEAR_UK',
    name: 'Footwear (UK / India)',
    description: 'Standard footwear sizes UK 5 through UK 12',
    sortOrder: 3,
    sizes: [
      { name: 'UK 5', code: 'UK-5', sortOrder: 1 },
      { name: 'UK 6', code: 'UK-6', sortOrder: 2 },
      { name: 'UK 7', code: 'UK-7', sortOrder: 3 },
      { name: 'UK 8', code: 'UK-8', sortOrder: 4 },
      { name: 'UK 9', code: 'UK-9', sortOrder: 5 },
      { name: 'UK 10', code: 'UK-10', sortOrder: 6 },
      { name: 'UK 11', code: 'UK-11', sortOrder: 7 },
      { name: 'UK 12', code: 'UK-12', sortOrder: 8 },
    ],
  },
  {
    code: 'KIDS_AGE',
    name: 'Kids Age Sizes',
    description: 'Infant months and growing kids age ranges',
    sortOrder: 4,
    sizes: [
      { name: '0-3M', code: '0-3M', sortOrder: 1 },
      { name: '3-6M', code: '3-6M', sortOrder: 2 },
      { name: '6-12M', code: '6-12M', sortOrder: 3 },
      { name: '1-2Y', code: '1-2Y', sortOrder: 4 },
      { name: '2-3Y', code: '2-3Y', sortOrder: 5 },
      { name: '3-4Y', code: '3-4Y', sortOrder: 6 },
      { name: '4-5Y', code: '4-5Y', sortOrder: 7 },
      { name: '5-6Y', code: '5-6Y', sortOrder: 8 },
      { name: '7-8Y', code: '7-8Y', sortOrder: 9 },
      { name: '9-10Y', code: '9-10Y', sortOrder: 10 },
      { name: '11-12Y', code: '11-12Y', sortOrder: 11 },
      { name: '13-14Y', code: '13-14Y', sortOrder: 12 },
    ],
  },
  {
    code: 'FREE_SIZE',
    name: 'Free Size / Universal',
    description: 'Single size or universal fitting products',
    sortOrder: 5,
    sizes: [
      { name: 'Free Size', code: 'FREE_SIZE', sortOrder: 1 },
      { name: 'One Size', code: 'ONE_SIZE', sortOrder: 2 },
    ],
  },
  {
    code: 'BEAUTY_VOLUME',
    name: 'Beauty Pack Volume (ml)',
    description:
      'Net liquid/serum volume packs for skincare, haircare and fragrances',
    sortOrder: 6,
    sizes: [
      { name: '30 ml', code: '30ML', sortOrder: 1 },
      { name: '50 ml', code: '50ML', sortOrder: 2 },
      { name: '100 ml', code: '100ML', sortOrder: 3 },
      { name: '150 ml', code: '150ML', sortOrder: 4 },
      { name: '200 ml', code: '200ML', sortOrder: 5 },
      { name: '250 ml', code: '250ML', sortOrder: 6 },
      { name: '500 ml', code: '500ML', sortOrder: 7 },
    ],
  },
  {
    code: 'HOME_BEDDING',
    name: 'Bedding Sizes (Mattress Fit)',
    description:
      'Standard Indian mattress dimensions for bedsheets, quilts and comforters',
    sortOrder: 7,
    sizes: [
      { name: 'Single', code: 'SINGLE', sortOrder: 1 },
      { name: 'Double', code: 'DOUBLE', sortOrder: 2 },
      { name: 'Queen', code: 'QUEEN', sortOrder: 3 },
      { name: 'King', code: 'KING', sortOrder: 4 },
    ],
  },
];

/**
 * Article type (seed.ts slug) → size groups. gender: undefined = all genders.
 * chart: a template key that overrides the group's default chart for this article type × gender.
 */
interface MappingDef {
  group: string;
  gender?: Gender;
  isDefault?: boolean;
  chart?: string;
}

const ADULT_TOP = (men: string, women: string): MappingDef[] => [
  {
    group: 'APPAREL_STANDARD',
    gender: Gender.MEN,
    isDefault: true,
    chart: men,
  },
  {
    group: 'APPAREL_STANDARD',
    gender: Gender.WOMEN,
    isDefault: true,
    chart: women,
  },
  {
    group: 'APPAREL_STANDARD',
    gender: Gender.UNISEX,
    isDefault: true,
    chart: men,
  },
];
const KIDS = (chart = 'KIDS_APPAREL'): MappingDef[] => [
  { group: 'KIDS_AGE', gender: Gender.BOYS, isDefault: true, chart },
  { group: 'KIDS_AGE', gender: Gender.GIRLS, isDefault: true, chart },
];
const BOTTOMS: MappingDef[] = [
  { group: 'BOTTOMWEAR_WAIST', gender: Gender.MEN, isDefault: true },
  { group: 'BOTTOMWEAR_WAIST', gender: Gender.WOMEN, isDefault: true },
  { group: 'BOTTOMWEAR_WAIST', gender: Gender.UNISEX, isDefault: true },
  { group: 'APPAREL_STANDARD' },
  ...KIDS(),
];
const FOOTWEAR: MappingDef[] = [{ group: 'FOOTWEAR_UK', isDefault: true }];
const ONE_SIZE: MappingDef[] = [{ group: 'FREE_SIZE', isDefault: true }];

const ARTICLE_TYPE_SIZES: Record<string, MappingDef[]> = {
  tshirts: [...ADULT_TOP('UPPER_MEN', 'UPPER_WOMEN'), ...KIDS()],
  shirts: [...ADULT_TOP('UPPER_MEN', 'UPPER_WOMEN'), ...KIDS()],
  tops: [...ADULT_TOP('UPPER_MEN', 'UPPER_WOMEN'), ...KIDS()],
  kurtas: [
    ...ADULT_TOP('SET_MEN_ETHNIC', 'SET_WOMEN_KURTA'),
    ...KIDS('SET_KIDS'),
  ],
  'kurta-sets': [
    ...ADULT_TOP('SET_MEN_ETHNIC', 'SET_WOMEN_KURTA'),
    ...KIDS('SET_KIDS'),
  ],
  'lehenga-choli': [
    {
      group: 'APPAREL_STANDARD',
      gender: Gender.WOMEN,
      isDefault: true,
      chart: 'SET_WOMEN_KURTA',
    },
    ...KIDS('SET_KIDS'),
    { group: 'FREE_SIZE' },
  ],
  jeans: BOTTOMS,
  trousers: BOTTOMS,
  sarees: ONE_SIZE,
  'briefs-trunks': [{ group: 'APPAREL_STANDARD', isDefault: true }, ...KIDS()],
  'night-suits': [
    ...ADULT_TOP('UPPER_MEN', 'UPPER_WOMEN'),
    ...KIDS('SET_KIDS'),
  ],
  'casual-shoes': FOOTWEAR,
  'sports-shoes': FOOTWEAR,
  'flip-flops': FOOTWEAR,
  heels: FOOTWEAR,
  handbags: ONE_SIZE,
  earrings: ONE_SIZE,
  watches: ONE_SIZE,
  lipstick: ONE_SIZE,
};

const json = (key?: string) =>
  key && SIZE_CHART_TEMPLATES[key]
    ? (SIZE_CHART_TEMPLATES[key] as unknown as Prisma.InputJsonValue)
    : Prisma.DbNull;

export async function seedSizes(prisma: PrismaClient) {
  const groupIds = new Map<string, bigint>();
  for (const g of SIZE_GROUPS) {
    const data = {
      name: g.name,
      description: g.description,
      sortOrder: g.sortOrder,
      sizeChartConfig: json(SIZE_GROUP_CHART_KEY[g.code]),
    };
    const group = await prisma.sizeGroup.upsert({
      where: { code: g.code },
      update: data,
      create: { code: g.code, ...data },
    });
    groupIds.set(g.code, group.id);
    for (const s of g.sizes) {
      await prisma.size.upsert({
        where: { sizeGroupId_code: { sizeGroupId: group.id, code: s.code } },
        update: { name: s.name, sortOrder: s.sortOrder },
        create: {
          sizeGroupId: group.id,
          code: s.code,
          name: s.name,
          sortOrder: s.sortOrder,
        },
      });
    }
  }

  let mapped = 0;
  for (const [slug, defs] of Object.entries(ARTICLE_TYPE_SIZES)) {
    const category = await prisma.category.findUnique({ where: { slug } });
    if (!category) {
      console.warn(`  ! size mapping skipped: no category "${slug}"`);
      continue;
    }
    for (const [i, def] of defs.entries()) {
      const sizeGroupId = groupIds.get(def.group);
      if (!sizeGroupId) throw new Error(`Unknown size group ${def.group}`);
      const gender = def.gender ?? null;
      const data = {
        isDefault: def.isDefault ?? false,
        sizeChartConfig: json(def.chart),
        sortOrder: i,
      };
      // Prisma cannot upsert on a compound key with a NULL member, so find first.
      const existing = await prisma.categorySizeGroup.findFirst({
        where: { categoryId: category.id, sizeGroupId, gender },
      });
      if (existing)
        await prisma.categorySizeGroup.update({
          where: { id: existing.id },
          data,
        });
      else
        await prisma.categorySizeGroup.create({
          data: { categoryId: category.id, sizeGroupId, gender, ...data },
        });
      mapped++;
    }
  }
  return { groups: SIZE_GROUPS.length, mapped };
}
