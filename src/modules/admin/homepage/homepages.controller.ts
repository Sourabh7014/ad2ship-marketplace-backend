import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  PipeTransform,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
  applyDecorators,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { HomePlatform } from '@prisma/client';
import type { Response } from 'express';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { RequirePermissions } from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { UploadedFileLike } from '@/common/storage/file-type';
import {
  ApiFileResponse,
  ApiFileUpload,
  ApiResult,
} from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import {
  HomeMediaService,
  MAX_HOME_IMAGE_BYTES,
} from '@/modules/homepage/home-media.service';
import { VersionContent } from '@/modules/homepage/home.query';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import {
  CreateDraftDto,
  CreateHomeItemDto,
  CreateHomeSectionDto,
  HomePageQueryDto,
  OPTION_TYPES,
  OptionType,
  OptionsQueryDto,
  PreviewDto,
  PublishDto,
  ReorderDto,
  RevisionDto,
  RollbackDto,
  SaveDeliverySettingsDto,
  SaveTabsDto,
  ScheduleDto,
  UpdateHomeItemDto,
  UpdateHomeSectionDto,
} from './dto';
import { HomeSettingsService } from './home-settings.service';
import {
  HomeDeliverySettingResource,
  HomeDraftResource,
  HomeMediaResource,
  HomeOptionResource,
  HomePreviewResource,
  HomeTabSettingResource,
  HomeVersionResource,
  HomepagesResource,
  itemKinds,
  sectionTypes,
} from './homepage.resource';
import { AdminHomepagesService } from './homepages.service';

/** "app" / "APP" → APP; anything else is not a homepage. */
class PlatformPipe implements PipeTransform<string, HomePlatform> {
  transform(value: string): HomePlatform {
    const platform = Object.values(HomePlatform).find(
      (p) => p === value.toUpperCase(),
    );
    if (!platform) throw new AppError('ROUTE_NOT_FOUND');
    return platform;
  }
}
const Platform = () => Param('platform', PlatformPipe);
const ApiPlatform = () =>
  ApiParam({ name: 'platform', enum: ['app', 'web'], description: 'Homepage' });

/** Changes of a draft: needs homepage.manage and answers with the whole draft. */
const DraftChange = () =>
  applyDecorators(
    RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_MANAGE),
    ApiPlatform(),
    SuccessMessage('HOMEPAGE_DRAFT_SAVED'),
  );

const draftReply = (draft: VersionContent | null) =>
  ResponseBuilder.success(draft && HomeDraftResource.transform(draft));

/**
 * The homepages of the app and the website (`:platform` is `app` or `web`). They are separate:
 * nothing done to one changes the other. A draft is edited while the live version stays, then it
 * is published at once or at a set time. Reading needs homepage.read.
 */
@ApiTags('Admin / Homepages')
@Controller('homepages')
@AdminAccess(ADMIN_PERMISSION.HOMEPAGE_READ)
export class AdminHomepagesController {
  constructor(
    private readonly homepages: AdminHomepagesService,
    private readonly settings: HomeSettingsService,
    private readonly media: HomeMediaService,
  ) {}

  /** Live version, draft and schedule of both, and the rules of every section type. */
  @ApiOperation({ summary: 'Get both homepages and the section types' })
  @ApiResult(HomepagesResource)
  @Get()
  @SuccessMessage('HOMEPAGES_LOADED')
  async overview() {
    return ResponseBuilder.success(
      HomepagesResource.transform({
        homepages: await this.homepages.overview(),
        sectionTypes: sectionTypes(),
        itemKinds: itemKinds(),
      }),
    );
  }

  // ---------------------------------------------------------------- settings

  /** Every tab of the app, in order, also those that are off. */
  @ApiOperation({ summary: 'Get the app tabs' })
  @ApiResult(HomeTabSettingResource, { list: true, key: 'tabs' })
  @Get('tabs')
  @SuccessMessage('HOME_TABS_LOADED')
  async tabs() {
    const tabs = HomeTabSettingResource.collection(await this.settings.tabs());
    return ResponseBuilder.success({ tabs });
  }

