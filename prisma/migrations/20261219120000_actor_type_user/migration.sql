-- Shoppers are "users" everywhere now (ActorType.CUSTOMER -> ActorType.USER in schema.prisma).
ALTER TYPE "actor_type" RENAME VALUE 'CUSTOMER' TO 'USER';
