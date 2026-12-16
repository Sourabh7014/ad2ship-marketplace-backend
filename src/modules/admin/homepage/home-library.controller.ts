import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { RequirePermissions } from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import {
  BannerListQueryDto,
  CampaignListQueryDto,
  CollectionListQueryDto,
  CreateBannerDto,
  CreateCampaignDto,
  CreateCollectionDto,
  UpdateBannerDto,
  UpdateCampaignDto,
  UpdateCollectionDto,
} from './dto';
import { HomeLibraryService } from './home-library.service';
import {
  HomeBannerDetailResource,
  HomeBannerRowResource,
  HomeCampaignDetailResource,
  HomeCampaignRowResource,
  HomeCollectionDetailResource,
  HomeCollectionRowResource,
} from './homepage.resource';

/** Banners for one homepage each. Reading needs homepage.read, changes homepage.content.manage. */
@ApiTags('Admin / Homepage content')
@Controller('banners')
@AdminAccess(ADMIN_PERMISSION.HOMEPAGE_READ)
export class AdminBannersController {
  constructor(private readonly library: HomeLibraryService) {}

  /** ?platform &status (ACTIVE, INACTIVE, SCHEDULED, EXPIRED) &q &page &limit — `data.banners`. */
  @ApiOperation({ summary: 'List banners' })
  @ApiResult(HomeBannerRowResource, { page: 'banners' })
  @Get()
  @SuccessMessage('BANNERS_LOADED')
  async list(@Query() query: BannerListQueryDto) {
    const { data, meta } = await this.library.listBanners(query);
    return ResponseBuilder.asSuccess()
      .withPagination(HomeBannerRowResource.collection(data), meta, 'banners')
      .build();
  }

  @ApiOperation({ summary: 'Get a banner and where it is used' })
  @ApiResult(HomeBannerDetailResource)
  @Get(':id')
  @SuccessMessage('BANNER_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.library.banner(parseId(id));
    return ResponseBuilder.success(HomeBannerDetailResource.transform(row));
  }

  @ApiOperation({ summary: 'Add a banner' })
  @ApiResult(HomeBannerDetailResource)
  @Post()
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('BANNER_CREATED')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateBannerDto,
  ) {
    const row = await this.library.createBanner(adminContext(admin), dto);
    return ResponseBuilder.success(HomeBannerDetailResource.transform(row));
  }

  /**
   * On a live or scheduled homepage only isActive can change (409 BANNER_IN_USE otherwise): add a
   * copy with the new content and publish that.
   */
  @ApiOperation({ summary: 'Change a banner or turn it off' })
  @ApiResult(HomeBannerDetailResource)
  @Patch(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('BANNER_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateBannerDto,
  ) {
    const row = await this.library.updateBanner(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(HomeBannerDetailResource.transform(row));
  }

  /** Only one that no homepage version contains; turn off the others. */
  @ApiOperation({ summary: 'Delete an unused banner' })
  @ApiResult(IdResource)
  @Delete(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('BANNER_DELETED')
  async remove(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.library.removeBanner(adminContext(admin), parseId(id)),
    );
  }
}

/** Product sets for both homepages. Every change is live at once wherever the set is used. */
@ApiTags('Admin / Homepage content')
@Controller('collections')
@AdminAccess(ADMIN_PERMISSION.HOMEPAGE_READ)
export class AdminCollectionsController {
  constructor(private readonly library: HomeLibraryService) {}

  /** ?type &status (ACTIVE, INACTIVE) &q &page &limit — `data.collections`. */
  @ApiOperation({ summary: 'List collections' })
  @ApiResult(HomeCollectionRowResource, { page: 'collections' })
  @Get()
  @SuccessMessage('COLLECTIONS_LOADED')
  async list(@Query() query: CollectionListQueryDto) {
    const { data, meta } = await this.library.listCollections(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        HomeCollectionRowResource.collection(data),
        meta,
        'collections',
      )
      .build();
  }

  @ApiOperation({ summary: 'Get a collection and where it is used' })
  @ApiResult(HomeCollectionDetailResource)
  @Get(':id')
  @SuccessMessage('COLLECTION_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.library.collection(parseId(id));
    return ResponseBuilder.success(HomeCollectionDetailResource.transform(row));
  }

  /** MANUAL needs productIds, RULE needs rule, HYBRID needs both. */
  @ApiOperation({ summary: 'Add a collection' })
  @ApiResult(HomeCollectionDetailResource)
  @Post()
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('COLLECTION_CREATED')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCollectionDto,
  ) {
    const row = await this.library.createCollection(adminContext(admin), dto);
    return ResponseBuilder.success(HomeCollectionDetailResource.transform(row));
  }

  @ApiOperation({ summary: 'Change a collection' })
  @ApiResult(HomeCollectionDetailResource)
  @Patch(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('COLLECTION_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCollectionDto,
  ) {
    const row = await this.library.updateCollection(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(HomeCollectionDetailResource.transform(row));
  }

  /** Only one that nothing uses; turn off the others. */
  @ApiOperation({ summary: 'Delete an unused collection' })
  @ApiResult(IdResource)
  @Delete(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('COLLECTION_DELETED')
  async remove(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.library.removeCollection(adminContext(admin), parseId(id)),
    );
  }
}

/** Time windows over collections ("Deal of the Day"). They never change a price. */
@ApiTags('Admin / Homepage content')
@Controller('campaigns')
@AdminAccess(ADMIN_PERMISSION.HOMEPAGE_READ)
export class AdminCampaignsController {
  constructor(private readonly library: HomeLibraryService) {}

  /** ?status (ACTIVE, INACTIVE, SCHEDULED, EXPIRED) &q &page &limit — `data.campaigns`. */
  @ApiOperation({ summary: 'List campaigns' })
  @ApiResult(HomeCampaignRowResource, { page: 'campaigns' })
  @Get()
  @SuccessMessage('CAMPAIGNS_LOADED')
  async list(@Query() query: CampaignListQueryDto) {
    const { data, meta } = await this.library.listCampaigns(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        HomeCampaignRowResource.collection(data),
        meta,
        'campaigns',
      )
      .build();
  }

  @ApiOperation({ summary: 'Get a campaign and where it is used' })
  @ApiResult(HomeCampaignDetailResource)
  @Get(':id')
  @SuccessMessage('CAMPAIGN_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.library.campaign(parseId(id));
    return ResponseBuilder.success(HomeCampaignDetailResource.transform(row));
  }

  @ApiOperation({ summary: 'Add a campaign' })
  @ApiResult(HomeCampaignDetailResource)
  @Post()
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('CAMPAIGN_CREATED')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCampaignDto,
  ) {
    const row = await this.library.createCampaign(adminContext(admin), dto);
    return ResponseBuilder.success(HomeCampaignDetailResource.transform(row));
  }

  /** New dates and isActive count at once. */
  @ApiOperation({ summary: 'Change a campaign' })
  @ApiResult(HomeCampaignDetailResource)
  @Patch(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('CAMPAIGN_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCampaignDto,
  ) {
    const row = await this.library.updateCampaign(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(HomeCampaignDetailResource.transform(row));
  }

  /** Only one that nothing uses; turn off the others. */
  @ApiOperation({ summary: 'Delete an unused campaign' })
  @ApiResult(IdResource)
  @Delete(':id')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('CAMPAIGN_DELETED')
  async remove(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.library.removeCampaign(adminContext(admin), parseId(id)),
    );
  }
}
