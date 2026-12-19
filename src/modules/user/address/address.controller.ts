import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { ApiForm, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { AddressResource } from './address.resource';
import { UserAddressService } from './address.service';
import {
  AddressRefDto,
  CreateAddressDto,
  UpdateAddressDto,
} from './dto/create-address.dto';

const userId = (c: AuthenticatedUser) => c.id;

function refId(dto: AddressRefDto): string {
  const raw = dto.id ?? dto.addressId;
  if (!raw) throw new AppError('ADDRESS_ID_REQUIRED', { field: 'id' });
  return parseId(raw);
}

/**
 * User delivery addresses. The POST …/delete, …/remove, …/default and …/set-default
 * aliases are kept for existing app builds; new code should use DELETE /:id and PATCH /:id/default.
 */
@ApiTags('User / Addresses')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('addresses')
export class UserAddressController {
  constructor(private readonly addresses: UserAddressService) {}

  @ApiOperation({ summary: 'List saved addresses' })
  @ApiResult(AddressResource, { list: true })
  @Get()
  @SuccessMessage('ADDRESSES_LOADED')
  async list(@CurrentUser() user: AuthenticatedUser) {
    const rows = await this.addresses.list(userId(user));
    return ResponseBuilder.success(AddressResource.collection(rows));
  }

  @ApiOperation({ summary: 'Get a saved address' })
  @ApiResult(AddressResource)
  @Get(':id')
  @SuccessMessage('ADDRESS_LOADED')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const row = await this.addresses.get(userId(user), parseId(id));
    return ResponseBuilder.success(AddressResource.transform(row));
  }

  @ApiOperation({ summary: 'Save an address' })
  @ApiForm()
  @ApiResult(AddressResource)
  @Post()
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('ADDRESS_ADDED')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAddressDto,
  ) {
    const row = await this.addresses.create(userId(user), dto);
    return ResponseBuilder.success(AddressResource.transform(row));
  }

  @ApiOperation({ summary: 'Update an address' })
  @ApiForm()
  @ApiResult(AddressResource)
  @Patch(':id')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('ADDRESS_UPDATED')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.saveAddress(user, parseId(id), dto);
  }

  @ApiOperation({ summary: 'Update an address via PUT' })
  @ApiForm()
  @ApiResult(AddressResource)
  @Put(':id')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('ADDRESS_UPDATED')
  updatePut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.saveAddress(user, parseId(id), dto);
  }

  @ApiOperation({ summary: 'Remove an address' })
  @ApiResult(IdResource)
  @Delete(':id')
  @SuccessMessage('ADDRESS_DELETED')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.removeAddress(user, parseId(id));
  }

  @ApiOperation({ summary: 'Remove an address by path ID' })
  @ApiResult(IdResource)
  @Post(':id/delete')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADDRESS_DELETED')
  removeByPath(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.removeAddress(user, parseId(id));
  }

  @ApiOperation({ summary: 'Remove an address by body ID' })
  @ApiForm()
  @ApiResult(IdResource)
  @Post(['delete', 'remove'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADDRESS_DELETED')
  removeByBody(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddressRefDto,
  ) {
    return this.removeAddress(user, refId(dto));
  }

  @ApiOperation({ summary: 'Set the default address' })
  @ApiResult(AddressResource)
  @Patch(':id/default')
  @SuccessMessage('DEFAULT_ADDRESS_SET')
  setDefault(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.makeDefault(user, parseId(id));
  }

  @ApiOperation({ summary: 'Set the default address by body ID' })
  @ApiForm()
  @ApiResult(AddressResource)
  @Post(['default', 'set-default'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('DEFAULT_ADDRESS_SET')
  setDefaultByBody(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddressRefDto,
  ) {
    return this.makeDefault(user, refId(dto));
  }

  // -------------------------------------------------------------------------

  private async saveAddress(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateAddressDto,
  ) {
    const row = await this.addresses.update(userId(user), id, dto);
    return ResponseBuilder.success(AddressResource.transform(row));
  }

  private async removeAddress(user: AuthenticatedUser, id: string) {
    const row = await this.addresses.remove(userId(user), id);
    return ResponseBuilder.success(IdResource.transform(row));
  }

  private async makeDefault(user: AuthenticatedUser, id: string) {
    const row = await this.addresses.setDefault(userId(user), id);
    return ResponseBuilder.success(AddressResource.transform(row));
  }
}
