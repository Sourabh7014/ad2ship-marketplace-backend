import { HttpStatus } from '@nestjs/common';

/**
 * ONE place for every message the API sends — errors and successes.
 *
 * Writing rules (keep new messages consistent):
 * - Plain, polite English, Indian spelling (cheque, authorisation, centre).
 * - Sentence case and a full stop at the end.
 * - Say what happened, then what the person can do next.
 * - Never expose internals: enum values (UNDER_REVIEW), table / column / constraint
 *   names, endpoint paths, stack traces. Use labels from ./labels instead.
 * - Errors also carry a stable `code` (the key below). Frontends should switch on the
 *   code, never on the message text — wording may change, codes will not.
 * - Adding a language later = translate this file; codes stay the same.
 */

export type MessageParams = Record<string, string | number>;
type Text = string | ((p: MessageParams) => string);

interface ErrorDef {
  status: HttpStatus;
  message: Text;
}

export const ERRORS = {
  // ---------------------------------------------------------------- general
  VALIDATION_FAILED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      String(p.summary || 'Please check the details you entered.'),
  },
  INVALID_REQUEST_BODY: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The request could not be read. Please send the details as valid JSON.',
  },
  REQUEST_TOO_LARGE: {
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    message: 'The request is too large. Please send less data at a time.',
  },
  INVALID_ID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This link is not valid. Please go back and try again.',
  },
  ROUTE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This API endpoint does not exist.',
  },
  NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'The requested record was not found.',
  },
  DUPLICATE_VALUE: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This ${p.field} is already in use.`,
  },
  RELATED_RECORD_MISSING: {
    status: HttpStatus.BAD_REQUEST,
    message: 'A linked record was not found. Please refresh and try again.',
  },
  INVALID_DATA: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Some of the details are not valid. Please check them and try again.',
  },
  STATUS_CHANGED: {
    status: HttpStatus.CONFLICT,
    message:
      'This was updated by someone else just now. Please refresh and try again.',
  },
  REQUEST_FAILED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This request could not be completed. Please check the details and try again.',
  },
  TOO_MANY_REQUESTS: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: 'Too many attempts. Please wait a moment and try again.',
  },
  SERVICE_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'This service is temporarily unavailable. Please try again later.',
  },
  INTERNAL_ERROR: {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message:
      'Something went wrong on our side. Please try again in a few minutes.',
  },

  // ----------------------------------------------------------- login & access
  AUTH_REQUIRED: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Please log in to continue.',
  },
  SESSION_EXPIRED: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Your session has expired. Please log in again.',
  },
  SESSION_INVALID: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Your session is not valid. Please log in again.',
  },
  INVALID_CREDENTIALS: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'The email or password you entered is incorrect.',
  },
  ADMIN_IDENTIFIER_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid email address or 10-digit mobile number.',
  },
  ACCOUNT_INACTIVE: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Your account is inactive. Please contact support.',
  },
  NOT_A_SELLER_LOGIN: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'This login is not linked to a seller account.',
  },
  SELLER_SUSPENDED: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Your seller account is suspended. Please contact support.',
  },
  SELLER_CLOSED: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'This seller account has been closed. Please contact support.',
  },
  FORBIDDEN: {
    status: HttpStatus.FORBIDDEN,
    message:
      "You don't have permission to do this. Please ask your administrator for access.",
  },
  ACCOUNT_EXISTS: {
    status: HttpStatus.CONFLICT,
    message:
      'An account with this email or mobile number already exists. Please log in instead.',
  },
  WRONG_CURRENT_PASSWORD: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Your current password is incorrect.',
  },
  SAME_PASSWORD: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Your new password must be different from your current password.',
  },
  SIGNUP_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'Seller sign-up is temporarily unavailable. Please try again later.',
  },

  // ------------------------------------------------------------- KYC status
  SELLER_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Seller account not found.',
  },
  KYC_UNDER_REVIEW: {
    status: HttpStatus.CONFLICT,
    message:
      'Your KYC is under review, so changes are locked for now. You can edit it again if our team asks for corrections.',
  },
  KYC_ALREADY_APPROVED: {
    status: HttpStatus.CONFLICT,
    message:
      'Your KYC is already approved. Please contact support to change these details.',
  },
  KYC_REJECTED: {
    status: HttpStatus.CONFLICT,
    message:
      'Your seller application was not approved. Please contact support for help.',
  },
  KYC_ALREADY_SUBMITTED: {
    status: HttpStatus.CONFLICT,
    message: 'Your KYC has already been submitted and is waiting for review.',
  },
  KYC_INCOMPLETE: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Please complete these steps before submitting: ${p.steps}.${p.documents ? ` Documents still needed: ${p.documents}.` : ''}`,
  },
  KYC_RULES_NOT_CONFIGURED: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'Document requirements are not set up yet. Please contact support.',
  },

  // ------------------------------------------------------- business details
  INVALID_MOBILE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid 10-digit mobile number.',
  },
  EMAIL_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This email is already used by another seller account.',
  },
  PAN_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This PAN is already registered with another seller account.',
  },
  PAN_CHANGE_BLOCKED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `GSTIN ${p.gstin} belongs to a different PAN. Remove it before changing your PAN.`,
  },

  // -------------------------------------------------------------------- GST
  GSTIN_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter your GSTIN.',
  },
  GSTIN_INVALID_FORMAT: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid 15-character GSTIN, for example 08ABCDE1234F1Z5.',
  },
  GSTIN_INVALID_STATE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The state code at the start of this GSTIN is not valid.',
  },
  GSTIN_CHECKSUM_FAILED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This GSTIN looks incorrect. Please check each character and try again.',
  },
  GSTIN_STATE_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The selected state does not match the state in the GSTIN.',
  },
  GSTIN_PAN_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This GSTIN does not belong to the PAN in your business details.',
  },
  GSTIN_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This GSTIN is already registered on the marketplace.',
  },
  GST_STATE_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `You have already added GST details for ${p.state}. Remove them first if you want to add new ones.`,
  },
  GST_TYPE_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `All your GST registrations must be of the same type. Your existing registration is "${p.type}".`,
  },
  GST_ENROLLED_ONE_STATE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Sellers without GST can sell from one state only.',
  },
  ENROLMENT_ID_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid GST enrolment ID (8 to 20 letters or digits).',
  },
  ENROLMENT_STATE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select the state of your GST enrolment.',
  },
  ENROLLED_WAREHOUSES_OUTSIDE_STATE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Sellers without GST can ship only within their own state. Remove warehouses in other states first.',
  },
  GST_REGISTRATION_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'GST details not found.',
  },
  GST_REGISTRATION_VERIFIED: {
    status: HttpStatus.CONFLICT,
    message: 'Verified GST details cannot be removed. Please contact support.',
  },

  // ------------------------------------------------------- documents & files
  FILE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Please choose a file to upload.',
  },
  FILE_TOO_LARGE: {
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    message: 'This file is too large. The maximum size is 5 MB.',
  },
  FILE_TYPE_NOT_ALLOWED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Only PDF, JPG, PNG or WEBP files can be uploaded.',
  },
  FILE_FIELD_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Please send the file in the "file" field.',
  },
  FILE_COUNT_EXCEEDED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Please upload one file at a time.',
  },
  FILE_NOT_FOUND: {
    status: HttpStatus.BAD_REQUEST,
    message: 'We could not find this file. Please upload it again.',
  },
  DOCUMENT_TYPE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select a valid document type.',
  },
  GST_CERTIFICATE_STATE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'You have GST registrations in more than one state. Choose the state this certificate is for.',
  },
  GST_DETAILS_FIRST: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Add your GST details before uploading the GST certificate.',
  },
  GST_REGISTRATION_NOT_YOURS: {
    status: HttpStatus.BAD_REQUEST,
    message: 'These GST details do not belong to your account.',
  },
  BRAND_NOT_ALLOWED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'A brand can be selected only for a trademark certificate or a brand authorisation letter.',
  },
  BRAND_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Brand not found.',
  },
  PAN_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid PAN, for example ABCDE1234F.',
  },
  PAN_DOES_NOT_MATCH: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This PAN does not match the PAN in your business details.',
  },
  DOCUMENT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Document not found.',
  },
  DOCUMENT_AMBIGUOUS: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `You have more than one ${p.document}. Please choose the one you mean from the list.`,
  },
  DOCUMENT_VERIFIED_LOCKED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.document} is already verified, so it cannot be removed. Upload a new file if it needs to change.`,
  },

  // -------------------------------------------------------------- bank
  ACCOUNT_NUMBER_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid bank account number (9 to 18 digits).',
  },
  IFSC_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid IFSC code, for example HDFC0001234.',
  },
  BANK_ACCOUNT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Bank account not found.',
  },
  BANK_ACCOUNT_REPLACED: {
    status: HttpStatus.CONFLICT,
    message: 'This bank account has been replaced by a newer one.',
  },
  BANK_ACCOUNT_ALREADY_REVIEWED: {
    status: HttpStatus.CONFLICT,
    message: 'This bank account has already been reviewed.',
  },

  // ---------------------------------------------------------- warehouses
  WAREHOUSE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Warehouse not found.',
  },
  WAREHOUSE_DEFAULT_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'To change your default warehouse, mark another warehouse as the default.',
  },
  LOCATION_INCOMPLETE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The map location is incomplete. Please pin the warehouse on the map again.',
  },
  OPENING_AFTER_CLOSING: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Opening time must be earlier than closing time.',
  },
  STATE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select a valid state.',
  },
  ENROLLED_STATE_ONLY: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Sellers without GST can ship only within ${p.state}. Please add a warehouse in ${p.state}.`,
  },
  WAREHOUSE_NOT_VERIFIED: {
    status: HttpStatus.CONFLICT,
    message: 'This warehouse has not been verified yet.',
  },
  WAREHOUSE_NOT_PENDING: {
    status: HttpStatus.CONFLICT,
    message: 'Only a warehouse that is pending verification can be approved.',
  },
  WAREHOUSE_SELLER_NOT_ACTIVE: {
    status: HttpStatus.CONFLICT,
    message:
      'The seller must be approved and active before this warehouse can be approved.',
  },
  PINCODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid 6-digit pincode.',
  },

  // ----------------------------------------------------------- same-day
  SAME_DAY_OFF: {
    status: HttpStatus.CONFLICT,
    message: 'Same-day delivery is not available right now.',
  },
  SAME_DAY_NEEDS_APPROVAL: {
    status: HttpStatus.CONFLICT,
    message:
      'You can request same-day delivery once your seller account is approved.',
  },
  SAME_DAY_ALREADY_REQUESTED: {
    status: HttpStatus.CONFLICT,
    message: 'A same-day request for this warehouse is already under review.',
  },
  SAME_DAY_ALREADY_ACTIVE: {
    status: HttpStatus.CONFLICT,
    message: 'Same-day delivery is already active for this warehouse.',
  },
  SAME_DAY_LOCATION_EXISTS: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This warehouse already has a map location. To change it, edit the warehouse.',
  },
  SAME_DAY_LOCATION_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Pin this warehouse on the map. Same-day riders are booked using its exact location.',
  },
  SAME_DAY_CUTOFF_OUTSIDE_HOURS: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `The order cutoff time must be between the opening time (${p.open}) and the closing time (${p.close}).`,
  },
  SAME_DAY_NOTHING_TO_APPROVE: {
    status: HttpStatus.CONFLICT,
    message: 'There is no same-day request to approve for this warehouse.',
  },
  SAME_DAY_REJECT_NOT_PENDING: {
    status: HttpStatus.CONFLICT,
    message: 'Only a pending same-day request can be rejected.',
  },
  SAME_DAY_PAUSE_NOT_ACTIVE: {
    status: HttpStatus.CONFLICT,
    message: 'Only active same-day delivery can be paused.',
  },
  SAME_DAY_SELLER_NOT_ACTIVE: {
    status: HttpStatus.CONFLICT,
    message:
      'The seller must be approved and active to offer same-day delivery.',
  },
  SAME_DAY_NO_LOCATION: {
    status: HttpStatus.CONFLICT,
    message: 'This warehouse does not have a map location yet.',
  },
  SAME_DAY_CAPACITY_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Set how many same-day orders this warehouse can handle per day.',
  },
  SAME_DAY_NOT_ACTIVE_FOR_AREAS: {
    status: HttpStatus.CONFLICT,
    message:
      'Approve same-day delivery for this warehouse before adding same-day pincodes.',
  },

  // ------------------------------------------------ categories & agreement
  CATEGORY_NOT_AVAILABLE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Some of the selected categories are no longer available. Please refresh and select again.',
  },
  CATEGORY_REQUEST_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Category request not found.',
  },
  AGREEMENT_OUTDATED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Please accept the latest seller agreement (version ${p.version}).`,
  },

  // ------------------------------------------------------- admin review
  REASON_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Please add a reason. The seller will see it.',
  },
  DOCUMENT_NOT_LATEST: {
    status: HttpStatus.CONFLICT,
    message: 'Only the latest version of a document can be reviewed.',
  },
  REVIEW_NOT_STARTED: {
    status: HttpStatus.CONFLICT,
    message: 'Start the review before approving this seller.',
  },
  SELLER_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the seller's KYC is "${p.status}".`,
  },
  APPROVAL_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This seller cannot be approved yet: ${p.items}.`,
  },

  // ------------------------------------------------------ seller store
  STORE_CONTACT_OWNER_ONLY: {
    status: HttpStatus.FORBIDDEN,
    message:
      'Only the store owner can change the store email or contact number.',
  },
  STORE_EMAIL_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This email is already used by another store.',
  },

  // ----------------------------------------------------------- taxonomy
  CATEGORY_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This category was not found. Please refresh and try again.',
  },

  // ------------------------------------------- brand & category access
  BRAND_OF_ANOTHER_SELLER: {
    status: HttpStatus.FORBIDDEN,
    message: 'This brand belongs to another seller, so it cannot be sold.',
  },
  BRAND_IS_YOURS: {
    status: HttpStatus.CONFLICT,
    message: 'This is your own brand, so you can already sell it.',
  },
  BRAND_ACCESS_ALREADY_APPROVED: {
    status: HttpStatus.CONFLICT,
    message: (p) => `You are already approved to sell ${p.brand}.`,
  },
  BRAND_ACCESS_ALREADY_REQUESTED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Your request to sell ${p.brand} is already waiting for review.`,
  },
  BRAND_PROOF_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Upload a trademark certificate or a brand authorisation letter for ${p.brand} first.`,
  },
  BRAND_NOT_APPROVED: {
    status: HttpStatus.FORBIDDEN,
    message: (p) =>
      `You are not approved to sell ${p.brand} yet. Request brand access first.`,
  },
  BRAND_ACCESS_EXPIRED: {
    status: HttpStatus.FORBIDDEN,
    message: (p) =>
      `Your approval to sell ${p.brand} ended on ${p.date}. Upload a new authorisation and request access again.`,
  },
  BRAND_ALREADY_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.brand} is already on the marketplace. Request access to it instead of adding a new brand.`,
  },
  BRAND_REQUEST_PENDING: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `You have already asked us to add ${p.brand}. Please wait for our review.`,
  },
  BRAND_REQUEST_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Brand request not found.',
  },
  BRAND_ACCESS_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Brand access request not found.',
  },
  BRAND_NAME_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `A brand named ${p.brand} already exists. Link the request to that brand instead.`,
  },
  CATEGORY_REQUEST_PENDING: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `You have already suggested ${p.category}. Please wait for our review.`,
  },
  CATEGORY_PARENT_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'A new category can be suggested under a main category or a sub-category only.',
  },
  CATEGORY_NOT_APPROVED: {
    status: HttpStatus.FORBIDDEN,
    message: (p) =>
      `You are not approved to sell in ${p.category}. Ask for this category from your KYC page first.`,
  },
  CATEGORY_NOT_ARTICLE_TYPE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Choose the exact product type, for example T-Shirts or Kurtas, not a broader category.',
  },
  REQUEST_ALREADY_DECIDED: {
    status: HttpStatus.CONFLICT,
    message: 'This request has already been reviewed.',
  },

  // ------------------------------------------------------- size charts
  SIZE_CHART_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'Size chart not found.',
  },
  SIZE_CHART_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `The size chart is not valid: ${p.reason}`,
  },
  SIZE_CHART_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This size chart is for a different product type or brand. Choose another size chart.',
  },

  // ---------------------------------------------------------- products
  PRODUCT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This product was not found. Please refresh and try again.',
  },
  PRODUCT_NOT_EDITABLE: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This product is "${p.status}", so it cannot be changed.`,
  },
  PRODUCT_HAS_RESERVED_STOCK: {
    status: HttpStatus.CONFLICT,
    message:
      'Some units of this product are reserved for open orders. Move it to draft now and delete it after those orders are shipped.',
  },
  PRODUCT_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the product is "${p.status}".`,
  },
  PRODUCT_INCOMPLETE: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Please complete these before making the product active: ${p.items}.`,
  },
  PRODUCT_NEEDS_IMAGE: {
    status: HttpStatus.CONFLICT,
    message:
      'An active product needs at least one image. Add another image first, or move the product to draft.',
  },
  PRODUCT_NEEDS_SIZE: {
    status: HttpStatus.CONFLICT,
    message:
      'An active product needs at least one size that is on. Turn on another size first, or move the product to draft.',
  },
  HSN_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter the HSN code for this product.',
  },
  HSN_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid HSN code of 4, 6 or 8 digits.',
  },
  ATTRIBUTES_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Some product details are not valid. Please check the highlighted fields.',
  },
  STYLE_GROUP_TAKEN: {
    status: HttpStatus.CONFLICT,
    message:
      'This style group code is already used by another seller. Choose a different code.',
  },
  STYLE_GROUP_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Products in one style group must have the same brand and product type.',
  },
  PRODUCT_HAS_SIZES: {
    status: HttpStatus.CONFLICT,
    message:
      'Remove the sizes of this product before changing its product type or gender.',
  },
  PRODUCT_NOT_OWNER: {
    status: HttpStatus.FORBIDDEN,
    message: 'You can only change products that your store added.',
  },
  PRODUCT_SELLER_NOT_APPROVED: {
    status: HttpStatus.FORBIDDEN,
    message:
      'You can add products once your seller account is approved. Please finish your KYC and wait for the review.',
  },
  PRODUCT_WITHOUT_SELLER: {
    status: HttpStatus.CONFLICT,
    message:
      'This product does not belong to a seller, so it cannot be changed here.',
  },
  DEPARTMENT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This department was not found. Please refresh and try again.',
  },

  // ------------------------------------------------------ product images
  MEDIA_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This image was not found. Please refresh and try again.',
  },
  MEDIA_LIMIT_REACHED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `A product can have up to ${p.max} images. Remove one to add another.`,
  },
  MEDIA_ALREADY_ADDED: {
    status: HttpStatus.CONFLICT,
    message: 'This image is already added to the product.',
  },
  MEDIA_ORDER_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Send every image of this product exactly once, in the new order.',
  },

  // ----------------------------------------------------- product sizes
  VARIANT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This size was not found. Please refresh and try again.',
  },
  NO_SIZES_FOR_CATEGORY: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Sizes are not set up for this product type yet. Please contact support.',
  },
  SIZE_NOT_IN_CATEGORY: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `${p.sizes} is not a size for this product type. Choose sizes from the list.`,
  },
  SIZE_REPEATED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `Size ${p.size} is repeated. Add each size once.`,
  },
  VARIANT_SIZE_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This product already has size ${p.sizes}.`,
  },
  BARCODE_ONE_SIZE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'A barcode belongs to one size. Add the sizes first, then set the barcode of each size.',
  },
  BARCODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid barcode (EAN / GTIN) of 8 to 14 digits.',
  },
  BARCODE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'Another size of this product already uses this barcode.',
  },
  VARIANT_DELETE_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message:
      'Sizes can be removed only while the product is a draft. Turn the size off instead, or move the product to draft first.',
  },
  VARIANT_HAS_STOCK_HISTORY: {
    status: HttpStatus.CONFLICT,
    message:
      'This size has stock history, so it cannot be removed. Turn it off instead.',
  },
  VARIANT_INACTIVE: {
    status: HttpStatus.CONFLICT,
    message: 'This size is turned off. Turn it on before selling it.',
  },

  // ---------------------------------------------------------- listings
  LISTING_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This listing was not found. Please refresh and try again.',
  },
  LISTING_ITEMS_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Add the size, SKU, MRP and selling price for at least one size.',
  },
  LISTING_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: (p) => `You already have a listing for size ${p.size}.`,
  },
  LISTING_VARIANT_REPEATED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The same size is listed twice. Add each size once.',
  },
  PRICE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The selling price must be more than ₹0 and not more than the MRP.',
  },
  SELLER_SKU_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) => `You already use the SKU ${p.sku} on another listing.`,
  },
  SELLER_SKU_REPEATED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `The SKU ${p.sku} is repeated. Each size needs its own SKU.`,
  },
  PRODUCT_NOT_LISTABLE: {
    status: HttpStatus.CONFLICT,
    message:
      'This product is not available for listing. Choose a live product or one of your own.',
  },
  LISTING_SELLER_NOT_APPROVED: {
    status: HttpStatus.CONFLICT,
    message: 'Your listings can go live once your seller account is approved.',
  },
  LISTING_PRODUCT_NOT_LIVE: {
    status: HttpStatus.CONFLICT,
    message:
      'This product is not active. Its listings can go live once the product is active.',
  },
  LISTING_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message:
      'This listing was blocked by our team, so its status cannot be changed. Please contact support.',
  },
  LISTING_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the listing is "${p.status}".`,
  },
  LISTING_HAS_RESERVED_STOCK: {
    status: HttpStatus.CONFLICT,
    message:
      'Some units of this listing are reserved for open orders. Pause it now and delete it after those orders are shipped.',
  },
  /** A bulk-publish result for a size that has no listing; never thrown on its own. */
  LISTING_MISSING: {
    status: HttpStatus.CONFLICT,
    message: 'Set your SKU and price for this size before it can go live.',
  },

  // ------------------------------------------------------ bulk publish
  BULK_PUBLISH_NOTHING_SELECTED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select at least one product to publish.',
  },
  BULK_PUBLISH_EXPECTED_COUNT: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Send the number of product groups the list showed, so we publish exactly what you confirmed.',
  },
  BULK_PUBLISH_TOO_MANY: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `More than ${p.max} products match this filter, so nothing was published. Narrow the filter or select the products instead.`,
  },
  BULK_SCOPE_CHANGED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `The list changed since you looked: ${p.groups} product groups match this filter now, not ${p.expected}. Nothing was published. Refresh the list and try again.`,
  },

  // --------------------------------------------------------- inventory
  INVENTORY_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This stock record was not found. Please refresh and try again.',
  },
  INVENTORY_TARGET_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select the stock record, or the listing and the warehouse.',
  },
  STOCK_BELOW_RESERVED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Stock cannot go below ${p.reserved} units, because they are reserved for open orders.`,
  },
  STOCK_DELTA_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter how many units to add or remove. It cannot be 0.',
  },
  DAMAGED_DELTA_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter how many units are damaged, as a number above 0.',
  },
  WAREHOUSE_INACTIVE: {
    status: HttpStatus.CONFLICT,
    message: 'This warehouse is inactive. Choose another warehouse.',
  },

  // ------------------------------------------------- customer app login
  OTP_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The OTP is incorrect or has expired. Please check it or request a new one.',
  },
  OTP_ATTEMPTS_EXCEEDED: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: 'Too many wrong attempts. Please request a new OTP.',
  },
  OTP_SEND_LIMIT: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: (p) =>
      `Too many OTP requests. Please try again in ${p.minutes} minutes.`,
  },
  OTP_DELIVERY_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'We could not send the OTP right now. Please try again in a little while.',
  },
  CUSTOMER_BLOCKED: {
    status: HttpStatus.FORBIDDEN,
    message: 'This account has been blocked. Please contact customer support.',
  },
  CUSTOMER_EMAIL_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This email is already used by another account.',
  },
  EMAIL_NOT_ADDED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Add your email address to your profile first.',
  },
  EMAIL_ALREADY_VERIFIED: {
    status: HttpStatus.CONFLICT,
    message: 'Your email address is already verified.',
  },
  CUSTOMER_PHONE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This mobile number is already registered with another account.',
  },
  PHONE_UNCHANGED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This is already your mobile number. Enter a different number.',
  },
  PHONE_CHANGE_EXPIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Your verification has expired. Please verify your current mobile number again.',
  },
  PHOTO_TYPE_NOT_ALLOWED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Only JPG, PNG or WEBP images can be uploaded.',
  },
  PHOTO_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'You have not added a profile photo yet.',
  },
  DATE_OF_BIRTH_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter a valid date of birth, for example 15-05-1998.',
  },
  ADDRESS_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This address was not found. Please refresh and try again.',
  },
  ADDRESS_ID_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select an address.',
  },
  CARD_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This card was not found. Please refresh and try again.',
  },
  CARD_ALREADY_SAVED: {
    status: HttpStatus.CONFLICT,
    message: 'This card is already saved.',
  },
  CARD_EXPIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This card has expired. Please add a card that is still valid.',
  },
  CARD_LIMIT_REACHED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `You can save up to ${p.max} cards. Remove one to add another.`,
  },
  UPI_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This UPI ID was not found. Please refresh and try again.',
  },
  UPI_ALREADY_SAVED: {
    status: HttpStatus.CONFLICT,
    message: 'This UPI ID is already saved.',
  },
  UPI_LIMIT_REACHED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `You can save up to ${p.max} UPI IDs. Remove one to add another.`,
  },

  // ------------------------------------------------- user: cart & wishlist
  PRODUCT_UNAVAILABLE: {
    status: HttpStatus.NOT_FOUND,
    message: 'This product is no longer available.',
  },
  SIZE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select a size.',
  },
  SIZE_NOT_OF_PRODUCT: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Select a size of this product.',
  },
  SIZE_OUT_OF_STOCK: {
    status: HttpStatus.CONFLICT,
    message: 'This size is out of stock right now.',
  },
  QUANTITY_NOT_AVAILABLE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Only ${p.available} left in stock. Please choose a smaller quantity.`,
  },
  QUANTITY_LIMIT: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `You can buy up to ${p.max} units of this item.`,
  },
  CART_ITEM_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message:
      'This item is no longer in your cart. Please refresh and try again.',
  },
  CART_FULL: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Your cart can hold up to ${p.max} items. Remove one to add another.`,
  },
  WISHLIST_ITEM_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message:
      'This product is not in your wishlist. Please refresh and try again.',
  },
  WISHLIST_FULL: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Your wishlist can hold up to ${p.max} products. Remove one to add another.`,
  },
  VISITOR_ID_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'We could not recognise this device. Please reload the page and try again.',
  },

  // ------------------------------------------------------ user: checkout
  CART_EMPTY: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Your cart is empty. Add something to it first.',
  },
  CHECKOUT_INPUT_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      String(p.detail || 'Some of the checkout details are not valid.'),
  },
  CHECKOUT_EXPIRED: {
    status: HttpStatus.CONFLICT,
    message:
      'This checkout was open for too long. Please review your order again.',
  },
  CHECKOUT_ALREADY_USED: {
    status: HttpStatus.CONFLICT,
    message:
      'An order has already been placed from this checkout. Please look in your orders.',
  },
  CHECKOUT_PRICE_CHANGED: {
    status: HttpStatus.CONFLICT,
    message:
      'The price of your order has changed. Please review it and try again.',
  },
  CART_CHANGED: {
    status: HttpStatus.CONFLICT,
    message: 'Your cart has changed. Please review your order again.',
  },
  DELIVERY_OPTION_CHANGED: {
    status: HttpStatus.CONFLICT,
    message:
      'The delivery of your order has changed. Please review it and try again.',
  },
  DELIVERY_UNAVAILABLE: {
    status: HttpStatus.CONFLICT,
    message: 'This cannot be delivered to your address this way.',
  },
  INSUFFICIENT_STOCK: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      Number(p.available) > 0
        ? `Only ${p.available} can be delivered to you. Please choose a smaller quantity.`
        : 'This item is out of stock for your address.',
  },
  WAREHOUSE_CAPACITY_FULL: {
    status: HttpStatus.CONFLICT,
    message:
      'No more same-day deliveries can be taken today. Please choose another delivery option.',
  },
  MIN_ORDER_VALUE: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `The smallest order for this delivery is ₹${p.amount}.`,
  },
  ADDRESS_INCOMPLETE: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This address is not complete. Please check the name, phone, city, state and pincode.',
  },
  COUPON_NOT_APPLICABLE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This coupon cannot be used for this order.',
  },
  PAYMENT_NOT_OPEN: {
    status: HttpStatus.CONFLICT,
    message: 'This order is not open for payment. Refresh the order.',
  },
  PAYMENT_IN_PROGRESS: {
    status: HttpStatus.CONFLICT,
    message:
      'Payment is in progress. Check the payment status before retrying.',
  },
  PAYMENT_UNAVAILABLE: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Payment service unavailable. Check the status and try again.',
  },
  PAYMENT_VERIFICATION_FAILED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The payment details could not be verified.',
  },
  PAYMENT_SIGNATURE_INVALID: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Invalid payment signature.',
  },
  GATEWAY_REFUND_MANAGED: {
    status: HttpStatus.CONFLICT,
    message: 'Use gateway refund synchronization for this refund.',
  },
  PAYMENT_METHOD_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose how you want to pay.',
  },
  PAYMENT_METHOD_UNAVAILABLE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This payment method is not available for this order.',
  },
  CHECKOUT_CONFIGURATION_MISSING: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message:
      'This order cannot be placed right now. Please try again later or contact support.',
  },
  IDEMPOTENCY_KEY_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The Idempotency-Key header is required: 16 to 100 letters, digits, dashes or underscores.',
  },
  IDEMPOTENCY_CONFLICT: {
    status: HttpStatus.CONFLICT,
    message:
      'This Idempotency-Key was already used for a different order. Use a new one for each order.',
  },

  // ------------------------------------------------- homepage & collections
  SAME_DAY_PINCODE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter your pincode to see what can be delivered today.',
  },
  HOME_SECTION_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'These products are no longer on the homepage.',
  },
  COLLECTION_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This collection is no longer available.',
  },

  // ------------------------------------------------- admin: homepages
  HOMEPAGE_NO_DRAFT: {
    status: HttpStatus.NOT_FOUND,
    message: 'There is no draft to change. Create a draft first.',
  },
  HOMEPAGE_DRAFT_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: 'This homepage already has a draft. Continue with that one.',
  },
  HOMEPAGE_DRAFT_CHANGED: {
    status: HttpStatus.CONFLICT,
    message:
      'Someone else changed this draft. Reload it to see their changes, then try again.',
  },
  HOMEPAGE_VERSION_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This homepage version was not found.',
  },
  HOMEPAGE_VERSION_NOT_RELEASED: {
    status: HttpStatus.CONFLICT,
    message: 'Only a version that has been live can be restored.',
  },
  HOMEPAGE_VERSION_IS_LIVE: {
    status: HttpStatus.CONFLICT,
    message: 'This version is already live.',
  },
  HOMEPAGE_SECTION_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This section is not in the draft. Please reload it.',
  },
  HOMEPAGE_ITEM_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This item is not in the section. Please reload the draft.',
  },
  HOMEPAGE_SECTION_KEY_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `Another section already uses the key ${p.key}.`,
  },
  HOMEPAGE_SECTION_LIMIT: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `A homepage can have up to ${p.max} sections.`,
  },
  HOMEPAGE_ITEM_LIMIT: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `This section takes up to ${p.max} items.`,
  },
  HOMEPAGE_ORDER_MISMATCH: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The new order must name every item once. Please reload the draft and try again.',
  },
  HOMEPAGE_NOT_PUBLISHABLE: {
    status: HttpStatus.CONFLICT,
    message: 'This homepage cannot go live yet. Please fix the points listed.',
  },
  HOMEPAGE_SCHEDULE_EXISTS: {
    status: HttpStatus.CONFLICT,
    message:
      'Another version is already scheduled. Cancel that schedule first.',
  },
  HOMEPAGE_NO_SCHEDULE: {
    status: HttpStatus.NOT_FOUND,
    message: 'Nothing is scheduled for this homepage.',
  },
  HOMEPAGE_SCHEDULE_IN_PAST: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose a time in the future.',
  },
  BANNER_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This banner was not found.',
  },
  BANNER_IN_USE: {
    status: HttpStatus.CONFLICT,
    message:
      'This banner is on a live or scheduled homepage, so it cannot be changed. Make a copy and publish that, or turn this one off.',
  },
  BANNER_HAS_HISTORY: {
    status: HttpStatus.CONFLICT,
    message:
      'This banner is part of a homepage version, so it cannot be deleted. Turn it off instead.',
  },
  COLLECTION_SLUG_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `Another collection already uses the web name ${p.slug}.`,
  },
  COLLECTION_IN_USE: {
    status: HttpStatus.CONFLICT,
    message:
      'This collection is used by a homepage, a banner or a campaign, so it cannot be deleted. Turn it off instead.',
  },
  CAMPAIGN_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This campaign was not found.',
  },
  CAMPAIGN_IN_USE: {
    status: HttpStatus.CONFLICT,
    message:
      'This campaign is used by a homepage or a banner, so it cannot be deleted. Turn it off instead.',
  },
  HOME_TAB_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `The ${p.tab} tab has homepage sections, so it cannot be removed. Turn it off instead.`,
  },
  IMAGE_UNREADABLE: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This image could not be read. Please save it again and retry.',
  },

  // ------------------------------------------------- admin: taxonomy
  CATEGORY_LEVEL_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'A product type cannot have its own sub-categories. Choose a main category or a sub-category as the parent.',
  },
  SLUG_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Enter a web name that has letters or numbers, for example "kurta-sets".',
  },
  CATEGORY_SLUG_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `The web name "${p.slug}" is already used by another category. Enter a different one.`,
  },
  CATEGORY_NAME_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `${p.category} already exists at this place in the tree.`,
  },
  CATEGORY_PATH_TOO_LONG: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The web names of this category and its parents are too long together. Use a shorter web name.',
  },
  CATEGORY_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.category} is still used by ${p.items}, so it cannot be deleted. Turn it off instead.`,
  },
  ATTRIBUTE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This product detail was not found. Please refresh and try again.',
  },
  ATTRIBUTE_CODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The code can use small letters, numbers and underscores and must start with a letter, for example sleeve_length.',
  },
  ATTRIBUTE_CODE_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This category already has a product detail with the code "${p.code}".`,
  },
  ATTRIBUTE_CHOICES_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Add at least one option for a single choice or multiple choice detail.',
  },
  ATTRIBUTE_CHOICES_NOT_ALLOWED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `Options can be set only for single choice or multiple choice details, not for a "${p.type}" detail.`,
  },
  ATTRIBUTE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.count} products have a value for ${p.attribute}, so it cannot be deleted. Make it optional instead.`,
  },
  ATTRIBUTE_VALUE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Products still use these options of ${p.attribute}: ${p.values}. Keep them in the list.`,
  },
  SIZE_GROUP_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This size group was not found. Please refresh and try again.',
  },
  SIZE_GROUP_CODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The code can use capital letters, numbers and underscores and must start with a letter, for example FOOTWEAR_UK.',
  },
  SIZE_GROUP_CODE_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `A size group with the code ${p.code} already exists.`,
  },
  SIZE_GROUP_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This size group is added to ${p.count} categories. Remove it from them first, or turn it off.`,
  },
  SIZE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This size was not found. Please refresh and try again.',
  },
  SIZE_CODE_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `The size code ${p.code} already exists in this size group.`,
  },
  SIZE_NAME_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `The size ${p.size} already exists in this size group.`,
  },
  CATEGORY_SIZE_GROUP_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message:
      'This size group is not added to the category. Please refresh and try again.',
  },
  CATEGORY_SIZE_GROUP_EXISTS: {
    status: HttpStatus.CONFLICT,
    message:
      'This size group is already added to the category for the same gender.',
  },

  // --------------------------------------------------- admin: brands
  BRAND_SLUG_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `The web name "${p.slug}" is already used by another brand. Enter a different one.`,
  },
  BRAND_NAME_EXISTS: {
    status: HttpStatus.CONFLICT,
    message: (p) => `A brand named ${p.brand} already exists.`,
  },
  BRAND_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.brand} is still used by ${p.items}, so it cannot be deleted. Turn it off instead.`,
  },
  BRAND_HAS_OTHER_SELLERS: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Other sellers are approved to sell ${p.brand}, so it cannot become the private label of one seller.`,
  },
  BRAND_ACCESS_NOT_APPROVED: {
    status: HttpStatus.CONFLICT,
    message: 'Only an approved brand access can be revoked.',
  },

  // ----------------------------------------------- admin: seller account
  SELLER_ALREADY_IN_STATUS: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This seller account is already ${p.status}.`,
  },
  LISTING_ALREADY_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message: 'This listing is already blocked.',
  },
  LISTING_NOT_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message: 'This listing is not blocked.',
  },

  // --------------------------------------------- admin: orders & returns
  ORDER_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This order was not found. Please refresh and try again.',
  },
  ORDER_NOT_CANCELLABLE: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This order cannot be cancelled because it is ${p.status}.`,
  },
  ORDER_ALREADY_SHIPPED: {
    status: HttpStatus.CONFLICT,
    message:
      'Part of this order has already been handed to the courier. Cancel the other seller parts one by one instead.',
  },
  DEMO_COD_MISMATCH: {
    status: HttpStatus.CONFLICT,
    message:
      'Check the simulated COD amount for this package and the order total. No scan was saved.',
  },
  FULFILLMENT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message:
      'This part of the order was not found. Please refresh and try again.',
  },
  FULFILLMENT_NOT_CANCELLABLE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This part of the order cannot be cancelled because it is "${p.status}".`,
  },
  DISPATCH_STOCK_MISMATCH: {
    status: HttpStatus.CONFLICT,
    message: 'The reserved stock does not match this package. Check the warehouse inventory before dispatch.',
  },
  DISPATCH_ALREADY_BOOKED: {
    status: HttpStatus.CONFLICT,
    message: 'A shipment already exists for this package. Refresh the order and check its tracking details.',
  },
  DISPATCH_AWB_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'This courier and AWB number are already assigned to another shipment.',
  },
  ORDER_ITEM_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This item is not part of the order.',
  },
  RETURN_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This return was not found. Please refresh and try again.',
  },
  RETURN_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the return is "${p.status}".`,
  },
  CUSTOMER_REASON_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Please add a reason. The customer will see it.',
  },

  // ------------------------------------------------------ admin: refunds
  REFUND_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This refund was not found. Please refresh and try again.',
  },
  NOTHING_TO_REFUND: {
    status: HttpStatus.CONFLICT,
    message:
      'Nothing is left to refund on this order: it was not paid yet, or it has been refunded in full.',
  },
  REFUND_AMOUNT_TOO_HIGH: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `At most ₹${p.amount} can still be refunded for this order.`,
  },
  REFUND_MODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'This order was paid in cash on delivery, so refund it by bank transfer.',
  },
  REFUND_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the refund is "${p.status}".`,
  },

  // ------------------------------------------------------ admin: payouts
  PAYOUT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This payout was not found. Please refresh and try again.',
  },
  DEMO_RETURN_DETAILS: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose an order item, return quantity and reason.',
  },
  DEMO_RULE_REQUIRED: {
    status: HttpStatus.CONFLICT,
    message: 'Activate another default before changing this settlement rule.',
  },
  DEMO_SETTLEMENT_CHANGED: {
    status: HttpStatus.CONFLICT,
    message: 'The demo balance or rule changed. Refresh before confirming.',
  },
  PAYOUT_NOTHING_DUE: {
    status: HttpStatus.CONFLICT,
    message: 'This seller has no amount ready to be paid out.',
  },
  PAYOUT_BANK_NOT_READY: {
    status: HttpStatus.CONFLICT,
    message:
      'This seller has no verified primary bank account that can receive payouts yet.',
  },
  PAYOUT_SELLER_NOT_ACTIVE: {
    status: HttpStatus.CONFLICT,
    message:
      'Payouts are stopped while the seller account is suspended or blocked.',
  },
  PAYOUT_STATUS_NOT_ALLOWED: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This action is not available while the payout is "${p.status}".`,
  },

  // ----------------------------------------------------- admin: settings
  COMMISSION_RULE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message:
      'This commission rule was not found. Please refresh and try again.',
  },
  COMMISSION_TARGET_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `Choose the ${p.target} this rule applies to.`,
  },
  COMMISSION_TARGET_NOT_ALLOWED: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) =>
      `A rule for ${p.scope} cannot also name a ${p.target}. Remove it.`,
  },
  COMMISSION_RULE_OVERLAP: {
    status: HttpStatus.CONFLICT,
    message:
      'Another rule with the same priority already covers this target, price range and period. Change the priority or the dates.',
  },
  PRICE_RANGE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The lowest price must not be more than the highest price.',
  },
  DATE_RANGE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'The end date must be after the start date.',
  },
  RULE_ALREADY_STARTED: {
    status: HttpStatus.CONFLICT,
    message:
      'This rule has already started, so it cannot be changed or deleted. End it and add a new rule instead.',
  },
  RULE_ALREADY_ENDED: {
    status: HttpStatus.CONFLICT,
    message: 'This rule has already ended.',
  },
  TAX_RULE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This GST rule was not found. Please refresh and try again.',
  },
  TAX_RULE_OVERLAP: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `Another GST rule for HSN ${p.hsn} already covers this price range and period.`,
  },
  HSN_PREFIX_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter the first 2 to 8 digits of the HSN code.',
  },
  STATUTORY_RATE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This rate was not found. Please refresh and try again.',
  },
  STATUTORY_RATE_NOT_LATEST: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `A ${p.rate} rate from ${p.date} already exists. A new rate must start after it.`,
  },

  // ------------------------------------------ admin: checkout & coupons
  CHECKOUT_RULE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This checkout rule was not found. Please refresh and try again.',
  },
  CHECKOUT_RULE_OVERLAP: {
    status: HttpStatus.CONFLICT,
    message:
      'Another checkout rule already covers part of this period. End it first, or start this one when it ends.',
  },
  COUPON_REVIEW_CONFLICT: {
    status: HttpStatus.CONFLICT,
    message:
      'Coupon version or status changed. Refresh before taking this action.',
  },
  COUPON_TARGET_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Select eligible items from your own listings. Restricted groups cannot be empty.',
  },
  COUPON_REWARD_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'Only Buy X Get Y requires positive buy and reward quantities and allows a repeat limit.',
  },
  COUPON_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This coupon was not found. Please refresh and try again.',
  },
  COUPON_CODE_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `The coupon code ${p.code} already exists.`,
  },
  COUPON_CODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Use 3 to 40 letters, digits, dashes or underscores for the code.',
  },
  COUPON_ALREADY_USED: {
    status: HttpStatus.CONFLICT,
    message:
      'Customers have already used this coupon, so its discount, funding and targets cannot be changed. Turn it off and add a new one instead.',
  },
  COUPON_PERCENT_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message: 'A percentage discount can be at most 100.',
  },
  COUPON_SELLER_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose the sellers that pay for this coupon.',
  },
  COUPON_ONE_SELLER: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'A coupon paid for by a seller belongs to one seller. Choose one, or share the funding with Ad2Ship.',
  },
  COUPON_SHARE_REQUIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Enter the percentage of the discount that sellers pay.',
  },
  COUPON_SHIPPING_FUNDING: {
    status: HttpStatus.BAD_REQUEST,
    message: 'A free-delivery coupon can only be paid for by Ad2Ship.',
  },
  COUPON_NO_AGREEMENT: {
    status: HttpStatus.CONFLICT,
    message:
      'No seller has agreed to pay for this coupon yet, so it cannot be turned on.',
  },
  COUPON_ALERT_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This alert was not found. Please refresh and try again.',
  },
  CAMPAIGN_SELLER_NOT_INCLUDED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This seller does not pay for this coupon.',
  },
  CAMPAIGN_ALREADY_INVITED: {
    status: HttpStatus.CONFLICT,
    message: 'This seller has already been invited or has agreed.',
  },

  // ----------------------------------------------------- seller: campaigns
  SELLER_CAMPAIGN_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This campaign was not found. Please refresh and try again.',
  },
  CAMPAIGN_NOT_OPEN: {
    status: HttpStatus.CONFLICT,
    message:
      'This campaign can no longer be answered. Please refresh to see its current state.',
  },
  CAMPAIGN_TERMS_CHANGED: {
    status: HttpStatus.CONFLICT,
    message:
      'The terms of this campaign have changed. Please read them again before you agree.',
  },
  CAMPAIGN_COMMITMENT_TOO_LOW: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `You have already paid ₹${p.amount} for this campaign, so your limit cannot be lower.`,
  },
  COUPON_USAGE_TOO_LOW: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `This coupon has already been used ${p.used} times, so the limit cannot be lower.`,
  },
  COUPON_EXPIRED: {
    status: HttpStatus.CONFLICT,
    message: 'This coupon has expired. Change its end date first.',
  },

  // ---------------------------------------------------- admin: customers
  CUSTOMER_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This customer was not found. Please refresh and try again.',
  },
  CUSTOMER_ALREADY_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message: 'This customer is already blocked.',
  },
  CUSTOMER_NOT_BLOCKED: {
    status: HttpStatus.CONFLICT,
    message: 'This customer is not blocked.',
  },

  // ------------------------------------------------- admin: team & roles
  ADMIN_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This admin was not found. Please refresh and try again.',
  },
  ADMIN_EMAIL_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'Another admin already uses this email address.',
  },
  ADMIN_MOBILE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: 'Another admin already uses this mobile number.',
  },
  ADMIN_SELF_CHANGE: {
    status: HttpStatus.FORBIDDEN,
    message:
      'You cannot change your own role or turn off your own account. Ask another admin to do it.',
  },
  ADMIN_ALREADY_IN_STATUS: {
    status: HttpStatus.CONFLICT,
    message: (p) => `This admin account is already ${p.status}.`,
  },
  LAST_SUPER_ADMIN: {
    status: HttpStatus.CONFLICT,
    message:
      'At least one active Super Administrator is needed, so this change is not allowed.',
  },
  ROLE_NOT_FOUND: {
    status: HttpStatus.NOT_FOUND,
    message: 'This role was not found. Please refresh and try again.',
  },
  ROLE_CODE_TAKEN: {
    status: HttpStatus.CONFLICT,
    message: (p) => `A role with the code ${p.code} already exists.`,
  },
  ROLE_CODE_INVALID: {
    status: HttpStatus.BAD_REQUEST,
    message:
      'The role code can use capital letters, numbers and underscores and must start with a letter, for example SUPPORT_AGENT.',
  },
  ROLE_SYSTEM_LOCKED: {
    status: HttpStatus.CONFLICT,
    message:
      'Built-in roles are set by the system and cannot be changed or deleted. Create a new role instead.',
  },
  ROLE_IN_USE: {
    status: HttpStatus.CONFLICT,
    message: (p) =>
      `${p.count} admins have this role. Give them another role first.`,
  },
  PERMISSION_UNKNOWN: {
    status: HttpStatus.BAD_REQUEST,
    message: (p) => `These permissions do not exist: ${p.codes}.`,
  },
  ROLE_EXCEEDS_YOUR_ACCESS: {
    status: HttpStatus.FORBIDDEN,
    message:
      'You can only give permissions that you have yourself. Ask a Super Administrator.',
  },
} satisfies Record<string, ErrorDef>;

