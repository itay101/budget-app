-- App Invites (ADR 0025): the App Admin's invite for someone to start a
-- Budget of their own. Only the one-time link token's hash is stored.
CREATE TABLE "AppInvite" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invitedBy" UUID NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AppInvite_email_key" ON "AppInvite"("email");
CREATE UNIQUE INDEX "AppInvite_tokenHash_key" ON "AppInvite"("tokenHash");

ALTER TABLE "AppInvite" ADD CONSTRAINT "AppInvite_invitedBy_fkey" FOREIGN KEY ("invitedBy") REFERENCES "User"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Same RLS block as every other public table (20261219080000): Prisma
-- connects as the table owner and bypasses RLS; this keeps the Data API out.
ALTER TABLE public."AppInvite" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'AppInvite' AND policyname = 'service_role_all'
    ) THEN
      CREATE POLICY service_role_all ON public."AppInvite"
        TO service_role USING (true) WITH CHECK (true);
    END IF;
  END IF;
END;
$$;
