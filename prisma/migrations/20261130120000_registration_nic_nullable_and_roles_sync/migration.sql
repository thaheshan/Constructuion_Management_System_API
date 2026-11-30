-- Extend Role enum with ARCHITECT and LABOURER (sync from Roles API)
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ARCHITECT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'LABOURER';

-- CreateEnum RoleApprovalStatus (if missing)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RoleApprovalStatus') THEN
        CREATE TYPE "RoleApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
    END IF;
END $$;

-- AlterTable users: add roleApprovalStatus if missing, make nic nullable for general registration (BE-06)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "roleApprovalStatus" "RoleApprovalStatus" NOT NULL DEFAULT 'APPROVED';
ALTER TABLE "users" ALTER COLUMN "nic" DROP NOT NULL;

-- CreateTable roles (sync from Roles API)
CREATE TABLE IF NOT EXISTS "roles" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
    "subRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "roles_code_key" ON "roles"("code");

-- CreateTable user_roles (sync from Roles API)
CREATE TABLE IF NOT EXISTS "user_roles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL,
    "subRole" TEXT,
    "status" "RoleApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_roles_userId_roleId_key" ON "user_roles"("userId", "roleId");
CREATE INDEX IF NOT EXISTS "user_roles_userId_idx" ON "user_roles"("userId");
CREATE INDEX IF NOT EXISTS "user_roles_roleId_idx" ON "user_roles"("roleId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_userId_fkey'
    ) THEN
        ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_roleId_fkey'
    ) THEN
        ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_roleId_fkey"
            FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
