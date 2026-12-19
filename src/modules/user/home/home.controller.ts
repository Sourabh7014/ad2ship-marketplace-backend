import { Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiFileResponse, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { HomeMediaService } from '@/modules/homepage/home-media.service';
import { ProductTileResource } from '../shopping/shopping.resource';
import {
  AppHomeQueryDto,
  CollectionProductsQueryDto,
  SectionProductsQueryDto,
  WebHomeQueryDto,
} from './home.dto';
import {
  AppHomeResource,
  CollectionHeaderResource,
  HomeCampaignResource,
  WebHomeResource,
} from './home.resource';
import { UserHomeService } from './home.service';

const text = { type: 'string', nullable: true };

// Set only once there is an answer: @Header() would also mark errors as cacheable, and a picture
// asked for before it was published would stay a 404 in browsers long after.
const HOME_CACHE = 'public, max-age=15';
const IMAGE_CACHE = 'public, max-age=31536000, immutable';

/**
 * The homepage of the app and of the website: two separate pages with their own sections and
 * pictures. No token is needed or read; load the shopper's own content (wishlist, cart) with its
 * own requests, at the same time.
 */
@ApiTags('User / Home')
@Controller('home')
export class UserHomeController {
  constructor(
    private readonly home: UserHomeService,
    private readonly media: HomeMediaService,
  ) {}

  /**
   * ?tab (ALL, WOMEN …) &deliveryType (STANDARD, SAME_DAY) &pincode — tabs, delivery and the
   * sections of that tab with live products and prices. Empty sections are left out.
   */
  @ApiOperation({ summary: 'Get the app homepage' })
  @ApiResult(AppHomeResource)
  @Get('app')
  @SuccessMessage('HOMEPAGE_LOADED')
  async app(
    @Query() query: AppHomeQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const home = AppHomeResource.transform(await this.home.app(query));
    res.setHeader('Cache-Control', HOME_CACHE);
    return ResponseBuilder.success(home);
  }

  /** ?deliveryType &pincode — the website's sections, for desktop and mobile browsers. */
  @ApiOperation({ summary: 'Get the website homepage' })
  @ApiResult(WebHomeResource)
  @Get('web')
  @SuccessMessage('HOMEPAGE_LOADED')
  async web(
    @Query() query: WebHomeQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const home = WebHomeResource.transform(await this.home.web(query));
    res.setHeader('Cache-Control', HOME_CACHE);
    return ResponseBuilder.success(home);
  }

  /**
   * ?platform (APP, WEB) and the homepage's own ?tab &deliveryType &pincode, plus &page &limit.
   * The same products in the same order as the section's preview.
   */
  @ApiOperation({ summary: 'See all products of a homepage section' })
  @ApiExtraModels(HomeCampaignResource)
  @ApiResult(ProductTileResource, {
    page: 'products',
    extra: {
      title: text,
      subtitle: text,
      campaign: {
        allOf: [{ $ref: getSchemaPath(HomeCampaignResource) }],
        nullable: true,
      },
    },
  })
  @Get('sections/:key/products')
  @SuccessMessage('PRODUCTS_LOADED')
  async sectionProducts(
    @Param('key') key: string,
    @Query() query: SectionProductsQueryDto,
  ) {
    const { data, meta, title, subtitle, campaign } =
      await this.home.sectionProducts(key, query);
    return ResponseBuilder.asSuccess()
      .withData({
        title,
        subtitle,
        campaign: campaign && HomeCampaignResource.transform(campaign),
      })
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }

  /** The picture itself (`imageUrl` on the homepage). Pictures only a draft uses are not served. */
  @ApiOperation({ summary: 'Download a homepage picture' })
  @ApiFileResponse()
  @Get('media/:id/file')
  @Header('X-Content-Type-Options', 'nosniff')
  async file(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.media.publicFile(parseId(id));
    res.setHeader('Cache-Control', IMAGE_CACHE);
    return file;
  }
}

/** Product collections, such as "Wedding edit". No token needed. */
@ApiTags('User / Home')
@Controller('collections')
export class UserCollectionsController {
  constructor(private readonly home: UserHomeService) {}

  /**
   * `ref`: the collection's id or web name (slug). ?inStock &deliveryType &pincode &page &limit —
   * `data.collection` and `data.products` with paging.
   */
  @ApiOperation({ summary: 'Get the products of a collection' })
  @ApiExtraModels(CollectionHeaderResource)
  @ApiResult(ProductTileResource, {
    page: 'products',
    extra: { collection: { $ref: getSchemaPath(CollectionHeaderResource) } },
  })
  @Get(':slug/products')
  @SuccessMessage('COLLECTION_LOADED')
  async products(
    @Param('slug') slug: string,
    @Query() query: CollectionProductsQueryDto,
  ) {
    const { data, meta, collection } = await this.home.collectionProducts(
      slug,
      query,
    );
    return ResponseBuilder.asSuccess()
      .withData({ collection: CollectionHeaderResource.transform(collection) })
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }
}
