CREATE TABLE "KrogerMobileConnection" (
    "state" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "cartToken" TEXT,

    CONSTRAINT "KrogerMobileConnection_pkey" PRIMARY KEY ("state")
);

CREATE INDEX "KrogerMobileConnection_expiresAt_idx" ON "KrogerMobileConnection"("expiresAt");
CREATE UNIQUE INDEX "KrogerMobileConnection_userId_key" ON "KrogerMobileConnection"("userId");
ALTER TABLE "KrogerMobileConnection" ADD CONSTRAINT "KrogerMobileConnection_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
