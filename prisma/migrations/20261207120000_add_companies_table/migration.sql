-- CreateTable
CREATE TABLE IF NOT EXISTS "companies" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "businessType" TEXT,
    "businessEmail" TEXT,
    "businessPhone" TEXT,
    "website" TEXT,
    "address" TEXT NOT NULL,
    "city" TEXT,
    "district" TEXT,
    "postalCode" TEXT,
    "registrationNumber" TEXT NOT NULL,
    "tinNumber" TEXT,
    "vatNumber" TEXT,
    "epfNumber" TEXT,
    "etfNumber" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'LKR',
    "financialYear" TEXT NOT NULL DEFAULT 'APRIL_TO_MARCH',
    "financialYearStartMonth" INTEGER NOT NULL DEFAULT 4,
    "financialYearEndMonth" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_ownerId_key" ON "companies"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_registrationNumber_key" ON "companies"("registrationNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_tinNumber_key" ON "companies"("tinNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_vatNumber_key" ON "companies"("vatNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_epfNumber_key" ON "companies"("epfNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "companies_etfNumber_key" ON "companies"("etfNumber");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'companies_ownerId_fkey'
    ) THEN
        ALTER TABLE "companies"
            ADD CONSTRAINT "companies_ownerId_fkey"
            FOREIGN KEY ("ownerId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