  /** The whole list in display order. Live at once; it is not part of a draft. */
  @ApiOperation({ summary: 'Save the app tabs' })
  @ApiResult(HomeTabSettingResource, { list: true, key: 'tabs' })
  @Put('tabs')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_MANAGE)
  @SuccessMessage('HOME_TABS_SAVED')
  async saveTabs(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: SaveTabsDto,
  ) {
    const rows = await this.settings.saveTabs(adminContext(admin), dto);
    return ResponseBuilder.success({
      tabs: HomeTabSettingResource.collection(rows),
    });
  }

  /** What shoppers are told about STANDARD and SAME_DAY delivery. */
  @ApiOperation({ summary: 'Get the delivery settings' })
  @ApiResult(HomeDeliverySettingResource, { list: true, key: 'settings' })
  @Get('delivery-settings')
  @SuccessMessage('DELIVERY_SETTINGS_LOADED')
  async deliverySettings() {
    const rows = await this.settings.deliverySettings();
    return ResponseBuilder.success({
      settings: HomeDeliverySettingResource.collection(rows),
    });
  }

  /** Live at once, on the app and the website; not part of a draft. Left-out values become null. */
  @ApiOperation({ summary: 'Save the delivery settings' })
  @ApiResult(HomeDeliverySettingResource, { list: true, key: 'settings' })
  @Put('delivery-settings')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_MANAGE)
  @SuccessMessage('DELIVERY_SETTINGS_SAVED')
  async saveDeliverySettings(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: SaveDeliverySettingsDto,
  ) {
    const rows = await this.settings.saveDeliverySettings(
      adminContext(admin),
      dto,
    );
    return ResponseBuilder.success({
      settings: HomeDeliverySettingResource.collection(rows),
    });
  }

  // ------------------------------------------------------- pickers & pictures

  /** ?q &limit (and &platform for banners) — names to choose from, for the pickers. */
  @ApiOperation({ summary: 'Search things to put on a homepage' })
  @ApiParam({ name: 'type', enum: OPTION_TYPES.map((t) => t.toLowerCase()) })
  @ApiResult(HomeOptionResource, { list: true, key: 'options' })
  @Get('options/:type')
  @SuccessMessage('HOME_OPTIONS_LOADED')
  async options(@Param('type') type: string, @Query() query: OptionsQueryDto) {
    const wanted = type.toUpperCase() as OptionType;
    if (!OPTION_TYPES.includes(wanted)) throw new AppError('ROUTE_NOT_FOUND');
    const options = await this.settings.options(wanted, query);
    return ResponseBuilder.success({
      options: HomeOptionResource.collection(options),
    });
  }

  /** multipart/form-data, field "file": JPG, PNG or WEBP up to 5 MB. Use the id as imageId. */
  @ApiOperation({ summary: 'Upload a homepage picture' })
  @ApiFileUpload()
  @ApiResult(HomeMediaResource)
  @Post('media')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_CONTENT)
  @SuccessMessage('IMAGE_UPLOADED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_HOME_IMAGE_BYTES, files: 1 },
    }),
  )
  async upload(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    const asset = await this.media.upload(admin.id, file);
    return ResponseBuilder.success(HomeMediaResource.transform(asset));
  }

  /** The picture itself (`fileUrl`), also one that only a draft uses. */
  @ApiOperation({ summary: 'Download a homepage picture as an admin' })
  @ApiFileResponse()
  @Get('media/:id/file')
  @Header('X-Content-Type-Options', 'nosniff')
  async file(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.media.file(parseId(id));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return file;
  }

  // ------------------------------------------------------------------- draft

  /** `data` is null when there is no draft. */
  @ApiOperation({ summary: 'Get the draft of a homepage' })
  @ApiPlatform()
  @ApiResult(HomeDraftResource)
  @Get(':platform/draft')
  @SuccessMessage('HOMEPAGE_DRAFT_LOADED')
  async draft(@Platform() platform: HomePlatform) {
    return draftReply(await this.homepages.draft(platform));
  }

  /** { fromVersionId? } — a copy of that version; default the live one, or an empty page. */
  @ApiOperation({ summary: 'Create a draft' })
  @ApiPlatform()
  @ApiResult(HomeDraftResource)
  @Post(':platform/draft')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_MANAGE)
  @SuccessMessage('HOMEPAGE_DRAFT_CREATED')
  async createDraft(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: CreateDraftDto,
  ) {
    return draftReply(
      await this.homepages.createDraft(adminContext(admin), platform, dto),
    );
  }

  /** The new section goes to the end. `sectionTypes` of GET /admin/homepages has the rules. */
  @ApiOperation({ summary: 'Add a section' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Post(':platform/sections')
  async addSection(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: CreateHomeSectionDto,
  ) {
    return draftReply(
      await this.homepages.addSection(adminContext(admin), platform, dto),
    );
  }

  /** { revision, ids } — every section of the draft, in the new order. */
  @ApiOperation({ summary: 'Reorder the sections' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Patch(':platform/sections/reorder')
  async reorderSections(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: ReorderDto,
  ) {
    return draftReply(
      await this.homepages.reorderSections(adminContext(admin), platform, dto),
    );
  }

  /** Only the fields sent are changed; null clears one. */
  @ApiOperation({ summary: 'Change a section' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Patch(':platform/sections/:sectionId')
  async updateSection(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Body() dto: UpdateHomeSectionDto,
  ) {
    return draftReply(
      await this.homepages.updateSection(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        dto,
      ),
    );
  }

  /** ?revision */
  @ApiOperation({ summary: 'Remove a section' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Delete(':platform/sections/:sectionId')
  async removeSection(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Query() { revision }: RevisionDto,
  ) {
    return draftReply(
      await this.homepages.removeSection(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        revision,
      ),
    );
  }

  /** The fields depend on the section: see `itemKinds` of GET /admin/homepages. */
  @ApiOperation({ summary: 'Add an item to a section' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Post(':platform/sections/:sectionId/items')
  async addItem(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Body() dto: CreateHomeItemDto,
  ) {
    return draftReply(
      await this.homepages.addItem(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        dto,
      ),
    );
  }

  /** { revision, ids } — every item of the section, or every tile of one group. */
  @ApiOperation({ summary: 'Reorder the items of a section' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Patch(':platform/sections/:sectionId/items/reorder')
  async reorderItems(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Body() dto: ReorderDto,
  ) {
    return draftReply(
      await this.homepages.reorderItems(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        dto,
      ),
    );
  }

  /** Only the fields sent are changed; null clears one. */
  @ApiOperation({ summary: 'Change an item' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Patch(':platform/sections/:sectionId/items/:itemId')
  async updateItem(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateHomeItemDto,
  ) {
    return draftReply(
      await this.homepages.updateItem(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        parseId(itemId, 'itemId'),
        dto,
      ),
    );
  }

  /** ?revision. Removing a group removes its tiles. */
  @ApiOperation({ summary: 'Remove an item' })
  @DraftChange()
  @ApiResult(HomeDraftResource)
  @Delete(':platform/sections/:sectionId/items/:itemId')
  async removeItem(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Param('sectionId') sectionId: string,
    @Param('itemId') itemId: string,
    @Query() { revision }: RevisionDto,
  ) {
    return draftReply(
      await this.homepages.removeItem(
        adminContext(admin),
        platform,
        parseId(sectionId, 'sectionId'),
        parseId(itemId, 'itemId'),
        revision,
      ),
    );
  }

  // --------------------------------------------------------- preview & publish

  /**
   * { tab?, deliveryType?, pincode? } — the draft with live products, and `issues`: ERROR stops
   * publishing, WARNING is something shoppers would not see.
   */
  @ApiOperation({ summary: 'Preview the draft' })
  @ApiPlatform()
  @ApiResult(HomePreviewResource)
  @Post(':platform/preview')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  @SuccessMessage('HOMEPAGE_PREVIEW_LOADED')
  async preview(@Platform() platform: HomePlatform, @Body() dto: PreviewDto) {
    return ResponseBuilder.success(
      HomePreviewResource.transform(
        await this.homepages.preview(platform, dto),
      ),
    );
  }

  /** 409 HOMEPAGE_NOT_PUBLISHABLE lists what to fix in details.blockers. */
  @ApiOperation({ summary: 'Publish the draft now' })
  @ApiPlatform()
  @ApiResult(HomeVersionResource)
  @Post(':platform/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_PUBLISH)
  @SuccessMessage('HOMEPAGE_PUBLISHED')
  async publish(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: PublishDto,
  ) {
    const row = await this.homepages.publish(
      adminContext(admin),
      platform,
      dto,
    );
    return ResponseBuilder.success(HomeVersionResource.transform(row));
  }

  /** { revision, publishAt, note? } — checked now for that time; one schedule per homepage. */
  @ApiOperation({ summary: 'Publish the draft at a set time' })
  @ApiPlatform()
  @ApiResult(HomeVersionResource)
  @Post(':platform/schedule')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_PUBLISH)
  @SuccessMessage('HOMEPAGE_SCHEDULED')
  async schedule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: ScheduleDto,
  ) {
    const row = await this.homepages.schedule(
      adminContext(admin),
      platform,
      dto,
    );
    return ResponseBuilder.success(HomeVersionResource.transform(row));
  }

  /** The scheduled version becomes the draft again. */
  @ApiOperation({ summary: 'Cancel the schedule' })
  @ApiPlatform()
  @ApiResult(HomeDraftResource)
  @Delete(':platform/schedule')
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_PUBLISH)
  @SuccessMessage('HOMEPAGE_SCHEDULE_CANCELLED')
  async cancelSchedule(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
  ) {
    return draftReply(
      await this.homepages.cancelSchedule(adminContext(admin), platform),
    );
  }

  /** ?page &limit — `data.versions`, newest first. */
  @ApiOperation({ summary: 'List the versions of a homepage' })
  @ApiPlatform()
  @ApiResult(HomeVersionResource, { page: 'versions' })
  @Get(':platform/versions')
  @SuccessMessage('HOMEPAGE_VERSIONS_LOADED')
  async versions(
    @Platform() platform: HomePlatform,
    @Query() query: HomePageQueryDto,
  ) {
    const { data, meta } = await this.homepages.list(platform, query);
    return ResponseBuilder.asSuccess()
      .withPagination(HomeVersionResource.collection(data), meta, 'versions')
      .build();
  }

  /** { versionId, reason } — its arrangement goes live again, with current prices and stock. */
  @ApiOperation({ summary: 'Go back to an earlier version' })
  @ApiPlatform()
  @ApiResult(HomeVersionResource)
  @Post(':platform/rollback')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(ADMIN_PERMISSION.HOMEPAGE_PUBLISH)
  @SuccessMessage('HOMEPAGE_ROLLED_BACK')
  async rollback(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Platform() platform: HomePlatform,
    @Body() dto: RollbackDto,
  ) {
    const row = await this.homepages.rollback(
      adminContext(admin),
      platform,
      dto,
    );
    return ResponseBuilder.success(HomeVersionResource.transform(row));
  }
}
