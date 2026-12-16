/// <reference types="jest" />

import { PATH_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CONTENT_MANAGER_ROLE } from '../../../../prisma/seeders/seed_homepage';
import { freshFor, pickTab } from '@/modules/user/home/home.service';
import { CreateBannerDto, CreateCampaignDto, ScheduleDto } from './dto';
import { HomeLibraryService, spanStatus } from './home-library.service';
import { AdminHomepagesService, versionState } from './homepages.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

// The controllers pull in the JWT guards, whose packages ts-jest cannot load (see user-api.spec.ts).
jest.mock('@nestjs/jwt', () => ({
  JwtService: class {},
  JwtModule: { registerAsync: () => class {} },
}));
jest.mock('@nestjs/passport', () => ({
  AuthGuard: () => class {},
  PassportStrategy: () => class {},
  PassportModule: class {},
}));
import { ALL_ADMIN_PERMISSIONS } from '../admin-permissions';
import {
  AdminBannersController,
  AdminCampaignsController,
  AdminCollectionsController,
} from './home-library.controller';
import { AdminHomepagesController } from './homepages.controller';

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-15T10:00:00Z');
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000);
const admin = { userId: uid(1) };

describe('versions', () => {
  const version = (status: string, publishAt: Date | null) =>
    ({ id: uid(1), status, publishAt }) as never;

  it('a schedule is live or past once its time has come, without any job', () => {
    expect(versionState(version('DRAFT', null), uid(2), NOW)).toBe('DRAFT');
    expect(versionState(version('SCHEDULED', hours(1)), uid(2), NOW)).toBe(
      'SCHEDULED',
    );
    expect(versionState(version('SCHEDULED', hours(-1)), uid(1), NOW)).toBe(
      'LIVE',
    );
    expect(versionState(version('SCHEDULED', hours(-1)), uid(2), NOW)).toBe(
      'PAST',
    );
  });
});

