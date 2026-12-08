import { Routes } from '@nestjs/core';
import { SellerModule, SELLER_MODULES } from './modules/seller/seller.module';
import { UserModule, USER_MODULES } from './modules/user/user.module';
import { AdminModule, ADMIN_MODULES } from './modules/admin/admin.module';

export const appRoutes: Routes = [
  { path: 'seller', module: SellerModule, children: SELLER_MODULES },
  { path: 'user', module: UserModule, children: USER_MODULES },
  { path: 'admin', module: AdminModule, children: ADMIN_MODULES },
];
