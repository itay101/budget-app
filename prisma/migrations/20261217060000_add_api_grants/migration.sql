-- CreateEnum
CREATE TYPE "ApiAccess" AS ENUM ('READ', 'READ_WRITE');

-- CreateTable
CREATE TABLE "ApiGrant" (
    "id" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "access" "ApiAccess" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApiGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApiGrant_userId_clientId_key" ON "ApiGrant"("userId", "clientId");

-- AddForeignKey
ALTER TABLE "ApiGrant" ADD CONSTRAINT "ApiGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New public tables ship with RLS on (precedent:
-- 20261027120000_enable_rls_on_public_tables). Prisma connects as the
-- table owner and bypasses RLS; this only closes the Supabase Data API.
ALTER TABLE public."ApiGrant" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE POLICY service_role_all ON public."ApiGrant"
      TO service_role USING (true) WITH CHECK (true);
  END IF;
END;
$$;