export type ErrorCode = keyof typeof ERRORS;

export const SUCCESS = {
  DEFAULT: 'Request completed successfully.',
  API_RUNNING: 'Ad2Ship Marketplace API is running.',
  HEALTHY: 'Service is healthy.',
  FEATURES_LOADED: 'Features loaded.',

  // seller account
  SELLER_REGISTERED: 'Your seller account has been created.',
  LOGGED_IN: 'Logged in successfully.',
  ACCOUNT_LOADED: 'Account details loaded.',
  ACCOUNT_UPDATED: 'Your account details have been updated.',
  PASSWORD_CHANGED: 'Your password has been changed.',
  PASSWORD_MATCHES: 'The current password is correct.',
  PASSWORD_DOES_NOT_MATCH: 'The current password is incorrect.',

  // seller KYC
  BUSINESS_DETAILS_SAVED: 'Business details saved.',
  GST_DETAILS_LOADED: 'GST details loaded.',
  GST_DETAILS_ADDED: 'GST details added.',
  GST_ENROLMENT_ADDED: 'GST enrolment details added.',
  GST_DETAILS_REMOVED: 'GST details removed.',
  FILE_UPLOADED: 'File uploaded.',
  DOCUMENT_SAVED: (p: MessageParams) => `${p.document} saved.`,
  DOCUMENT_ALREADY_SAVED: (p: MessageParams) =>
    `${p.document} is already saved.`,
  BANK_ACCOUNT_SAVED: 'Bank account details saved.',
  BANK_ACCOUNT_ALREADY_SAVED: 'This bank account is already saved.',
  BANK_ACCOUNT_CHANGE_SAVED: (p: MessageParams) =>
    `New bank account saved. Payouts will move to it after it is verified and a ${p.hours}-hour safety period has passed.`,
  WAREHOUSE_SAVED: 'Warehouse address saved.',
  WAREHOUSE_UPDATED: 'Warehouse updated.',
  WAREHOUSE_UPDATED_REVERIFY:
    'Warehouse updated. Because the location changed, it will be verified again.',
  WAREHOUSE_UPDATED_SAME_DAY_PAUSED:
    'Warehouse updated. Because the location changed, it will be verified again and same-day delivery is paused until it is re-approved.',
  WAREHOUSES_LOADED: 'Warehouses loaded.',
  SAME_DAY_REQUESTED: 'Same-day delivery request submitted for review.',
  CATEGORY_OPTIONS_LOADED: 'Categories loaded.',
  CATEGORIES_SAVED: 'Categories saved.',
  AGREEMENT_LOADED: 'Seller agreement loaded.',
  AGREEMENT_ACCEPTED: 'Seller agreement accepted.',
  AGREEMENT_ALREADY_ACCEPTED:
    'You have already accepted this seller agreement.',
  REQUIREMENTS_LOADED: 'Required documents loaded.',
  KYC_STATUS_LOADED: 'KYC status loaded.',
  KYC_SUBMITTED:
    'KYC submitted. Our team will review it and update the status here.',
  PINCODE_LOADED: 'Pincode details loaded.',
  DOCUMENT_REMOVED: (p: MessageParams) => `${p.document} removed.`,

  // seller store & taxonomy
  STORE_SETTINGS_LOADED: 'Store settings loaded.',
  STORE_SETTINGS_SAVED: 'Store settings saved.',
  SIZE_GROUPS_LOADED: 'Size groups loaded.',
  CATEGORY_SIZES_LOADED: 'Sizes loaded.',
  CATEGORY_ATTRIBUTES_LOADED: 'Product details form loaded.',

  // seller catalog
  BRANDS_LOADED: 'Brands loaded.',
  BRAND_ACCESS_REQUESTED: (p: MessageParams) =>
    `Request to sell ${p.brand} sent for review.`,
  BRAND_REQUESTS_LOADED: 'Brand requests loaded.',
  BRAND_REQUESTED: (p: MessageParams) =>
    `Request to add ${p.brand} sent for review.`,
  CATEGORY_REQUESTS_LOADED: 'Category requests loaded.',
  CATEGORY_REQUESTED: (p: MessageParams) =>
    `Request to add ${p.category} sent for review.`,
  ALLOWED_CATEGORIES_LOADED: 'Product types you can sell loaded.',
  SIZE_CHARTS_LOADED: 'Size charts loaded.',
  SIZE_CHART_SAVED: 'Size chart saved.',
  SIZE_CHART_UPDATED: 'Size chart updated.',
  PRODUCTS_LOADED: 'Products loaded.',
  PRODUCT_LOADED: 'Product loaded.',
  PRODUCT_CREATED: 'Product saved as a draft.',
  PRODUCT_UPDATED: 'Product updated.',
  PRODUCT_DELETED: 'Product deleted.',
  PRODUCT_ACTIVATED: 'Product is active. Its listings can now go live.',
  PRODUCT_DRAFTED:
    'Product moved to draft. Buyers will not see it until you make it active again.',
  CATALOG_SEARCH_LOADED: 'Search results loaded.',
  IMAGE_UPLOADED: 'Image uploaded.',
  PRODUCT_IMAGE_ADDED: 'Image added to the product.',
  PRODUCT_IMAGES_REORDERED: 'Image order saved.',
  PRODUCT_IMAGE_REMOVED: 'Image removed.',
  SIZES_ADDED: (p: MessageParams) =>
    Number(p.count) === 1 ? '1 size added.' : `${p.count} sizes added.`,
  SIZE_UPDATED: 'Size updated.',
  SIZE_REMOVED: 'Size removed.',
  LISTINGS_LOADED: 'Listings loaded.',
  LISTINGS_CREATED: (p: MessageParams) =>
    Number(p.count) === 1
      ? 'Listing saved as a draft.'
      : `${p.count} listings saved as drafts.`,
  LISTING_UPDATED: 'Listing updated.',
  LISTING_LIVE: 'Listing is now live.',
  LISTING_PAUSED: 'Listing paused.',
  BULK_PUBLISHED: (p: MessageParams) => {
    const count = (n: number, one: string, many: string) =>
      `${n} ${n === 1 ? one : many}`;
    const products = Number(p.products);
    const listings = Number(p.listings);
    const blocked = Number(p.blocked);
    const parts = [
      products ? count(products, 'product', 'products') : '',
      listings ? count(listings, 'listing', 'listings') : '',
    ].filter(Boolean);
    const done = parts.length
      ? `${parts.join(' and ')} ${products + listings === 1 ? 'is' : 'are'} now live.`
      : blocked
        ? 'Nothing was published.'
        : 'Everything you chose is already live.';
    return blocked
      ? `${done} ${count(blocked, 'item', 'items')} could not be published; see the reasons.`
      : done;
  },
  LISTING_DELETED: 'Listing deleted.',
  INVENTORY_LOADED: 'Stock loaded.',
  STOCK_SAVED: 'Stock saved.',
  STOCK_UNCHANGED: 'Stock is already up to date.',
  STOCK_ADJUSTED: 'Stock adjusted.',
  STOCK_HISTORY_LOADED: 'Stock history loaded.',

  // customer app
  OTP_SENT: (p: MessageParams) => `OTP sent to ${p.phone}.`,
  CUSTOMER_REGISTERED: 'Welcome! Your account has been created.',
  LOGGED_OUT: 'You have been logged out.',
  PROFILE_LOADED: 'Profile loaded.',
  PROFILE_UPDATED: 'Profile updated.',
  PHOTO_UPDATED: 'Profile photo updated.',
  EMAIL_OTP_SENT: (p: MessageParams) => `OTP sent to ${p.email}.`,
  EMAIL_VERIFIED: 'Your email address has been verified.',
  MOBILE_VERIFIED: 'Mobile number verified. Now enter your new mobile number.',
  MOBILE_NUMBER_CHANGED: 'Your mobile number has been changed.',
  CUSTOMER_ACCOUNT_DELETED: 'Your account has been deleted.',
  ADDRESSES_LOADED: 'Addresses loaded.',
  ADDRESS_LOADED: 'Address loaded.',
  ADDRESS_ADDED: 'Address added.',
  ADDRESS_UPDATED: 'Address updated.',
  ADDRESS_DELETED: 'Address deleted.',
  DEFAULT_ADDRESS_SET: 'Default address updated.',
  SAVED_CARDS_LOADED: 'Saved cards loaded.',
  SAVED_CARD_LOADED: 'Card loaded.',
  CARD_SAVED: 'Card saved.',
  CARD_UPDATED: 'Card updated.',
  CARD_REMOVED: 'Card removed.',
  DEFAULT_CARD_SET: 'Default card updated.',
  UPI_IDS_LOADED: 'UPI IDs loaded.',
  UPI_ID_LOADED: 'UPI ID loaded.',
  UPI_ID_SAVED: 'UPI ID saved.',
  UPI_ID_UPDATED: 'UPI ID updated.',
  UPI_ID_REMOVED: 'UPI ID removed.',
  DEFAULT_UPI_ID_SET: 'Default UPI ID updated.',
  CART_LOADED: 'Cart loaded.',
  CART_COUNT_LOADED: 'Cart count loaded.',
  CART_ITEM_ADDED: 'Added to cart.',
  CART_ITEM_UPDATED: 'Quantity updated.',
  CART_ITEM_REMOVED: 'Removed from cart.',
  CART_CLEARED: 'Cart cleared.',
  MOVED_TO_WISHLIST: 'Moved to wishlist.',
  WISHLIST_LOADED: 'Wishlist loaded.',
  WISHLIST_PRODUCT_IDS_LOADED: 'Wishlist loaded.',
  WISHLIST_ADDED: 'Added to wishlist.',
  WISHLIST_ALREADY_ADDED: 'This product is already in your wishlist.',
  WISHLIST_REMOVED: 'Removed from wishlist.',
  MOVED_TO_CART: 'Moved to cart.',
  CHECKOUT_PREVIEW_LOADED: 'Checkout loaded.',
  CHECKOUT_COUPONS_LOADED: 'Coupons loaded.',
  CART_COUPON_LOADED: 'Coupon loaded.',
  CART_COUPON_APPLIED: 'Coupon applied.',
  CART_COUPON_REMOVED: 'Coupon removed.',
  OFFERS_LOADED: 'Offers loaded.',
  ORDER_PLACED: 'Order placed.',
  ORDER_CANCELLED_REFUND_SOON: (p: MessageParams) =>
    `Cancelled. Your refund of ₹${p.amount} is being processed.`,
  PRODUCT_FILTERS_LOADED: 'Filters loaded.',
  SEARCH_SUGGESTIONS_LOADED: 'Suggestions loaded.',
  PRODUCT_VIEW_RECORDED: 'View saved.',
  RECENTLY_VIEWED_LOADED: 'Recently viewed products loaded.',
  RECENTLY_VIEWED_CLEARED: 'Recently viewed products cleared.',
  RECENTLY_VIEWED_REMOVED: 'Removed from recently viewed.',
  RECOMMENDATIONS_LOADED: 'Recommendations loaded.',

  HOMEPAGE_LOADED: 'Homepage loaded.',
  COLLECTION_LOADED: 'Collection loaded.',

  // admin: homepages
  HOMEPAGES_LOADED: 'Homepages loaded.',
  HOMEPAGE_DRAFT_LOADED: 'Draft loaded.',
  HOMEPAGE_DRAFT_CREATED: 'Draft created.',
  HOMEPAGE_DRAFT_SAVED: 'Draft saved.',
  HOMEPAGE_PREVIEW_LOADED: 'Preview loaded.',
  HOMEPAGE_PUBLISHED: 'Published. The new homepage is live.',
  HOMEPAGE_SCHEDULED: 'Scheduled. It goes live by itself at that time.',
  HOMEPAGE_SCHEDULE_CANCELLED:
    'Schedule cancelled. The version is a draft again.',
  HOMEPAGE_VERSIONS_LOADED: 'Versions loaded.',
  HOMEPAGE_ROLLED_BACK:
    'The earlier homepage is live again, with current prices and stock.',
  HOME_OPTIONS_LOADED: 'Options loaded.',
  HOME_TABS_LOADED: 'Tabs loaded.',
  HOME_TABS_SAVED: 'Tabs saved. The app shows them now.',
  DELIVERY_SETTINGS_LOADED: 'Delivery settings loaded.',
  DELIVERY_SETTINGS_SAVED: 'Delivery settings saved. They are live now.',
  BANNERS_LOADED: 'Banners loaded.',
  BANNER_LOADED: 'Banner loaded.',
  BANNER_CREATED: 'Banner added.',
  BANNER_UPDATED: 'Banner saved.',
  BANNER_DELETED: 'Banner deleted.',
  COLLECTIONS_LOADED: 'Collections loaded.',
  COLLECTION_CREATED: 'Collection added.',
  COLLECTION_UPDATED: 'Collection saved.',
  COLLECTION_DELETED: 'Collection deleted.',
  CAMPAIGNS_LOADED: 'Campaigns loaded.',
  CAMPAIGN_LOADED: 'Campaign loaded.',
  CAMPAIGN_CREATED: 'Campaign added.',
  CAMPAIGN_UPDATED: 'Campaign saved.',
  CAMPAIGN_DELETED: 'Campaign deleted.',

  // admin
  /** Same answer whether or not the admin exists, so the login form never reveals admin accounts. */
  ADMIN_OTP_SENT: (p: MessageParams) =>
    `If ${p.destination} belongs to an admin account, an OTP has been sent to it.`,
  ADMIN_ACCOUNT_LOADED: 'Admin account loaded.',
  SELLERS_LOADED: 'Sellers loaded.',
  SELLER_LOADED: 'Seller details loaded.',
  SELLER_HISTORY_LOADED: 'Seller history loaded.',
  BANK_NUMBER_SHOWN:
    'Bank account number shown. This view has been recorded in the audit log.',
  REVIEW_STARTED: 'Review started.',
  DOCUMENT_VERIFIED: (p: MessageParams) => `${p.document} verified.`,
  DOCUMENT_REJECTED: (p: MessageParams) =>
    `${p.document} rejected. The seller will see your reason.`,
  BANK_ACCOUNT_VERIFIED: 'Bank account verified.',
  BANK_ACCOUNT_VERIFIED_COOL_OFF: (p: MessageParams) =>
    `Bank account verified. Payouts will move to it after the ${p.hours}-hour safety period.`,
  BANK_ACCOUNT_REJECTED:
    'Bank account rejected. The seller will see your reason.',
  GST_VERIFIED: 'GST details verified.',
  GST_REJECTED: 'GST details rejected. The seller will see your reason.',
  CATEGORY_APPROVED: (p: MessageParams) => `${p.category} approved.`,
  CATEGORY_REJECTED: (p: MessageParams) => `${p.category} rejected.`,
  CORRECTION_REQUESTED:
    'Correction requested. The seller can now update the KYC.',
  SELLER_APPROVED: 'Seller approved. Their warehouses are now active.',
  SELLER_REJECTED: 'Seller application rejected.',
  WAREHOUSE_APPROVED: (p: MessageParams) =>
    `Warehouse ${p.code} approved. It is now active.`,
  SAME_DAY_APPROVED: (p: MessageParams) =>
    `Same-day delivery approved for warehouse ${p.code}.`,
  SAME_DAY_REJECTED: (p: MessageParams) =>
    `Same-day request rejected for warehouse ${p.code}.`,
  SAME_DAY_PAUSED: (p: MessageParams) =>
    `Same-day delivery paused for warehouse ${p.code}.`,
  SERVICE_AREAS_LOADED: 'Service areas loaded.',
  SERVICE_AREAS_SAVED: (p: MessageParams) =>
    `${p.count} ${p.type} delivery pincodes saved for warehouse ${p.code}.`,
  BRAND_ACCESS_LIST_LOADED: 'Brand access requests loaded.',
  BRAND_ACCESS_APPROVED: (p: MessageParams) =>
    `Seller approved to sell ${p.brand}.`,
  BRAND_ACCESS_REJECTED: (p: MessageParams) =>
    `Request to sell ${p.brand} rejected. The seller will see your reason.`,
  BRAND_REQUEST_APPROVED: (p: MessageParams) =>
    `${p.brand} added and the seller can now sell it.`,
  BRAND_REQUEST_REJECTED:
    'Brand request rejected. The seller will see your reason.',
  CATEGORY_REQUEST_APPROVED: 'Category request approved.',
  CATEGORY_REQUEST_APPROVED_CREATED: (p: MessageParams) =>
    `${p.category} added to the catalog and the request approved.`,
  CATEGORY_REQUEST_REJECTED:
    'Category request rejected. The seller will see your reason.',
  BRAND_ACCESS_REVOKED: (p: MessageParams) =>
    Number(p.count) === 0
      ? `Access to ${p.brand} revoked.`
      : `Access to ${p.brand} revoked and ${p.count} live listings paused.`,
  SESSION_RENEWED: 'Session renewed.',

  // admin: taxonomy & brands
  CATEGORIES_LOADED: 'Categories loaded.',
  CATEGORY_LOADED: 'Category loaded.',
  CATEGORY_CREATED: (p: MessageParams) => `${p.category} added.`,
  CATEGORY_UPDATED: 'Category updated.',
  CATEGORY_DELETED: 'Category deleted.',
  DEPARTMENTS_LOADED: 'Departments loaded.',
  DEPARTMENT_LOADED: 'Department loaded.',
  DEPARTMENT_CREATED: (p: MessageParams) => `${p.department} added.`,
  DEPARTMENT_UPDATED: 'Department updated.',
  DEPARTMENT_DELETED: 'Department deleted.',
  ATTRIBUTE_CREATED: 'Product detail added.',
  ATTRIBUTE_UPDATED: 'Product detail updated.',
  ATTRIBUTE_DELETED: 'Product detail deleted.',
  SIZE_GROUP_CREATED: 'Size group added.',
  SIZE_GROUP_UPDATED: 'Size group updated.',
  SIZE_GROUP_DELETED: 'Size group deleted.',
  SIZE_OPTION_ADDED: 'Size added.',
  CATEGORY_SIZE_GROUP_ADDED: 'Size group added to the category.',
  CATEGORY_SIZE_GROUP_UPDATED: 'Size group settings updated.',
  CATEGORY_SIZE_GROUP_REMOVED: 'Size group removed from the category.',
  BRAND_LOADED: 'Brand loaded.',
  BRAND_CREATED: (p: MessageParams) => `${p.brand} added.`,
  BRAND_UPDATED: 'Brand updated.',
  BRAND_DELETED: 'Brand deleted.',

  // admin: seller account
  SELLER_ACCOUNT_SUSPENDED:
    'Seller account suspended. The seller team cannot use the seller panel until it is reactivated.',
  SELLER_ACCOUNT_BLOCKED:
    'Seller account blocked. The seller team cannot use the seller panel until it is reactivated.',
  SELLER_ACCOUNT_REACTIVATED: 'Seller account reactivated.',
  ADMIN_LISTING_BLOCKED: 'Listing blocked. The seller will see your reason.',
  ADMIN_LISTING_UNBLOCKED:
    'Listing unblocked. It is paused until the seller makes it live again.',

  // admin: orders, returns & refunds
  ORDERS_LOADED: 'Orders loaded.',
  DELIVERY_DEMO_UPDATED: 'Demo tracking updated for this local order.',
  ORDER_LOADED: 'Order loaded.',
  PAYMENT_LOADED: 'Payment details loaded.',
  PAYMENT_WEBHOOK: 'Notification received.',
  ORDER_CANCELLED: 'Order cancelled.',
  FULFILLMENT_CANCELLED: 'This part of the order has been cancelled.',
  FULFILLMENT_ACCEPTED: 'Package accepted. It is ready to pack.',
  FULFILLMENT_PACKED: 'Package packed. Record dispatch after courier pickup.',
  FULFILLMENT_HANDED_OVER: 'Courier handover recorded.',
  CANCELLED_WITH_REFUND: (p: MessageParams) =>
    `Cancelled. A refund of ₹${p.amount} is waiting for approval.`,
  ORDER_NOTE_ADDED: 'Note added to the order.',
  RETURNS_LOADED: 'Returns loaded.',
  RETURN_LOADED: 'Return loaded.',
  RETURN_APPROVED: 'Return approved.',
  RETURN_REJECTED: 'Return rejected. The customer will see your reason.',
  RETURN_QC_PASSED: 'Quality check passed.',
  RETURN_QC_PASSED_REFUND: (p: MessageParams) =>
    `Quality check passed. A refund of ₹${p.amount} is waiting for approval.`,
  RETURN_QC_FAILED: 'Quality check failed. The customer will see your notes.',
  RETURN_CANCELLED: 'Return cancelled.',
  REFUND_CREATED: (p: MessageParams) =>
    `Refund of ₹${p.amount} created. It is waiting for approval.`,
  REFUNDS_LOADED: 'Refunds loaded.',
  REFUND_LOADED: 'Refund loaded.',
  REFUND_APPROVED: 'Refund approved and marked as processing.',
  REFUND_PROCESSED: 'Refund marked as completed.',
  REFUND_FAILED: 'Refund marked as failed.',

  // admin: payouts & ledger
  PAYOUTS_LOADED: 'Payouts loaded.',
  DEMO_SETTLEMENT_UPDATED: 'Demo settlement updated. No money moved.',
  DEMO_RULE_SAVED: 'Demo rules saved for future deliveries.',
  PAYOUT_LOADED: 'Payout loaded.',
  PAYOUT_CREATED: (p: MessageParams) =>
    `Payout of ₹${p.amount} created for ${p.seller}.`,
  PAYOUT_INITIATED: 'Payout marked as sent to the bank.',
  PAYOUT_PAID: 'Payout marked as paid.',
  PAYOUT_FAILED:
    "Payout marked as failed. The amount is back in the seller's balance.",
  PAYOUT_HELD: 'Payout put on hold.',
  PAYOUT_RELEASED: 'Payout released from hold.',
  LEDGER_LOADED: 'Seller account statement loaded.',
  LEDGER_ADJUSTED: 'Adjustment added to the seller account.',

  // admin: settings
  COMMISSION_RULES_LOADED: 'Commission rules loaded.',
  COMMISSION_RULE_CREATED: 'Commission rule added.',
  COMMISSION_RULE_UPDATED: 'Commission rule updated.',
  COMMISSION_RULE_ENDED: 'Commission rule ended.',
  COMMISSION_RULE_DELETED: 'Commission rule deleted.',
  COMMISSION_PREVIEW_LOADED: 'Commission worked out.',
  TAX_RULES_LOADED: 'GST rules loaded.',
  TAX_RULE_CREATED: 'GST rule added.',
  TAX_RULE_ENDED: 'GST rule ended.',
  TAX_RULE_DELETED: 'GST rule deleted.',
  TAX_PREVIEW_LOADED: 'GST rate worked out.',
  STATUTORY_RATES_LOADED: 'TCS / TDS rates loaded.',
  STATUTORY_RATE_CREATED: 'Rate added.',
  STATUTORY_RATE_DELETED: 'Rate deleted.',
  SAME_DAY_SWITCH_LOADED: 'Same-day delivery setting loaded.',
  SAME_DAY_SWITCHED_ON:
    'Same-day delivery is on. Sellers and shoppers can see it again.',
  SAME_DAY_SWITCHED_OFF:
    'Same-day delivery is off. It is hidden from sellers and shoppers, and no new same-day orders are taken.',

  // admin: checkout & coupons
  CHECKOUT_RULES_LOADED: 'Checkout rules loaded.',
  CHECKOUT_RULE_CREATED: 'Checkout rule added.',
  CHECKOUT_RULE_UPDATED: 'Checkout rule updated.',
  CHECKOUT_RULE_ENDED: 'Checkout rule ended.',
  CHECKOUT_RULE_PREVIEW_LOADED: 'Charges worked out.',
  COUPONS_LOADED: 'Coupons loaded.',
  COUPON_LOADED: 'Coupon loaded.',
  SELLER_COUPON_SAVED: 'Coupon saved.',
  COUPON_CREATED: 'Coupon added. Turn it on when it is ready.',
  COUPON_UPDATED: 'Coupon updated.',
  COUPON_ACTIVATED: 'Coupon turned on.',
  COUPON_DEACTIVATED: 'Coupon turned off.',
  COUPON_REDEMPTIONS_LOADED: 'Coupon uses loaded.',
  COUPON_AGREEMENTS_LOADED: 'Seller agreements loaded.',
  COUPON_SELLER_INVITED: 'Seller invited.',
  COUPON_BUDGET_LOADED: 'Budget loaded.',
  COUPON_IMPACT_LOADED: 'Estimate loaded.',
  COUPON_ALERTS_LOADED: 'Budget alerts loaded.',
  COUPON_ALERT_SEEN: 'Alert marked as seen.',
  COUPON_REPORT_LOADED: 'Coupon report loaded.',

  // seller: campaigns
  SELLER_CAMPAIGNS_LOADED: 'Campaigns loaded.',
  SELLER_CAMPAIGN_LOADED: 'Campaign loaded.',
  CAMPAIGN_ESTIMATE_LOADED: 'Estimate loaded.',
  CAMPAIGN_ACCEPTED: 'You have joined the campaign.',
  CAMPAIGN_DECLINED: 'You have declined the campaign.',
  CAMPAIGN_LEFT:
    'You have left the campaign. Orders that already used it stay as they are.',
  CAMPAIGN_REPORT_LOADED: 'Campaign report loaded.',

  // admin: customers
  CUSTOMERS_LOADED: 'Customers loaded.',
  CUSTOMER_LOADED: 'Customer loaded.',
  ADMIN_CUSTOMER_BLOCKED: 'Customer blocked and logged out of the app.',
  ADMIN_CUSTOMER_UNBLOCKED: 'Customer unblocked. They can log in again.',

  // admin: team, roles & audit
  ADMINS_LOADED: 'Admins loaded.',
  ADMIN_LOADED: 'Admin loaded.',
  ADMIN_CREATED:
    'Admin added. They can log in with an OTP sent to their email address or mobile number.',
  ADMIN_UPDATED: 'Admin updated.',
  ADMIN_DEACTIVATED: 'Admin account turned off and logged out.',
  ADMIN_ACTIVATED: 'Admin account turned on.',
  ROLES_LOADED: 'Roles loaded.',
  ROLE_CREATED: 'Role added.',
  ROLE_UPDATED: 'Role updated.',
  ROLE_DELETED: 'Role deleted.',
  PERMISSIONS_LOADED: 'Permissions loaded.',
  AUDIT_LOGS_LOADED: 'Activity log loaded.',
} as const;

export type SuccessKey = keyof typeof SUCCESS;
/** Keys whose message needs no parameters — usable in @SuccessMessage(). */
export type StaticSuccessKey = {
  [K in SuccessKey]: (typeof SUCCESS)[K] extends string ? K : never;
}[SuccessKey];

export function errorText(code: ErrorCode, params: MessageParams = {}): string {
  const text: Text = ERRORS[code].message;
  return typeof text === 'function' ? text(params) : text;
}

export function successText(
  key: SuccessKey,
  params: MessageParams = {},
): string {
  const text = SUCCESS[key] as Text;
  return typeof text === 'function' ? text(params) : text;
}