describe('drafts', () => {
  function setup(draft: object | null) {
    const tx = {
      homePageVersion: {
        findFirst: jest.fn().mockResolvedValue(draft),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      homeSection: { create: jest.fn(), delete: jest.fn() },
    };
    const db = {
      ...tx,
      $transaction: jest.fn((run: (t: typeof tx) => unknown) => run(tx)),
    };
    const audit = { record: jest.fn() };
    const versions = { content: jest.fn().mockResolvedValue(draft) };
    const refs = { check: jest.fn() };
    const service = new AdminHomepagesService(
      db as never,
      audit as never,
      versions as never,
      {} as never,
      {} as never,
      refs as never,
    );
    return { service, tx, audit };
  }
  const draft = {
    id: uid(5),
    platform: 'APP',
    number: 2,
    revision: 7,
    sections: [],
  };

  it('refuses a change made on an older revision', async () => {
    const { service, tx } = setup(draft);
    await expect(
      service.addSection(admin, 'APP', {
        revision: 6,
        type: 'BANNER_SLIDER',
      } as never),
    ).rejects.toMatchObject({
      code: 'HOMEPAGE_DRAFT_CHANGED',
      details: { revision: 7 },
    });
    expect(tx.homeSection.create).not.toHaveBeenCalled();
  });

  it('refuses when another admin was faster, and writes nothing', async () => {
    // The revision matched when it was read, but the conditional update found it changed.
    const { service, tx, audit } = setup(draft);
    await expect(
      service.addSection(admin, 'APP', {
        revision: 7,
        type: 'BANNER_SLIDER',
      } as never),
    ).rejects.toMatchObject({ code: 'HOMEPAGE_DRAFT_CHANGED' });
    expect(tx.homePageVersion.updateMany).toHaveBeenCalledWith({
      where: { id: uid(5), status: 'DRAFT', revision: 7 },
      data: { revision: { increment: 1 } },
    });
    expect(tx.homeSection.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('needs a draft, and only knows sections of that draft', async () => {
    await expect(
      setup(null).service.removeSection(admin, 'APP', uid(9), 1),
    ).rejects.toMatchObject({ code: 'HOMEPAGE_NO_DRAFT' });
    // A section of the other platform's homepage is not in this draft.
    await expect(
      setup(draft).service.removeSection(admin, 'APP', uid(9), 7),
    ).rejects.toMatchObject({ code: 'HOMEPAGE_SECTION_NOT_FOUND' });
  });
});

describe('shared content', () => {
  it('tells where a banner or campaign is between its dates', () => {
    const row = { isActive: true, startsAt: null, endsAt: null };
    expect(spanStatus(row, NOW)).toBe('ACTIVE');
    expect(spanStatus({ ...row, isActive: false }, NOW)).toBe('INACTIVE');
    expect(spanStatus({ ...row, startsAt: hours(1) }, NOW)).toBe('SCHEDULED');
    expect(spanStatus({ ...row, endsAt: NOW }, NOW)).toBe('EXPIRED');
  });

  it('a live banner is locked, except for turning it off', async () => {
    const banner = { id: uid(3), platform: 'APP', title: 'x', isActive: true };
    const update = jest.fn();
    const db = {
      banner: { findUnique: jest.fn().mockResolvedValue(banner), update },
      $transaction: jest.fn((run: (t: unknown) => unknown) => run(db)),
    } as any;
    const usage = {
      of: jest
        .fn()
        .mockResolvedValue(
          new Map([[uid(3), [{ state: 'LIVE' }, { state: 'DRAFT' }]]]),
        ),
    };
    const service = new HomeLibraryService(
      db,
      { record: jest.fn() } as never,
      { check: jest.fn() } as never,
      usage as never,
    );
    await expect(
      service.updateBanner(admin, uid(3), { title: 'y', isActive: false }),
    ).rejects.toMatchObject({
      code: 'BANNER_IN_USE',
      details: { usedBy: [{ state: 'LIVE' }] },
    });
    expect(update).not.toHaveBeenCalled();

    await service.updateBanner(admin, uid(3), { isActive: false });
    expect(update).toHaveBeenCalledWith({
      where: { id: uid(3) },
      data: { isActive: false },
    });
  });
});

describe('input', () => {
  const errors = async (dto: new () => object, body: object) =>
    (await validate(plainToInstance(dto, body))).map((e) => e.property).sort();

  it('times need a date, a time and a time zone', async () => {
    const campaign = { name: 'Diwali', collectionId: uid(1) };
    const span = (startsAt: unknown) => ({
      ...campaign,
      startsAt,
      endsAt: '2026-12-25T10:00:00+05:30',
    });
    expect(
      await errors(CreateCampaignDto, span('2026-12-20T10:00:00Z')),
    ).toEqual([]);
    for (const bad of ['2026-12-20', '2026-12-20 10:00', 'soon', 5, undefined])
      expect(await errors(CreateCampaignDto, span(bad))).toEqual(['startsAt']);
    expect(
      plainToInstance(ScheduleDto, {
        revision: 1,
        publishAt: '2026-12-25T10:00:00+05:30',
      }).publishAt,
    ).toEqual(new Date('2026-12-25T04:30:00Z'));
  });

  it('checks the link of a banner', async () => {
    const banner = { platform: 'app', name: 'Hero', imageId: uid(1) };
    expect(
      await errors(CreateBannerDto, {
        ...banner,
        action: { type: 'search', filters: { gender: ['women'], maxPrice: 5 } },
      }),
    ).toEqual([]);
    expect(
      await errors(CreateBannerDto, { ...banner, action: { type: 'HTML' } }),
    ).toEqual(['action']);
  });
});

describe('shoppers', () => {
  it('gets ALL for a tab that no longer exists', () => {
    const tabs = [{ key: 'ALL' }, { key: 'WOMEN' }] as never;
    expect(pickTab(tabs, 'women')?.key).toBe('WOMEN');
    expect(pickTab(tabs, 'PETS')?.key).toBe('ALL');
    expect(pickTab(tabs)?.key).toBe('ALL');
    expect(pickTab([], 'WOMEN')).toBeNull();
  });

  it('a page is kept half a minute, or until something on it changes', () => {
    expect(freshFor({ nextChange: null }, NOW)).toBe(30_000);
    expect(freshFor({ nextChange: new Date(NOW.getTime() + 4000) }, NOW)).toBe(
      4000,
    );
    expect(freshFor({ nextChange: hours(1) }, NOW)).toBe(30_000);
  });
});

describe('permissions', () => {
  it('every route that changes something needs more than homepage.read', () => {
    const KEY = 'required_permissions';
    const open: string[] = [];
    for (const controller of [
      AdminHomepagesController,
      AdminBannersController,
      AdminCollectionsController,
      AdminCampaignsController,
    ]) {
      expect(Reflect.getMetadata(KEY, controller)).toEqual(['homepage.read']);
      const proto = controller.prototype as any;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
        const isGet = Reflect.getMetadata('method', handler) === 0;
        const own = Reflect.getMetadata(KEY, handler) as string[] | undefined;
        if (!isGet && !own) open.push(name);
      }
    }
    // Preview only reads.
    expect(open).toEqual(['preview']);
  });

  it('the Content Manager role uses codes the API knows', () => {
    expect(ALL_ADMIN_PERMISSIONS).toEqual(
      expect.arrayContaining(CONTENT_MANAGER_ROLE.permissions),
    );
  });
});
